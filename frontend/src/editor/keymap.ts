import type { Command } from '@/model/commands'
import { liveLog } from '@/model/log'
import type { Node } from '@/model/types'

/** Where the caret is when a key goes down, read from the live DOM. */
export type KeyContext = {
  node: Node
  field: 'title' | 'body'
  atStart: boolean
  atEnd: boolean
  offset: number
  /** The focused field holds no text. */
  isEmpty: boolean
  hasPrevSibling: boolean
  /** The node has live children (so it can fold). */
  hasChildren: boolean
  /** The row and its subtree are everything the current view shows (deleting it would strand the keyboard). */
  isOnlyRow: boolean
  /** The row's depth in the current view (0 = top of the view). */
  depth: number
  /** The view is in Writing mode (writing/mode.ts). */
  writing?: boolean
  /** The field is the zoomed heading's own body, in the zoom header (Writing mode only). */
  zoomHeader?: boolean
}

/**
 * A command to dispatch, a view action the row carries out, or null to leave
 * the key to the browser. leaveBody: the caret goes to the end of the title
 * (an empty body then disappears).
 */
export type KeyAction =
  | Command
  | 'zoomIn'
  | 'zoomOut'
  | 'focusBody'
  | 'leaveBody'
  | 'undo'
  | 'redo'
  | 'openPicker'
  | 'pickScheduled'
  | 'pickDeadline'
  | 'pickTags'
  | 'pickState'
  | 'teleport'
  | 'archive'
  | 'addNote'
  | 'toggleNotes'
  | 'popNotes'
  | 'foldAllToggle'
  | 'newSubheading'
  | 'markupBold'
  | 'markupItalic'
  | 'markupCode'
  | null

export type Keys = Pick<KeyboardEvent, 'key' | 'code' | 'metaKey' | 'altKey' | 'shiftKey' | 'ctrlKey'>

/**
 * The physical keys the row binds with Opt. Opt chords match on e.code: on a
 * Mac, Opt+T's key is a dagger, so e.key says nothing about which key it was.
 */
export const OPT_CODES: ReadonlySet<string> = new Set([
  'Enter',
  'Period',
  'Digit1',
  'Digit2',
  'Digit3',
  'KeyT',
  'KeyK',
  'KeyS',
  'KeyD',
  'KeyQ',
  'KeyJ',
  'KeyZ',
  'Backspace',
])

/** Opt+Shift+A: archive the row, or dearchive it (issue #38). Bare Opt+A is the Agenda, the shell's. */
export function isArchiveKey(e: Keys): boolean {
  return e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyA'
}

/** Ctrl+Opt+J (by code): the notes panel pops out. */
/** Ctrl+Opt+J: pops a row's notes into the panel, or closes it. */
export function isPopNotes(e: Keys): boolean {
  return e.ctrlKey && e.altKey && !e.shiftKey && !e.metaKey && e.code === 'KeyJ'
}

/**
 * Keys the outline keeps from the browser even when keyToCommand has nothing
 * for them: Tab would move focus out, Ctrl+O would open a line, Ctrl+Enter
 * would split a title, and every Opt chord the row binds would type a
 * character (Opt+. on a leaf must not type a glyph) or, for Opt+Shift+Backspace
 * on the view's only row, fall through to WebKit's delete. Plain Opt+Backspace
 * (word delete) is not ours.
 */
export function ownsKey(e: Keys): boolean {
  if (e.ctrlKey) {
    if (isPopNotes(e)) return true
    return !e.metaKey && !e.altKey && (e.key.toLowerCase() === 'o' || e.key === 'Enter')
  }
  if (e.metaKey) return !e.altKey && !e.shiftKey && (e.key === 'Enter' || ['b', 'i', 'e'].includes(e.key.toLowerCase()))
  if (e.altKey) return (OPT_CODES.has(e.code) && (e.code !== 'Backspace' || e.shiftKey)) || isArchiveKey(e)
  return e.key === 'Tab'
}

/**
 * The desktop key table (Safari-safe). Up/Down between rows is not here:
 * whether the caret is on a field's first or last line needs layout, so Row
 * handles it. Cmd binds nothing here except Cmd+Z / Cmd+Shift+Z (OS convention).
 */
export function keyToCommand(e: Keys, ctx: KeyContext): KeyAction {
  const { node, field } = ctx
  const id = node.id
  // Ctrl is the Mac's emacs-style text keys; only Ctrl+O (the body) is ours.
  if (e.ctrlKey) {
    if (isPopNotes(e)) return 'popNotes'
    if (e.metaKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'o') return null
    return field === 'title' ? 'focusBody' : 'leaveBody'
  }
  const mods = (e.metaKey ? 'M' : '') + (e.altKey ? 'A' : '') + (e.shiftKey ? 'S' : '')

  switch (`${mods}${e.altKey ? e.code : e.key.length === 1 ? e.key.toLowerCase() : e.key}`) {
    case 'Enter':
      if (field !== 'title') return null
      // Writing: a heading's title leads straight into its prose (an empty one too).
      if (ctx.writing && (ctx.atEnd || ctx.isEmpty)) return 'focusBody'
      if (ctx.isEmpty && ctx.depth > 0) return { type: 'outdent', id }
      // At the end of a row whose children show, the new row is their first (Workflowy);
      // otherwise it follows the row and its (folded) subtree.
      if (ctx.atEnd && ctx.hasChildren && !node.collapsed) return { type: 'createChild', parentId: id, first: true }
      if (ctx.atEnd) return { type: 'createSibling', afterId: id }
      return { type: 'splitTitle', id, offset: ctx.offset }
    // Opt+Enter goes into the row (zoom); Opt+Shift+Enter is below. In Writing mode, from a body, it's
    // org's M-RET: the next heading (none inside the zoomed heading's own body).
    case 'AEnter':
      if (ctx.writing && field === 'body') return ctx.zoomHeader ? null : { type: 'createSibling', afterId: id }
      return 'zoomIn'
    // Zoom in from anywhere, in both modes (Opt+Enter is New Heading in a Writing body).
    case 'MEnter':
      return 'zoomIn'
    // Org's inline markup, in a title or body.
    case 'Mb':
      return 'markupBold'
    case 'Mi':
      return 'markupItalic'
    case 'Me':
      return 'markupCode'
    case 'SEnter':
      return field === 'title' ? 'focusBody' : null
    // Org's M-S-RET: a new sibling that inherits this row's state (TODO stays TODO, DONE stays DONE).
    case 'ASEnter':
      // Writing: a new subheading, this heading's first child, right after the prose it follows.
      if (ctx.writing && field === 'body') return 'newSubheading'
      return field === 'title' ? { type: 'createSibling', afterId: id, todo: node.todo } : null
    case 'Tab':
      return ctx.hasPrevSibling ? { type: 'indent', id } : null
    case 'STab':
      return ctx.depth > 0 ? { type: 'outdent', id } : null
    case 'AArrowUp':
      return { type: 'moveUp', id, caret: { field, offset: ctx.offset } }
    case 'AArrowDown':
      return { type: 'moveDown', id, caret: { field, offset: ctx.offset } }
    case 'Escape':
      // Up one rung (issue #70): a body to its title, a title out of the zoom. The zoomed
      // heading's own prose has no title in its view, so it zooms out (onto that heading).
      if (ctx.zoomHeader) return 'zoomOut'
      return field === 'body' ? 'leaveBody' : 'zoomOut'
    case 'APeriod': {
      if (!ctx.hasChildren) return null
      return { type: 'setCollapsed', id, collapsed: !node.collapsed }
    }
    // The whole view, from any row or field (the shell runs the same key with no row focused).
    case 'ASPeriod':
      return 'foldAllToggle'
    case 'ADigit1':
    case 'ADigit2':
    case 'ADigit3': {
      const letter = { Digit1: 'A', Digit2: 'B', Digit3: 'C' }[e.code as 'Digit1']
      return { type: 'setTaskField', id, field: 'priority', value: node.priority === letter ? null : letter }
    }
    case 'AKeyT':
      return { type: 'cycleTodo', id }
    case 'Backspace':
      if (!ctx.atStart) return null
      // A body never joins into its title: at its start, only an empty one goes.
      if (field === 'body') return ctx.isEmpty ? 'leaveBody' : null
      if (!ctx.isEmpty) return { type: 'joinWithPrevious', id }
      // Only a bare row goes: never one holding children, a body or notes, never the view's last.
      if (ctx.hasChildren || node.body !== '' || liveLog(node).length > 0 || ctx.isOnlyRow) return null
      return { type: 'deleteNode', id }
    case 'ASBackspace':
      // The explicit subtree delete: children, body and notes go too (one undo brings them back).
      return ctx.isOnlyRow ? null : { type: 'deleteNode', id }
    case 'AKeyK':
      return 'openPicker'
    // The focused pickers (issue #72): one field each.
    case 'AKeyS':
      return 'pickScheduled'
    case 'AKeyD':
      return 'pickDeadline'
    case 'AKeyQ':
      return 'pickTags'
    case 'ASKeyT':
      return 'pickState'
    case 'ASKeyK':
      return 'teleport'
    case 'ASKeyA':
      return 'archive'
    // A dated note in the row's log drawer.
    case 'AKeyJ':
      return 'addNote'
    case 'ASKeyJ':
      return 'toggleNotes'
    case 'AKeyZ':
    case 'Mz':
      return 'undo'
    case 'ASKeyZ':
    case 'MSz':
      return 'redo'
    default:
      return null
  }
}
