import type { NavigateFunction } from 'react-router-dom'
import { openFoldable, type Focus } from '@/model/commands'
import { isNoteFocus, type EditorFocus, type PickerKind, type Store } from '@/store/store'
import { liveLog } from '@/model/log'
import { archiveTarget, wasArchived } from '@/model/archive'
import { flashEcho, undoKeyLabel } from './emacsMode'
import { readPlainText, toDomText } from './bodyText'
import { getCaretOffset, setCaretOffset } from './caret'

/**
 * The outline's editing actions, shared by the keyboard (rowKeys) and the
 * mobile toolbar: each takes the store and the focus it acts on, and returns
 * whether it did anything.
 */
export type ActionContext = { store: Store; navigate: NavigateFunction; focus: Focus }

/** The selector of a focus's editable element: a title, a body, or a note's text in the log drawer. */
export function focusSelector(focus: EditorFocus): string {
  const row = `[data-node-id="${focus.id}"]`
  return isNoteFocus(focus)
    ? `${row} [data-entry-id="${focus.entryId}"] [data-field="note"]`
    : `${row} [data-field="${focus.field}"]`
}

/** The editable element for a focus, if it is rendered. */
export function fieldElement(focus: EditorFocus): HTMLElement | null {
  return document.querySelector<HTMLElement>(focusSelector(focus))
}

/** The row a focus is on, as a title or body focus: a note's row at the start of its title. */
export function rowFocus(focus: EditorFocus): Focus {
  return isNoteFocus(focus) ? { id: focus.id, field: 'title', offset: 0 } : focus
}

/**
 * store.focus with the caret read from the live DOM (typing does not update
 * the stored offset), recorded so undo returns to it. Null when nothing is
 * focused. A note's text, which the drawer writes on blur, is written now
 * when it holds text the store does not have, so an action after it (undo
 * above all) sees the note as typed.
 */
export function liveFocus(store: Store): EditorFocus | null {
  const cur = store.focus
  if (!cur) return null
  const el = fieldElement(cur)
  if (!el || el.ownerDocument.activeElement !== el) return cur
  if (isNoteFocus(cur)) {
    const text = readPlainText(el)
    const stored = store.tree.nodes.get(cur.id)?.log.find((e) => e.id === cur.entryId && !e.deleted)
    if (stored && text !== '' && text !== stored.text) store.setNoteText(cur.id, cur.entryId, text)
    return cur
  }
  const offset = getCaretOffset(el)
  if (offset === cur.offset) return cur
  const here = { ...cur, offset }
  store.setFocus(here)
  return here
}

/** The focused row's depth in the current view, or -1 when it is not on screen. */
function depthOf(store: Store, id: string): number {
  return store.tree.visibleRows(store.zoomId).find((r) => r.node.id === id)?.depth ?? -1
}

/**
 * Whether the row and its subtree are everything the current view shows:
 * deleting it would leave the view empty (and the keyboard stranded).
 */
export function coversView(store: Store, id: string): boolean {
  const inSubtree = new Set(store.tree.subtreeIds(id))
  return store.tree.visibleRows(store.zoomId).every((r) => inSubtree.has(r.node.id))
}

/**
 * Deletes the row with its children and body, as one undo step, no
 * confirmation; the caret goes where the command says. Refused when it would empty the view.
 */
export function deleteNode({ store, focus }: ActionContext): boolean {
  if (coversView(store, focus.id)) return false
  return store.dispatch({ type: 'deleteNode', id: focus.id }) !== null
}

export function indent({ store, focus }: ActionContext): boolean {
  return store.dispatch({ type: 'indent', id: focus.id }) !== null
}

/** Not from the top of the view: that would move the row out of the zoom. */
export function outdent({ store, focus }: ActionContext): boolean {
  if (depthOf(store, focus.id) <= 0) return false
  return store.dispatch({ type: 'outdent', id: focus.id }) !== null
}

export function moveUp({ store, focus }: ActionContext): boolean {
  return store.dispatch({ type: 'moveUp', id: focus.id, caret: { field: focus.field, offset: focus.offset } }) !== null
}

export function moveDown({ store, focus }: ActionContext): boolean {
  return store.dispatch({ type: 'moveDown', id: focus.id, caret: { field: focus.field, offset: focus.offset } }) !== null
}

/** Into the focused row, caret on its first child. A leaf gets its empty first child from Outline's ensure-a-row effect. */
export function zoomIn({ store, navigate, focus }: ActionContext): boolean {
  navigate(`/n/${focus.id}`)
  const first = store.tree.children(focus.id)[0]
  if (first) store.setFocus({ id: first.id, field: 'title', offset: 0 })
  return true
}

/**
 * Opens a heading where it lives: zoomed to its parent (the root for a top-level one), caret at the start of its
 * title. The search palette's Enter, and a click on a heading link. Returns false for a missing or deleted node.
 */
export function openHeading(store: Store, navigate: NavigateFunction, id: string): boolean {
  if (!store.tree.isLive(id)) return false
  const parent = store.tree.effectiveParent(id)
  navigate(parent === null ? '/outline' : `/n/${parent}`)
  store.setFocus({ id, field: 'title', offset: 0 })
  return true
}

/**
 * Up to the zoomed node's parent (the root from a top-level zoom). From the zoomed heading's own
 * prose (Writing mode's zoom header), the caret lands at the end of that heading's title, as
 * `zoomOutToHeading` does: the prose has no row of its own in the view above (issue #70).
 */
export function zoomOut({ store, navigate, focus }: ActionContext): boolean {
  if (focus.id === store.zoomId) return zoomOutToHeading(store, navigate)
  const zoomId = store.zoomId
  if (zoomId === null) return false
  const parentId = store.tree.nodes.has(zoomId) ? store.tree.effectiveParent(zoomId) : null
  navigate(parentId === null ? '/outline' : `/n/${parentId}`)
  return true
}

/**
 * Up to the zoomed node's parent, the caret at the end of the heading just left (issue #70):
 * Escape from the zoomed heading's prose, and Escape with no row focused. False at the root.
 */
export function zoomOutToHeading(store: Store, navigate: NavigateFunction): boolean {
  const zoomId = store.zoomId
  if (zoomId === null) return false
  const node = store.tree.nodes.get(zoomId)
  const parentId = node ? store.tree.effectiveParent(zoomId) : null
  navigate(parentId === null ? '/outline' : `/n/${parentId}`)
  if (node && store.tree.isLive(zoomId)) store.setFocus({ id: zoomId, field: 'title', offset: node.title.length })
  return true
}

/** Folds or unfolds the focused row; a row without children has nothing to fold. */
export function foldToggle({ store, focus }: ActionContext): boolean {
  const node = store.tree.nodes.get(focus.id)
  if (!node || store.tree.children(node.id).length === 0) return false
  return store.dispatch({ type: 'setCollapsed', id: node.id, collapsed: !node.collapsed }) !== null
}

/**
 * Folds every open row with children in the view, as one undo step. A caret
 * the fold hides goes to the end of its nearest visible ancestor's title (the
 * top-level row it sits under), as a single-row fold does; one that stays visible stays put.
 * Needs no focus: the shell runs it with no row focused.
 */
export function foldAll({ store }: Pick<ActionContext, 'store'>): boolean {
  const before = liveFocus(store)
  if (!store.dispatch({ type: 'foldAll', zoomId: store.zoomId })) return false
  if (before) {
    const visible = new Set(store.tree.visibleRows(store.zoomId).map((r) => r.node.id))
    if (!visible.has(before.id)) {
      const ancestor = store.tree.ancestors(before.id).reverse().find((a) => visible.has(a.id))
      if (ancestor) store.setFocus({ id: ancestor.id, field: 'title', offset: ancestor.title.length })
    }
  }
  return true
}

/** Opens every folded row in the view, hidden ones too, as one undo step; the caret stays. */
export function unfoldAll({ store }: Pick<ActionContext, 'store'>): boolean {
  liveFocus(store)
  return store.dispatch({ type: 'unfoldAll', zoomId: store.zoomId }) !== null
}

/** Whether anything in the view is open to fold: what foldAllToggle will do, for its label. */
export function canFoldAll(store: Store): boolean {
  return openFoldable(store.tree, store.zoomId).length > 0
}

/** Fold all when anything in the view is open to fold, else unfold all (the toolbar's Fold hold, the Views nav button). */
export function foldAllToggle(ctx: Pick<ActionContext, 'store'>): boolean {
  return canFoldAll(ctx.store) ? foldAll(ctx) : unfoldAll(ctx)
}

export function undo(ctx: ActionContext): boolean {
  return history(ctx, 'undo')
}

export function redo(ctx: ActionContext): boolean {
  return history(ctx, 'redo')
}

function history({ store, focus }: ActionContext, which: 'undo' | 'redo'): boolean {
  const el = fieldElement(focus)
  // From a note (the actions get its row's title): its text is in the store already (liveFocus).
  const note = isNoteFocus(store.focus) ? store.focus : null
  const noteEl = note && fieldElement(note)
  const result = which === 'undo' ? store.undo() : store.redo()
  if (!result) return false
  if (note && noteEl) {
    // The store never writes into a focused field, so bring the note in line.
    const entry = store.tree.nodes.get(note.id)?.log.find((e) => e.id === note.entryId && !e.deleted)
    if (entry && readPlainText(noteEl) !== entry.text) {
      noteEl.textContent = toDomText(entry.text)
      setCaretOffset(noteEl, entry.text.length)
    }
  }
  // The store never writes into a focused field, so bring this one in line.
  const live = store.tree.nodes.get(focus.id)
  if (el && live && readPlainText(el) !== live[focus.field]) el.textContent = toDomText(live[focus.field])
  const f = result.focus
  if (el && f && !isNoteFocus(f) && f.id === focus.id && f.field === focus.field) setCaretOffset(el, f.offset)
  return true
}

/** Leaves editing: blurs the field (closing the on-screen keyboard) and clears the focus. */
export function done({ store }: ActionContext): boolean {
  const active = document.activeElement
  if (active instanceof HTMLElement) active.blur()
  store.setFocus(null)
  return true
}

/** Cycles the focused row's todo: none -> TODO -> DONE -> none. The caret stays. */
export function cycleTodo({ store, focus }: ActionContext): boolean {
  return store.dispatch({ type: 'cycleTodo', id: focus.id }) !== null
}

/** A new sibling below the focused row with the same todo state (org's M-S-RET); the caret goes to it. */
export function chainTodo({ store, focus }: ActionContext): boolean {
  const node = store.tree.nodes.get(focus.id)
  if (!node) return false
  return store.dispatch({ type: 'createSibling', afterId: focus.id, todo: node.todo }) !== null
}

/**
 * Where the caret goes once the row (with its subtree) has left its place in
 * the view: the row after it, else the row before, else nowhere. Read from
 * the view's rows before the move; the zoom never changes. Undefined when the
 * row isn't in this view (leave the focus alone).
 */
export function focusAfterMove(store: Store, id: string): Focus | null | undefined {
  const rows = store.tree.visibleRows(store.zoomId)
  const at = rows.findIndex((r) => r.node.id === id)
  if (at < 0) return undefined
  const moving = new Set(store.tree.subtreeIds(id))
  const next = rows.slice(at + 1).find((r) => !moving.has(r.node.id)) ?? rows[at - 1]
  return next ? { id: next.node.id, field: 'title', offset: 0 } : null
}

/**
 * Archive (issue #38): archives the focused row, or dearchives it when it was archived
 * (Opt+Shift+A, C-c C-x C-s); `toggleArchiveTag` tags it in place (C-c C-x a). An archive or
 * dearchive moves the row, and the caret holds its place, on the row after it, as after a
 * teleport, even when the row lands somewhere still on screen (an open Archive heading); the
 * echo line says where it went and how to undo (issue #45). A tag toggle, which leaves the row
 * where it is, moves the caret only when the row folds out of the view.
 */
export function archive({ store, focus }: Pick<ActionContext, 'store' | 'focus'>, type: 'archiveOrRestore' | 'toggleArchiveTag' = 'archiveOrRestore'): boolean {
  const next = focusAfterMove(store, focus.id)
  const parentBefore = store.tree.effectiveParent(focus.id)
  if (store.dispatch({ type, id: focus.id }) === null) return false
  const parentAfter = store.tree.effectiveParent(focus.id)
  const moved = parentAfter !== parentBefore
  const shown = store.tree.visibleRows(store.zoomId).some((r) => r.node.id === focus.id)
  if ((moved || !shown) && next !== undefined) store.setFocus(next)
  if (moved) {
    const node = store.tree.nodes.get(focus.id)
    const parent = parentAfter === null ? null : store.tree.nodes.get(parentAfter)
    const target = archiveTarget(store.tree)
    const where = node && wasArchived(node)
      ? `Archived under ${target?.title || 'Archive'}`
      : parent ? `Restored to ${parent.title || 'an untitled heading'}` : 'Restored to the top level'
    flashEcho(`${where} · ${undoKeyLabel()} to undo`)
  }
  return true
}

/** Opens the teleport palette for the focused row (the zoom stays; any row may go, even the view's only one). */
export function teleport({ store, focus }: ActionContext): boolean {
  store.setTeleport(focus.id)
  return true
}

/**
 * Adds a dated note to the focused row (Cmd+Shift+N, the toolbar's Note):
 * opens its log drawer and puts the caret in the new entry. False with no focused row.
 */
export function addNote({ store, focus }: { store: Store; focus: EditorFocus | null }): boolean {
  if (!focus) return false
  const entryId = store.addNote(focus.id)
  if (entryId === null) return false
  // The panel shows this row's notes: the new one lands there, and openDrawers is the panel's to leave alone.
  if (store.notesPanel !== focus.id) store.openDrawer(focus.id)
  store.setFocus({ kind: 'note', id: focus.id, entryId })
  return true
}

/** Opens the task picker for the focused row. */
export function openPicker({ store, focus }: ActionContext): boolean {
  store.setPicker(focus.id)
  return true
}

/** Opens one focused picker for the focused row (issue #72): Opt+S scheduled, Opt+D deadline, Opt+Q tags, Opt+Shift+T state. */
export function openFocusedPicker({ store, focus }: ActionContext, kind: Exclude<PickerKind, 'task'>): boolean {
  store.setPicker(focus.id, kind)
  return true
}

/**
 * Opt+Shift+J: opens or closes the focused row's log drawer. With the notes
 * panel on the row, closes the panel instead (openDrawers is left alone).
 * Closing a drawer whose note holds the caret settles the note and lands the
 * caret at the end of the title.
 */
export function toggleNotes({ store, focus }: { store: Store; focus: EditorFocus | null }): boolean {
  if (!focus) return false
  if (store.notesPanel === focus.id) {
    closePanel(store, { toNote: true })
    return true
  }
  const closing = store.openDrawers.has(focus.id)
  const inNote = closing && isNoteFocus(focus)
  if (inNote) liveFocus(store)
  store.toggleDrawer(focus.id)
  if (inNote) {
    const title = store.tree.nodes.get(focus.id)?.title ?? ''
    store.setFocus({ id: focus.id, field: 'title', offset: title.length })
  }
  return true
}

/**
 * Ctrl+Opt+J: pops the notes out into the panel on the focused row, the caret
 * in the focused note of that row, else the row's newest note, else where it
 * was. On the panel's row again, closes the panel.
 */
export function popNotes({ store, focus }: { store: Store; focus: EditorFocus | null }): boolean {
  if (!focus) return false
  if (store.notesPanel === focus.id) {
    closePanel(store, { toNote: true })
    return true
  }
  liveFocus(store)
  store.openNotesPanel(focus.id)
  if (!isNoteFocus(focus)) {
    const node = store.tree.nodes.get(focus.id)
    const notes = node ? liveLog(node) : []
    const newest = notes[notes.length - 1]
    if (newest) store.setFocus({ kind: 'note', id: focus.id, entryId: newest.id })
  }
  return true
}

/**
 * Closes the notes panel (Escape or Ctrl+Opt+J in it, the × button, Opt+H,
 * Opt+Shift+J or Ctrl+Opt+J on its row). The note with the caret is written
 * first and settles as the panel unmounts. The caret then goes to that note
 * in the row's drawer when `toNote`, the drawer is open and the note still
 * holds text; else to the end of the row's title. A caret on another row
 * stays there (the panel is pinned to its row, not to the caret).
 */
export function closePanel(store: Store, { toNote }: { toNote: boolean }): void {
  const id = store.notesPanel
  if (id === null) return
  const cur = store.focus
  const inNote = isNoteFocus(cur) && cur.id === id
  let keepsText = false
  if (inNote) {
    liveFocus(store)
    const el = fieldElement(cur)
    const stored = store.tree.nodes.get(id)?.log.find((e) => e.id === cur.entryId && !e.deleted)
    keepsText = !!stored && (el ? readPlainText(el) : stored.text) !== ''
  }
  store.closeNotesPanel()
  if (cur && !inNote && cur.id !== id) return
  const node = store.tree.nodes.get(id)
  if (!node || node.deleted_at !== null) return
  if (toNote && inNote && keepsText && store.openDrawers.has(id)) store.setFocus({ kind: 'note', id, entryId: cur.entryId })
  else store.setFocus({ id, field: 'title', offset: node.title.length })
}
