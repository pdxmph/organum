import type { KeyboardEvent } from 'react'
import type { NavigateFunction } from 'react-router-dom'
import type { Focus } from '@/model/commands'
import { liveLog, type StoredLogEntry } from '@/model/log'
import type { Node } from '@/model/types'
import { isNoteFocus, type NoteFocus, type Store } from '@/store/store'
import { readPlainText } from './bodyText'
import { getCaretOffset, isCaretAtEnd, isCaretAtStart, isCaretOnEdgeLine } from './caret'
import {
  addNote,
  closePanel,
  coversView,
  cycleTodo,
  deleteNode,
  foldAllToggle,
  indent,
  liveFocus,
  moveDown,
  moveUp,
  openFocusedPicker,
  openPicker,
  outdent,
  popNotes,
  redo,
  teleport,
  archive,
  toggleNotes,
  undo,
  zoomIn,
  zoomOut,
  type ActionContext,
} from './editorActions'
import { isPopNotes, keyToCommand, ownsKey, type KeyAction } from './keymap'
import { writingAt } from '@/writing/mode'
import { applyMarkup } from '@/writing/markupKeys'

type RowKeys = { store: Store; navigate: NavigateFunction; node: Node; depth: number }

/**
 * A row's keydown: reads the caret from the live DOM (store.focus.offset can
 * be stale, since focus fires on mousedown before the caret lands), maps the
 * key, and carries out the action. Every key that maps to something is
 * preventDefault-ed, even when the action turns out to do nothing.
 */
export function onRowKeyDown(e: KeyboardEvent<HTMLElement>, { store, navigate, node, depth }: RowKeys) {
  if (e.nativeEvent.isComposing) return
  const el = e.target as HTMLElement
  const field = el.dataset.field
  if (field === 'note') return onNoteKeyDown(e, el, { store, navigate, node, depth })
  if (field !== 'title' && field !== 'body') return
  const offset = getCaretOffset(el)
  const here: Focus = { id: node.id, field, offset }
  // The zoomed heading's own body, edited in the zoom header in Writing mode.
  const zoomHeader = node.id === store.zoomId
  const writing = writingAt(store.tree, store.zoomId)

  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    if (!(e.metaKey || e.altKey || e.shiftKey || e.ctrlKey) && moveBetweenRows(store, node, here, el, e.key, writing)) {
      e.preventDefault()
      return
    }
  }

  const i = store.tree.children(store.tree.effectiveParent(node.id)).findIndex((s) => s.id === node.id)
  const action = keyToCommand(e, {
    node,
    field,
    atStart: isCaretAtStart(el),
    atEnd: isCaretAtEnd(el),
    offset,
    isEmpty: (el.textContent ?? '') === '',
    hasPrevSibling: i > 0,
    hasChildren: store.tree.children(node.id).length > 0,
    isOnlyRow: coversView(store, node.id),
    depth,
    writing,
    zoomHeader,
  })
  if (action || ownsKey(e)) e.preventDefault()
  if (!action) return

  // Record the live caret first, so undo returns to it.
  const cur = store.focus
  if (!cur || isNoteFocus(cur) || cur.id !== here.id || cur.field !== here.field || cur.offset !== here.offset) {
    store.setFocus(here)
  }
  run(action, { store, navigate, node, focus: here, el })
}

/**
 * Up from a field's first line, Down from its last: to the previous or next
 * visible row's title. A row's own visible body sits between: Down from a
 * title with a body goes to the body, Up from a body to its title. Returns false when
 * the key should stay with the browser (moving within the field, or no row
 * to go to).
 */
function moveBetweenRows(
  store: Store,
  node: Node,
  here: Focus,
  el: HTMLElement,
  key: 'ArrowUp' | 'ArrowDown',
  writing = false,
): boolean {
  const up = key === 'ArrowUp'
  if (!isCaretOnEdgeLine(el, up ? 'start' : 'end')) return false
  // The zoom header's body sits above the rows: Down leaves it for the first row, Up stays.
  if (node.id === store.zoomId) {
    const first = up ? undefined : store.tree.visibleRows(store.zoomId)[0]
    if (!first) return false
    store.setFocus({ id: first.node.id, field: 'title', offset: here.offset })
    return true
  }
  if (up && here.field === 'body') {
    store.setFocus({ id: here.id, field: 'title', offset: here.offset })
    return true
  }
  if (!up && here.field === 'title' && node.body !== '') {
    store.setFocus({ id: here.id, field: 'body', offset: here.offset })
    return true
  }
  // An open log drawer sits under the body: Down goes into its first note.
  const [first] = up ? [] : openNotes(store, here.id)
  if (first) {
    store.setFocus({ kind: 'note', id: here.id, entryId: first.id })
    return true
  }
  if (up && writing && store.zoomId !== null && isFirstRow(store, here.id)) {
    store.setFocus({ id: store.zoomId, field: 'body', offset: here.offset })
    return true
  }
  return toAdjacentRow(store, here.id, up, here.offset)
}

/** Whether id is the view's first visible row. */
function isFirstRow(store: Store, id: string): boolean {
  return store.tree.visibleRows(store.zoomId)[0]?.node.id === id
}

/** The live notes of a row whose log drawer is open (none when it is closed). */
function openNotes(store: Store, id: string): StoredLogEntry[] {
  const node = store.tree.nodes.get(id)
  return node && store.openDrawers.has(id) ? liveLog(node) : []
}

/**
 * Up to the previous visible row (its last note when its drawer is open,
 * else its title), Down to the next row's title. False when there is no row there.
 */
function toAdjacentRow(store: Store, id: string, up: boolean, offset: number): boolean {
  const rows = store.tree.visibleRows(store.zoomId)
  const idx = rows.findIndex((r) => r.node.id === id)
  const target = rows[up ? idx - 1 : idx + 1]
  if (idx < 0 || !target) return false
  const last = up ? openNotes(store, target.node.id).at(-1) : undefined
  store.setFocus(
    last ? { kind: 'note', id: target.node.id, entryId: last.id } : { id: target.node.id, field: 'title', offset },
  )
  return true
}

/**
 * A note left by the drawer, or by Backspace: an empty one goes (discarded
 * when it never held text, so no undo brings back an empty note; deleted, one
 * undo step, when it did); otherwise its text is written when it changed.
 */
export function settleNote(store: Store, id: string, entryId: string, text: string) {
  const entry = store.tree.nodes.get(id)?.log.find((e) => e.id === entryId && !e.deleted)
  if (!entry) return
  if (text !== '') {
    if (text !== entry.text) store.setNoteText(id, entryId, text)
  } else if (entry.text === '') store.discardNote(id, entryId)
  else store.deleteNote(id, entryId)
}

/** The Opt chords a note runs, by code (Shift as S), as the row's keymap has them. */
const NOTE_CHORDS: Partial<Record<string, 'undo' | 'redo' | 'addNote' | 'openPicker' | 'teleport' | 'toggleNotes'>> = {
  KeyZ: 'undo',
  SKeyZ: 'redo',
  KeyJ: 'addNote',
  KeyK: 'openPicker',
  SKeyK: 'teleport',
  SKeyJ: 'toggleNotes',
}

/**
 * A keydown in a note's text: Up and Down move between notes and out of the
 * drawer, Escape goes to the title, Backspace in an empty note deletes it
 * (Enter is the Editable's: a line break). Undo, redo, a new note, the
 * picker and teleport work as on the row (Opt chords; Cmd+Z and Cmd+Shift+Z
 * stay as undo and redo); other keys the row keeps stay from the browser.
 * `contained` is the notes panel's: Up and Down stop at its first and last
 * note, and Escape and Ctrl+Opt+J close the panel.
 */
export function onNoteKeyDown(
  e: KeyboardEvent<HTMLElement>,
  el: HTMLElement,
  { store, navigate, node, contained = false }: RowKeys & { contained?: boolean },
) {
  const entryId = el.closest<HTMLElement>('[data-entry-id]')?.dataset.entryId
  if (!entryId) return
  const here: NoteFocus = { kind: 'note', id: node.id, entryId }
  const bare = !(e.metaKey || e.altKey || e.shiftKey || e.ctrlKey)
  const live = () => store.tree.nodes.get(node.id) ?? node

  if (bare && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    if (moveFromNote(store, here, el, e.key === 'ArrowUp', contained)) e.preventDefault()
    return
  }
  if (bare && e.key === 'Escape') {
    e.preventDefault()
    if (contained) return closePanel(store, { toNote: true })
    store.setFocus({ id: node.id, field: 'title', offset: live().title.length })
    return
  }
  if (bare && e.key === 'Backspace' && readPlainText(el) === '') {
    e.preventDefault()
    const notes = liveLog(live())
    const prev = notes[notes.findIndex((n) => n.id === entryId) - 1]
    settleNote(store, node.id, entryId, '')
    store.setFocus(
      prev ? { kind: 'note', id: node.id, entryId: prev.id } : { id: node.id, field: 'title', offset: live().title.length },
    )
    return
  }

  if (isPopNotes(e)) {
    e.preventDefault()
    if (contained) return closePanel(store, { toNote: true })
    liveFocus(store)
    popNotes({ store, focus: here })
    return
  }
  const cmdZ = e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'z'
  const optChord = e.altKey && !e.metaKey && !e.ctrlKey
  if (!cmdZ && !optChord) {
    if (ownsKey(e)) e.preventDefault()
    return
  }
  const action = cmdZ ? (e.shiftKey ? 'redo' : 'undo') : NOTE_CHORDS[`${e.shiftKey ? 'S' : ''}${e.code}`]
  if (action || ownsKey(e)) e.preventDefault()
  if (!action) return
  // The note's typing goes to the store first, so undo takes back what was typed.
  liveFocus(store)
  const ctx: ActionContext = { store, navigate, focus: { id: node.id, field: 'title', offset: 0 } }
  switch (action) {
    case 'undo':
      return void undo(ctx)
    case 'redo':
      return void redo(ctx)
    case 'addNote':
      return void addNote({ store, focus: here })
    case 'openPicker':
      return void openPicker(ctx)
    case 'teleport':
      return void teleport(ctx)
    case 'toggleNotes':
      return void toggleNotes({ store, focus: here })
  }
}

/**
 * Up and Down from a note's first or last line: the next note, else out to
 * the body or title above, or the row below. `contained` (the notes panel):
 * no way out, so false at the first note's Up and the last note's Down.
 */
function moveFromNote(store: Store, here: NoteFocus, el: HTMLElement, up: boolean, contained: boolean): boolean {
  if (!isCaretOnEdgeLine(el, up ? 'start' : 'end')) return false
  const node = store.tree.nodes.get(here.id)
  if (!node) return false
  const notes = liveLog(node)
  const i = notes.findIndex((n) => n.id === here.entryId)
  const next = i < 0 ? undefined : notes[up ? i - 1 : i + 1]
  if (next) {
    store.setFocus({ kind: 'note', id: here.id, entryId: next.id })
    return true
  }
  if (contained) return false
  const offset = getCaretOffset(el)
  if (up) {
    store.setFocus(node.body !== '' ? { id: here.id, field: 'body', offset } : { id: here.id, field: 'title', offset })
    return true
  }
  return toAdjacentRow(store, here.id, false, offset)
}

type Run = { store: Store; navigate: NavigateFunction; node: Node; focus: Focus; el: HTMLElement }

/** Carries out a key's action; the toolbar's buttons call the same editorActions. */
function run(action: NonNullable<KeyAction>, { store, navigate, node, focus, el }: Run) {
  const ctx: ActionContext = { store, navigate, focus }
  if (typeof action === 'string') {
    switch (action) {
      case 'undo':
        return void undo(ctx)
      case 'redo':
        return void redo(ctx)
      case 'zoomIn':
        return void zoomIn(ctx)
      case 'zoomOut':
        return void zoomOut(ctx)
      case 'openPicker':
        return void openPicker(ctx)
      case 'pickScheduled':
        return void openFocusedPicker(ctx, 'scheduled')
      case 'pickDeadline':
        return void openFocusedPicker(ctx, 'deadline')
      case 'pickTags':
        return void openFocusedPicker(ctx, 'tags')
      case 'pickState':
        return void openFocusedPicker(ctx, 'state')
      case 'teleport':
        return void teleport(ctx)
      case 'archive':
        return void archive(ctx)
      case 'addNote':
        return void addNote(ctx)
      case 'toggleNotes':
        return void toggleNotes({ store, focus })
      case 'popNotes':
        return void popNotes({ store, focus })
      case 'foldAllToggle':
        return void foldAllToggle(ctx)
      case 'focusBody':
        return store.setFocus({ id: node.id, field: 'body', offset: 0 })
      case 'markupBold':
        return applyMarkup(el, '*')
      case 'markupItalic':
        return applyMarkup(el, '/')
      case 'markupCode':
        return applyMarkup(el, '~')
      case 'newSubheading': {
        // A folded heading opens first, so the new subheading shows (a view change, off the undo stack).
        if (store.tree.nodes.get(node.id)?.collapsed) {
          store.dispatch({ type: 'setCollapsed', id: node.id, collapsed: false }, { history: false })
        }
        return void store.dispatch({ type: 'createChild', parentId: node.id, first: true })
      }
      case 'leaveBody': {
        const title = store.tree.nodes.get(node.id)?.title ?? node.title
        return store.setFocus({ id: node.id, field: 'title', offset: title.length })
      }
    }
  }
  switch (action.type) {
    // The keymap has already checked these apply (Tab needs a previous sibling, Shift+Tab depth > 0).
    case 'indent':
      return void indent(ctx)
    case 'outdent':
      return void outdent(ctx)
    case 'moveUp':
      return void moveUp(ctx)
    case 'moveDown':
      return void moveDown(ctx)
    case 'deleteNode':
      return void deleteNode(ctx)
    case 'cycleTodo':
      return void cycleTodo(ctx)
    default:
      store.dispatch(action)
  }
}
