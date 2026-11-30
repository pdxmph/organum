import type { Priority, Todo } from '@/model/types'

/**
 * Emacs keys: org-mode's own bindings, prefix chords and all, for a row's title and body when
 * Settings > Keys says Emacs. A port of the Mac's `EmacsKeys.swift` (organon-apple
 * `OrganonCore/Sources/OrganonCore/Editor/EmacsKeys.swift`): where org has a key for a feature it is
 * org's; Organon's own features sit under org's `C-c C-x` with mnemonic letters. Ctrl is `C-`,
 * Option is `M-` (Meta). Key names: a letter lowercased, "Enter", "Tab", "ArrowUp", " " for space.
 */
export type EKey = { key: string; ctrl?: boolean; alt?: boolean; shift?: boolean }

/** The Organon key that a binding stands for, pressed as if typed (its own handling then runs it). */
export type Chord = { key?: string; code: string; alt?: boolean; shift?: boolean; ctrl?: boolean; meta?: boolean }

export type RowAction =
  | 'todoBack'
  | 'priorityUp'
  | 'priorityDown'
  | 'priorityA'
  | 'priorityB'
  | 'priorityC'
  | 'priorityNone'
  | 'nextHeading'
  | 'previousHeading'
  | 'nextSibling'
  | 'previousSibling'
  | 'parent'
  | 'newRowAfter'
  | 'widen'
  | 'followLink'
  | 'back'
  | 'documentStart'
  | 'documentEnd'

export type TextOp = 'wordForward' | 'wordBackward' | 'killWord'

/** What a binding runs. */
export type Target =
  /** An Organon key, pressed as if typed: the row's or the app's own handling runs it. */
  | { kind: 'chord'; chord: Chord }
  /** Up / Down: the row's move between rows, else a line within the field. */
  | { kind: 'line'; dir: 'up' | 'down' }
  | { kind: 'text'; op: TextOp }
  | { kind: 'row'; action: RowAction }
  /** A view, by route. */
  | { kind: 'navigate'; to: string }
  /** Swallowed: `C-x C-s` (the outline saves on its own). */
  | { kind: 'nothing' }

export type Scope = 'any' | 'title' | 'body'

/** label null: an alias the key reference doesn't list. */
export type Binding = { sequence: EKey[]; target: Target; scope: Scope; label: string | null }

const C = (key: string, shift = false): EKey => ({ key, ctrl: true, shift })
const M = (key: string, shift = false): EKey => ({ key, alt: true, shift })
const K = (key: string, shift = false): EKey => ({ key, shift })
const Cc = C('c')
const Cx = C('x')

const chord = (code: string, mods: Omit<Chord, 'code'> = {}): Target => ({ kind: 'chord', chord: { code, ...mods } })
const opt = (code: string, shift = false) => chord(code, { alt: true, shift })
const row = (action: RowAction): Target => ({ kind: 'row', action })
const text = (op: TextOp): Target => ({ kind: 'text', op })
const b = (sequence: EKey[], target: Target, label: string | null, scope: Scope = 'any'): Binding => ({ sequence, target, scope, label })

/** Every binding, in the key reference's order, as the Mac's EMACS_BINDINGS (minus what the PWA has no feature for). */
export const EMACS_BINDINGS: Binding[] = [
  // Structure
  b([K('Tab')], opt('Period'), 'Fold / unfold the row'),
  b([K('Tab', true)], opt('Period', true), 'Fold all; with nothing open, unfold all'),
  b([M('Enter')], chord('Enter', { key: 'Enter' }), 'New row (splits mid-title)', 'title'),
  b([M('Enter')], row('newRowAfter'), null, 'body'),
  b([C('Enter')], row('newRowAfter'), 'New row after this one and its children'),
  b([M('Enter', true)], opt('Enter', true), 'New row with the same TODO state'),
  b([M('ArrowLeft')], chord('Tab', { key: 'Tab', shift: true }), 'Outdent (promote)', 'title'),
  b([M('ArrowRight')], chord('Tab', { key: 'Tab' }), 'Indent (demote)', 'title'),
  b([M('ArrowLeft', true)], chord('Tab', { key: 'Tab', shift: true }), null, 'title'),
  b([M('ArrowRight', true)], chord('Tab', { key: 'Tab' }), null, 'title'),
  b([M('ArrowUp')], opt('ArrowUp'), 'Move the row up'),
  b([M('ArrowDown')], opt('ArrowDown'), 'Move the row down'),
  b([Cc, C('x'), C('w')], opt('Backspace', true), 'Delete the row and its children (cut subtree)'),
  b([Cc, C('w')], opt('KeyK', true), 'Teleport the row (refile)'),

  // Tasks
  b([Cc, C('t')], opt('KeyT'), 'Cycle TODO'),
  b([K('ArrowRight', true)], opt('KeyT'), 'TODO state forward', 'title'),
  b([K('ArrowLeft', true)], row('todoBack'), 'TODO state back', 'title'),
  b([K('ArrowUp', true)], row('priorityUp'), 'Priority up (none, B, A)', 'title'),
  b([K('ArrowDown', true)], row('priorityDown'), 'Priority down (none, B, C)', 'title'),
  b([Cc, K(','), K('a')], row('priorityA'), 'Priority A (C-c , then B, C, or SPC for none)'),
  b([Cc, K(','), K('b')], row('priorityB'), null),
  b([Cc, K(','), K('c')], row('priorityC'), null),
  b([Cc, K(','), K(' ')], row('priorityNone'), null),
  b([Cc, C('s')], opt('KeyK'), 'Schedule: the task picker'),
  b([Cc, C('d')], opt('KeyK'), 'Deadline: the task picker'),
  b([Cc, C('q')], opt('KeyK'), 'Tags: the task picker'),
  b([Cc, C('c')], opt('KeyX'), 'Tick the checkbox at the caret'),
  b([Cc, C('z')], opt('KeyJ'), 'Add a dated note'),

  // Moving around
  b([C('n')], { kind: 'line', dir: 'down' }, 'Next line, then the next row'),
  b([C('p')], { kind: 'line', dir: 'up' }, 'Previous line, then the previous row'),
  b([Cc, C('n')], row('nextHeading'), 'Next heading'),
  b([Cc, C('p')], row('previousHeading'), 'Previous heading'),
  b([Cc, C('f')], row('nextSibling'), 'Next heading, same level'),
  b([Cc, C('b')], row('previousSibling'), 'Previous heading, same level'),
  b([Cc, C('u')], row('parent'), 'Up to the parent heading'),
  b([Cc, K("'")], chord('KeyO', { key: 'o', ctrl: true }), "Edit the row's body / back to the title"),
  b([C('o')], chord('KeyO', { key: 'o', ctrl: true }), null),
  b([Cc, C('o')], row('followLink'), 'Follow the link at the caret'),
  b([Cc, K('&', true)], row('back'), 'Back (mark ring)'),
  b([Cc, K('7', true)], row('back'), null),
  b([Cx, K('n'), K('s')], chord('Enter', { key: 'Enter', meta: true }), 'Zoom into the row (narrow)'),
  b([Cx, K('n'), K('w')], row('widen'), 'The whole outline (widen)'),
  b([C('s')], opt('Slash', true), 'Find (search)'),

  // Views
  b([Cc, K('a'), K('a')], { kind: 'navigate', to: '/' }, 'The agenda'),
  b([Cc, K('a'), K('t')], { kind: 'navigate', to: '/open' }, 'Open tasks (the global TODO list)'),
  b([Cc, K('a'), K('l')], { kind: 'navigate', to: '/log' }, 'The log'),
  b([Cc, K('a'), K('o')], { kind: 'navigate', to: '/outline' }, 'The outline'),
  b([Cc, C('e')], opt('KeyP', true), 'Preview as a document (export)'),

  // Organon's own, under C-c C-x
  b([Cc, Cx, K('z')], opt('KeyJ', true), "Show / hide the row's notes"),
  b([Cc, Cx, C('z')], chord('KeyJ', { alt: true, ctrl: true }), "The row's notes in a panel"),
  b([Cc, Cx, K('w')], opt('KeyW'), 'Writing mode'),
  b([Cc, Cx, K('m')], opt('KeyM'), 'Calm / Full'),
  b([Cc, Cx, K('t')], opt('KeyH', true), 'Next theme'),

  // Editing
  b([C('/')], opt('KeyZ'), 'Undo (also C-_ and C-x u)'),
  b([C('-', true)], opt('KeyZ'), null),
  b([C('_', true)], opt('KeyZ'), null),
  b([Cx, K('u')], opt('KeyZ'), null),
  b([C('/', true)], opt('KeyZ', true), 'Redo'),
  b([C('?', true)], opt('KeyZ', true), null),
  b([M('f')], text('wordForward'), 'Forward a word'),
  b([M('b')], text('wordBackward'), 'Back a word'),
  b([M('d')], text('killWord'), 'Kill the next word'),
  // Org's beginning-of-buffer and end-of-buffer: the view is the buffer (issue #8).
  b([M('<', true)], row('documentStart'), 'Start of the view (the first row)'),
  b([M(',', true)], row('documentStart'), null),
  b([M('>', true)], row('documentEnd'), 'End of the view (the last row)'),
  b([M('.', true)], row('documentEnd'), null),
  b([Cx, C('s')], { kind: 'nothing' }, 'Nothing: the outline saves on its own'),
  b([C('h'), K('b')], opt('KeyH'), 'These keys (describe bindings)'),
]

/** What a press comes to. */
export type Resolution =
  /** A prefix: more keys to come. The echo line shows the notation so far ("C-c C-x-"). */
  | { kind: 'pending'; echo: string }
  | { kind: 'run'; target: Target }
  /** A sequence no binding has: beep and drop it. */
  | { kind: 'unbound'; echo: string }
  /** C-g: the prefix, if any, is dropped. */
  | { kind: 'cancelled' }
  /** No binding starts with this key and no prefix is pending: Organon's own handling. */
  | { kind: 'passThrough' }

const same = (a: EKey, b: EKey) => a.key === b.key && !!a.ctrl === !!b.ctrl && !!a.alt === !!b.alt && !!a.shift === !!b.shift

/** A single-character key lowercased, as the bindings are written. */
const normalized = (k: EKey): EKey => (k.key.length === 1 ? { ...k, key: k.key.toLowerCase() } : k)

const covers = (scope: Scope, field: 'title' | 'body') => scope === 'any' || scope === field

/** The prefix state machine: one for the app (only one field holds the keyboard). */
export class EmacsKeymap {
  pending: EKey[] = []
  readonly bindings: Binding[]
  constructor(bindings: Binding[] = EMACS_BINDINGS) {
    this.bindings = bindings
  }

  get isPending() {
    return this.pending.length > 0
  }

  reset() {
    this.pending = []
  }

  press(keys: EKey, field: 'title' | 'body'): Resolution {
    const key = normalized(keys)
    if (same(key, { key: 'g', ctrl: true })) {
      this.pending = []
      return { kind: 'cancelled' }
    }
    const seq = [...this.pending, key]
    const live = this.bindings.filter((b) => covers(b.scope, field) && b.sequence.length >= seq.length)
    const hit = live.find((b) => b.sequence.length === seq.length && b.sequence.every((k, i) => same(normalized(k), seq[i])))
    if (hit) {
      this.pending = []
      return { kind: 'run', target: hit.target }
    }
    if (live.some((b) => seq.every((k, i) => same(normalized(b.sequence[i]), k)))) {
      this.pending = seq
      return { kind: 'pending', echo: `${emacsNotation(seq)}-` }
    }
    const was = this.pending.length > 0
    this.pending = []
    return was ? { kind: 'unbound', echo: `${emacsNotation(seq)} is undefined` } : { kind: 'passThrough' }
  }
}

const NAMES: Record<string, string> = {
  Enter: 'RET',
  Tab: 'TAB',
  Escape: 'ESC',
  Backspace: 'DEL',
  ' ': 'SPC',
  ArrowUp: '<up>',
  ArrowDown: '<down>',
  ArrowLeft: '<left>',
  ArrowRight: '<right>',
}

/** A sequence in Emacs's notation: "C-c C-t", "M-S-<right>", "C-h b", "S-TAB". */
export function emacsNotation(seq: EKey[]): string {
  return seq
    .map((k) => {
      const name = NAMES[k.key] ?? k.key
      // A shifted punctuation key names its character ("M-<", "C-?"), not Shift.
      const punctuation = k.key.length === 1 && !/\p{L}/u.test(k.key)
      return (k.ctrl ? 'C-' : '') + (k.alt ? 'M-' : '') + (k.shift && !punctuation ? 'S-' : '') + name
    })
    .join(' ')
}

/** The US-layout character of a physical key, plain and shifted: Option rewrites e.key, so Meta keys are read by code. */
const CODE_CHARS: Record<string, [string, string]> = {
  Comma: [',', '<'],
  Period: ['.', '>'],
  Slash: ['/', '?'],
  Minus: ['-', '_'],
  Equal: ['=', '+'],
  Semicolon: [';', ':'],
  Quote: ["'", '"'],
  BracketLeft: ['[', '{'],
  BracketRight: [']', '}'],
  Backslash: ['\\', '|'],
  Backquote: ['`', '~'],
  Space: [' ', ' '],
  Digit1: ['1', '!'],
  Digit2: ['2', '@'],
  Digit3: ['3', '#'],
  Digit4: ['4', '$'],
  Digit5: ['5', '%'],
  Digit6: ['6', '^'],
  Digit7: ['7', '&'],
  Digit8: ['8', '*'],
  Digit9: ['9', '('],
  Digit0: ['0', ')'],
}

/**
 * A keydown as the bindings name it. With Option (Meta) or Ctrl the key is read from the physical
 * key (Option turns f into ƒ; Ctrl can turn a letter into a control character), on a US layout;
 * otherwise e.key.
 */
export function eventKey(e: Pick<KeyboardEvent, 'key' | 'code' | 'altKey' | 'ctrlKey' | 'shiftKey'>): EKey {
  let key = e.key
  if (e.altKey || e.ctrlKey) {
    if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3).toLowerCase()
    else if (CODE_CHARS[e.code]) key = CODE_CHARS[e.code][e.shiftKey ? 1 : 0]
  }
  return { key, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey }
}

// --- Row actions (pure parts) -------------------------------------------------------------------

/** Org's priority up, with org-priority-start-cycle-with-default: none → B → A → none. */
export function priorityUp(p: Priority | null): Priority | null {
  return p === null || p === 'C' ? 'B' : p === 'B' ? 'A' : null
}

/** Org's priority down: none → B → C → none. */
export function priorityDown(p: Priority | null): Priority | null {
  return p === null || p === 'A' ? 'B' : p === 'B' ? 'C' : null
}

/**
 * The TODO state back, the reverse of cycleTodo (none → TODO → DONE → none): none → DONE → TODO →
 * none. NEXT, WAITING and CANCELLED, which the cycle doesn't visit, go back to TODO.
 */
export function previousTodo(t: Todo | null): Todo | null {
  if (t === null) return 'DONE'
  if (t === 'DONE') return 'TODO'
  if (t === 'TODO') return null
  return 'TODO'
}
