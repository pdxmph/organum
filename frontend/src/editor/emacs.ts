import type { Priority, Todo } from '@/model/types'
import { stepState } from '@/model/todoStates'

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
  | 'todoForward'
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
  | 'promote'
  | 'archiveTag'
  | 'demote'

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
  /** Back or forward in the browser's history (Doom's SPC b [ and ]). */
  | { kind: 'history'; delta: -1 | 1 }
  /** Swallowed: a key that does nothing on purpose. */
  | { kind: 'nothing' }

/**
 * any: a row's title or body, and a page with no row focused when the target needs no row.
 * anywhere (the Doom leader): every field and every page; a target that needs a row says so on a
 * page instead of running.
 */
export type Scope = 'any' | 'title' | 'body' | 'anywhere'

/**
 * label null: an alias the key reference doesn't list. whichKey: the which-key menu's wording where
 * it differs from the key reference's (an alias the reference leaves out can still be named there).
 */
export type Binding = {
  sequence: EKey[]
  target: Target
  scope: Scope
  label: string | null
  whichKey?: string
  section?: Section
}

/**
 * What a key is for, which the which-key menu groups its entries by under small headings, so the
 * menu teaches the keys by kind (issue #44). In the menu's order; an entry with none goes last.
 */
export const SECTIONS = ['Navigation', 'Structure', 'Tasks', 'Views', 'Editing', 'File', 'Help'] as const
export type Section = (typeof SECTIONS)[number]

/** Puts each binding in `section`, unless it names its own. */
const inSection = <T extends { section?: Section }>(section: Section, list: T[]): T[] =>
  list.map((x) => (x.section ? x : { ...x, section }))
/** One binding in a section other than its block's. */
const at = (section: Section, x: Binding): Binding => ({ ...x, section })

/** The label the which-key menu shows for a binding (null: not listed). */
export const menuLabel = (b: Binding) => b.whichKey ?? b.label

const C = (key: string, shift = false): EKey => ({ key, ctrl: true, shift })
const M = (key: string, shift = false): EKey => ({ key, alt: true, shift })
const K = (key: string, shift = false): EKey => ({ key, shift })
const Cc = C('c')
const Cx = C('x')

const chord = (code: string, mods: Omit<Chord, 'code'> = {}): Target => ({ kind: 'chord', chord: { code, ...mods } })
const opt = (code: string, shift = false) => chord(code, { alt: true, shift })
const row = (action: RowAction): Target => ({ kind: 'row', action })
const text = (op: TextOp): Target => ({ kind: 'text', op })
const b = (sequence: EKey[], target: Target, label: string | null, scope: Scope = 'any', whichKey?: string): Binding =>
  whichKey === undefined ? { sequence, target, scope, label } : { sequence, target, scope, label, whichKey }

/** Every binding, in the key reference's order, as the Mac's EMACS_BINDINGS (minus what the PWA has no feature for). */
export const EMACS_BINDINGS: Binding[] = [
  // Structure
  ...inSection('Structure', [
    b([K('Tab')], opt('Period'), 'Fold / unfold the row (in a table: the next cell)'),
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
    b([Cc, Cx, C('s')], opt('KeyA', true), 'Archive the subtree; on an archived one, dearchive'),
    b([Cc, K('$', true)], opt('KeyA', true), null),
    b([Cc, K('4', true)], opt('KeyA', true), null),
    b([Cc, Cx, K('a')], row('archiveTag'), 'Toggle the ARCHIVE tag (archive in place)'),
  ]),

  // Tasks
  ...inSection('Tasks', [
    b([Cc, C('t')], opt('KeyT'), 'Cycle TODO'),
    b([K('ArrowRight', true)], row('todoForward'), 'TODO state forward', 'title'),
    b([K('ArrowLeft', true)], row('todoBack'), 'TODO state back', 'title'),
    b([K('ArrowUp', true)], row('priorityUp'), 'Priority up (none, B, A)', 'title'),
    b([K('ArrowDown', true)], row('priorityDown'), 'Priority down (none, B, C)', 'title'),
    b([Cc, K(','), K('a')], row('priorityA'), 'Priority A (C-c , then B, C, or SPC for none)', 'any', 'Priority A'),
    b([Cc, K(','), K('b')], row('priorityB'), null, 'any', 'Priority B'),
    b([Cc, K(','), K('c')], row('priorityC'), null, 'any', 'Priority C'),
    b([Cc, K(','), K(' ')], row('priorityNone'), null, 'any', 'No priority'),
    b([Cc, C('s')], opt('KeyS'), 'Schedule: the date picker'),
    b([Cc, C('d')], opt('KeyD'), 'Deadline: the date picker'),
    b([Cc, Cx, K('k')], opt('KeyK'), 'The task picker (state, priority, tags, dates)'),
    b([Cc, C('q')], opt('KeyQ'), 'Tags: the tag picker'),
    b([Cc, C('c')], opt('KeyX'), 'Tick the checkbox at the caret; in a table, realign it'),
    b([Cc, C('z')], opt('KeyJ'), 'Add a dated note'),
  ]),

  // Moving around
  ...inSection('Navigation', [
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
  ]),

  // Views
  ...inSection('Views', [
    b([Cc, K('a'), K('a')], { kind: 'navigate', to: '/' }, 'The agenda'),
    b([Cc, K('a'), K('t')], { kind: 'navigate', to: '/open' }, 'Open tasks (the global TODO list)'),
    b([Cc, K('a'), K('l')], { kind: 'navigate', to: '/log' }, 'The log'),
    b([Cc, K('a'), K('o')], { kind: 'navigate', to: '/outline' }, 'The outline'),
    b([Cc, C('e')], opt('KeyP', true), 'Preview as a document (export)'),
  ]),

  // Organon's own, under C-c C-x
  ...inSection('Views', [
    b([Cc, Cx, K('z')], opt('KeyJ', true), "Show / hide the row's notes"),
    b([Cc, Cx, C('z')], chord('KeyJ', { alt: true, ctrl: true }), "The row's notes in a panel"),
    b([Cc, Cx, K('w')], opt('KeyW'), 'Writing mode'),
    b([Cc, Cx, K('m')], opt('KeyM'), 'Calm / Full'),
    b([Cc, Cx, K('M', true)], opt('KeyM', true), 'Look: Clean / Org'),
    b([Cc, Cx, K('t')], opt('KeyH', true), 'Next theme'),
  ]),

  // Editing
  ...inSection('Editing', [
    b([C('/')], opt('KeyZ'), 'Undo (also C-_ and C-x u)'),
    b([C('-', true)], opt('KeyZ'), null),
    b([C('_', true)], opt('KeyZ'), null),
    b([Cx, K('u')], opt('KeyZ'), null, 'any', 'Undo'),
    b([C('/', true)], opt('KeyZ', true), 'Redo'),
    b([C('?', true)], opt('KeyZ', true), null),
    b([M('f')], text('wordForward'), 'Forward a word'),
    b([M('b')], text('wordBackward'), 'Back a word'),
    b([M('d')], text('killWord'), 'Kill the next word'),
    // Org's beginning-of-buffer and end-of-buffer: the view is the buffer (issue #8).
    at('Navigation', b([M('<', true)], row('documentStart'), 'Start of the view (the first row)')),
    at('Navigation', b([M(',', true)], row('documentStart'), null)),
    at('Navigation', b([M('>', true)], row('documentEnd'), 'End of the view (the last row)')),
    at('Navigation', b([M('.', true)], row('documentEnd'), null)),
    at('File', b([Cx, C('s')], chord('KeyS', { key: 's', meta: true }), 'Save the outline as an .org file (Cmd+S)')),
    at('File', b([Cx, C('w')], chord('KeyS', { key: 's', meta: true, shift: true }), 'Save As: a new .org file (Cmd+Shift+S)')),
    at('Help', b([C('h'), K('b')], opt('KeyH'), 'These keys (describe bindings)')),
  ]),
]

/** A named prefix for the which-key menu: `C-c` is "+org", the leader's `n` "+notes". */
export type Group = { sequence: EKey[]; name: string; section?: Section }

/** The Emacs prefixes, as which-key names them (the Mac's EMACS_GROUPS). */
export const EMACS_GROUPS: Group[] = [
  { sequence: [Cc], name: '+org' },
  { sequence: [Cc, Cx], name: '+organon', section: 'Views' },
  { sequence: [Cc, K(',')], name: '+priority', section: 'Tasks' },
  { sequence: [Cc, K('a')], name: '+agenda', section: 'Views' },
  { sequence: [Cx], name: '+ctl-x' },
  { sequence: [Cx, K('n')], name: '+narrow', section: 'Navigation' },
  { sequence: [C('h')], name: '+help', section: 'Help' },
]

// --- The Doom leader (the Mac's DOOM_LEADER; issue #27) -----------------------------------------

/** Doom's leader for non-evil users (doom-leader-alt-key): Option-Space. Settings can change it. */
export const DEFAULT_LEADER: EKey = { key: ' ', alt: true }

type LeaderKey = { keys: EKey[]; target: Target; label: string; section: Section }
const L = (keys: EKey[], target: Target, label: string, section: Section): LeaderKey => ({ keys, target, label, section })

/**
 * The keys after the leader: Doom's menu layout mapped to Organon's commands, as on the Mac, minus
 * what the PWA has no feature for (quick add to an Inbox, link markup, quit). `m` is the
 * localleader (org-mode's keys).
 */
const LEADER_KEYS: LeaderKey[] = [
  L([K(' ')], opt('Slash', true), 'Search', 'Navigation'),
  L([K('.')], opt('Slash', true), 'Find a heading', 'Navigation'),
  L([K('/')], opt('Slash', true), 'Search', 'Navigation'),

  L([K('n'), K('a')], { kind: 'navigate', to: '/' }, 'Agenda', 'Views'),
  L([K('n'), K('t')], { kind: 'navigate', to: '/open' }, 'Open tasks', 'Views'),
  L([K('n'), K('l')], { kind: 'navigate', to: '/log' }, 'Log', 'Views'),

  L([K('o'), K('a')], { kind: 'navigate', to: '/' }, 'Agenda', 'Views'),
  L([K('o'), K('t')], { kind: 'navigate', to: '/open' }, 'Open tasks', 'Views'),
  L([K('o'), K('l')], { kind: 'navigate', to: '/log' }, 'Log', 'Views'),
  L([K('o'), K('o')], { kind: 'navigate', to: '/outline' }, 'Outline', 'Views'),
  L([K('o'), K('p')], opt('KeyP', true), 'Preview as a document', 'Views'),

  L([K('m'), K('t')], opt('KeyT'), 'Cycle TODO', 'Tasks'),
  L([K('m'), K('p'), K('a')], row('priorityA'), 'Priority A', 'Tasks'),
  L([K('m'), K('p'), K('b')], row('priorityB'), 'Priority B', 'Tasks'),
  L([K('m'), K('p'), K('c')], row('priorityC'), 'Priority C', 'Tasks'),
  L([K('m'), K('p'), K(' ')], row('priorityNone'), 'No priority', 'Tasks'),
  L([K('m'), K('d'), K('s')], opt('KeyS'), 'Schedule', 'Tasks'),
  L([K('m'), K('d'), K('d')], opt('KeyD'), 'Deadline', 'Tasks'),
  L([K('m'), K('q')], opt('KeyQ'), 'Tags', 'Tasks'),
  L([K('m'), K('T', true)], opt('KeyT', true), 'Pick the state', 'Tasks'),
  L([K('m'), K('k')], opt('KeyK'), 'The task picker', 'Tasks'),
  L([K('m'), K('r')], opt('KeyK', true), 'Refile (teleport)', 'Structure'),
  L([K('m'), K('x')], opt('KeyX'), 'Tick the checkbox', 'Tasks'),
  L([K('m'), K('z')], opt('KeyJ'), 'Add a dated note', 'Tasks'),
  L([K('m'), K('l')], row('followLink'), 'Follow the link', 'Navigation'),
  L([K('m'), K("'")], chord('KeyO', { key: 'o', ctrl: true }), 'Edit the body / back to the title', 'Navigation'),
  L([K('m'), K('s'), K('n')], chord('Enter', { key: 'Enter', meta: true }), 'Narrow (zoom in)', 'Navigation'),
  L([K('m'), K('s'), K('w')], row('widen'), 'Widen (the whole outline)', 'Navigation'),
  L([K('m'), K('s'), K('h')], row('promote'), 'Promote (outdent)', 'Structure'),
  L([K('m'), K('s'), K('l')], row('demote'), 'Demote (indent)', 'Structure'),
  L([K('m'), K('s'), K('k')], opt('ArrowUp'), 'Move up', 'Structure'),
  L([K('m'), K('s'), K('j')], opt('ArrowDown'), 'Move down', 'Structure'),
  L([K('m'), K('s'), K('d')], opt('Backspace', true), 'Delete the subtree', 'Structure'),
  L([K('m'), K('s'), K('A', true)], opt('KeyA', true), 'Archive / dearchive the subtree', 'Structure'),
  L([K('m'), K('s'), K('a')], row('archiveTag'), 'Toggle the ARCHIVE tag', 'Structure'),
  L([K('m'), K('A', true)], opt('KeyA', true), 'Archive / dearchive the subtree', 'Structure'),

  L([K('f'), K('s')], chord('KeyS', { key: 's', meta: true }), 'Save', 'File'),
  L([K('f'), K('S', true)], chord('KeyS', { key: 's', meta: true, shift: true }), 'Save As', 'File'),

  L([K('t'), K('w')], opt('KeyW'), 'Writing mode', 'Views'),
  L([K('t'), K('m')], opt('KeyM'), 'Calm / Full', 'Views'),
  L([K('t'), K('o')], opt('KeyM', true), 'Look: Clean / Org', 'Views'),
  L([K('t'), K('t')], opt('KeyH', true), 'Next theme', 'Views'),
  L([K('t'), K('n')], opt('KeyJ', true), "The row's notes", 'Views'),

  L([K('b'), K('[')], { kind: 'history', delta: -1 }, 'Back', 'Navigation'),
  L([K('b'), K(']')], { kind: 'history', delta: 1 }, 'Forward', 'Navigation'),
  L([K('b'), K('p')], opt('BracketLeft', true), 'Previous view', 'Navigation'),
  L([K('b'), K('n')], opt('BracketRight', true), 'Next view', 'Navigation'),

  L([K('h'), K('b')], opt('KeyH'), 'These keys', 'Help'),
]

const LEADER_GROUPS: { keys: EKey[]; name: string; section?: Section }[] = [
  { keys: [K('n')], name: '+notes', section: 'Views' },
  { keys: [K('o')], name: '+open', section: 'Views' },
  { keys: [K('m')], name: '+org' },
  { keys: [K('m'), K('p')], name: '+priority', section: 'Tasks' },
  { keys: [K('m'), K('d')], name: '+date', section: 'Tasks' },
  { keys: [K('m'), K('s')], name: '+subtree', section: 'Structure' },
  { keys: [K('f')], name: '+file', section: 'File' },
  { keys: [K('t')], name: '+toggle', section: 'Views' },
  { keys: [K('b')], name: '+buffer', section: 'Navigation' },
  { keys: [K('h')], name: '+help', section: 'Help' },
]

/** The leader's bindings, from anywhere, under `leader`. */
export const doomLeader = (leader: EKey = DEFAULT_LEADER): Binding[] =>
  LEADER_KEYS.map((l) => ({ sequence: [leader, ...l.keys], target: l.target, scope: 'anywhere', label: l.label, section: l.section }))

/** The leader's groups, as which-key names them. */
export const doomGroups = (leader: EKey = DEFAULT_LEADER): Group[] =>
  LEADER_GROUPS.map((g) => ({ sequence: [leader, ...g.keys], name: g.name, section: g.section }))

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn', 'OS', 'Dead', 'Process', ''])

/**
 * Why a chord can't be the leader, or null if it can: it needs Ctrl or Option (a bare or Shift key
 * would type), no Cmd (the browser's and the system's), and no Emacs binding may start with it.
 */
export function leaderProblem(k: EKey & { meta?: boolean }): string | null {
  if (MODIFIER_KEYS.has(k.key)) return 'Hold Ctrl or Option and press a key'
  if (k.meta) return 'Cmd belongs to the browser: use Ctrl or Option'
  if (!k.ctrl && !k.alt) return 'The leader needs Ctrl or Option'
  const key = normalized(k)
  const name = emacsNotation([key])
  if (same(key, { key: 'g', ctrl: true })) return `${name} is keyboard-quit`
  const clash = EMACS_BINDINGS.find((b) => same(normalized(b.sequence[0]), key))
  if (clash) return clash.sequence.length > 1 ? `${name} is already an Emacs prefix` : `${name} is already an Emacs key`
  return null
}

/** One line of the which-key menu: the next key and what it does, or the group it opens. */
export type WhichKeyEntry = { key: string; label: string; isGroup: boolean; section?: Section }

/** What a press comes to. */
export type Resolution =
  /** A prefix: more keys to come. The echo line shows the notation so far ("C-c C-x-"). */
  | { kind: 'pending'; echo: string }
  | { kind: 'run'; target: Target }
  /** A sequence no binding has: beep and drop it. */
  | { kind: 'unbound'; echo: string }
  /** C-g: the prefix, if any, is dropped. */
  | { kind: 'cancelled' }
  /** With a which-key menu: Escape, or Backspace back past the first key, closes the menu quietly. */
  | { kind: 'closed' }
  /** No binding starts with this key and no prefix is pending: Organon's own handling. */
  | { kind: 'passThrough' }

const same = (a: EKey, b: EKey) => a.key === b.key && !!a.ctrl === !!b.ctrl && !!a.alt === !!b.alt && !!a.shift === !!b.shift

/** A single-character key lowercased, as the bindings are written. */
const normalized = (k: EKey): EKey => (k.key.length === 1 ? { ...k, key: k.key.toLowerCase() } : k)

/**
 * Where keys land: a row's title or body; `page`, the outline with no row focused; `view`, a page that
 * isn't the outline (the Agenda, Open, Log, Help, Settings, Preview), where no row or outline key applies.
 */
export type Field = 'title' | 'body' | 'page' | 'view'

/**
 * The Opt chords the app shell runs with no row focused: the key reference, density, theme, search,
 * Writing, Preview, fold all, the previous and next view.
 */
const SHELL_CHORDS = new Set([
  'KeyH',
  'KeyM',
  'Shift+KeyM',
  'Shift+KeyH',
  'Shift+Slash',
  'Shift+KeyP',
  'KeyW',
  'Shift+Period',
  'Shift+BracketLeft',
  'Shift+BracketRight',
])

/** Can this binding run with no row focused (issue #11)? Views, history, and the shell's own chords (Save too). */
export function onPage(target: Target): boolean {
  if (target.kind === 'navigate' || target.kind === 'history' || target.kind === 'nothing') return true
  if (target.kind !== 'chord') return false
  const c = target.chord
  // Save and Save As (Cmd+S, Cmd+Shift+S): the shell's, from any page.
  if (c.meta && !c.alt && !c.ctrl && c.code === 'KeyS') return true
  return !!c.alt && !c.ctrl && !c.meta && SHELL_CHORDS.has(`${c.shift ? 'Shift+' : ''}${c.code}`)
}

/** The shell's chords that act only on the outline: Preview, Writing mode, fold all. */
const OUTLINE_CHORDS = new Set(['Shift+KeyP', 'KeyW', 'Shift+Period'])

/**
 * Can this binding run on a page that isn't the outline (issue #47)? What runs with no row, minus the
 * outline's own chords.
 */
export function onView(target: Target): boolean {
  if (!onPage(target)) return false
  if (target.kind !== 'chord') return true
  const c = target.chord
  return !(c.alt && OUTLINE_CHORDS.has(`${c.shift ? 'Shift+' : ''}${c.code}`))
}

const covers = (b: Binding, field: Field) => {
  // A view offers only what runs there, the leader's keys included: which-key lists no key that would fail.
  if (field === 'view') return (b.scope === 'any' || b.scope === 'anywhere') && onView(b.target)
  if (b.scope === 'anywhere') return true
  return field === 'page' ? b.scope === 'any' && onPage(b.target) : b.scope === 'any' || b.scope === field
}

const startsWith = (seq: EKey[], prefix: EKey[]) => prefix.length <= seq.length && prefix.every((k, i) => same(normalized(seq[i]), k))

/** The prefix state machine: one for the app (only one field holds the keyboard). */
export class EmacsKeymap {
  pending: EKey[] = []
  /** The last sequence that ran, in Emacs's notation (for a message about it). */
  lastSequence = ''
  bindings: Binding[]
  /** The which-key menu's group names. With any, the keymap has a menu: Escape closes a pending prefix and Backspace steps back a key. */
  groups: Group[]
  constructor(bindings: Binding[] = EMACS_BINDINGS, groups: Group[] = []) {
    this.bindings = bindings
    this.groups = groups
  }

  /** Emacs mode, with which-key's menu when `whichKey`. */
  static emacs(whichKey: boolean) {
    return new EmacsKeymap(EMACS_BINDINGS, whichKey ? EMACS_GROUPS : [])
  }

  /** Doom mode: the Emacs keys plus the leader, every prefix named. */
  static doom(leader: EKey = DEFAULT_LEADER) {
    return new EmacsKeymap([...EMACS_BINDINGS, ...doomLeader(leader)], [...EMACS_GROUPS, ...doomGroups(leader)])
  }

  /** Takes another keymap's tables (a settings change), dropping a pending prefix. */
  use(other: EmacsKeymap) {
    this.bindings = other.bindings
    this.groups = other.groups
    this.pending = []
  }

  get hasMenu() {
    return this.groups.length > 0
  }

  get isPending() {
    return this.pending.length > 0
  }

  reset() {
    this.pending = []
  }

  press(keys: EKey, field: Field): Resolution {
    const key = normalized(keys)
    if (same(key, { key: 'g', ctrl: true })) {
      this.pending = []
      return { kind: 'cancelled' }
    }
    if (this.hasMenu && this.pending.length > 0 && !key.ctrl && !key.alt && !key.shift) {
      if (key.key === 'Escape') {
        this.pending = []
        return { kind: 'closed' }
      }
      if (key.key === 'Backspace') {
        this.pending = this.pending.slice(0, -1)
        return this.pending.length ? { kind: 'pending', echo: `${emacsNotation(this.pending)}-` } : { kind: 'closed' }
      }
    }
    const seq = [...this.pending, key]
    const live = this.bindings.filter((b) => covers(b, field) && b.sequence.length >= seq.length)
    const hit = live.find((b) => b.sequence.length === seq.length && b.sequence.every((k, i) => same(normalized(k), seq[i])))
    if (hit) {
      this.pending = []
      this.lastSequence = emacsNotation(seq)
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

  /** Whether `k` starts a binding that can run in `field` (the leader, from a page). */
  starts(k: EKey, field: Field): boolean {
    const key = normalized(k)
    return this.bindings.some((b) => covers(b, field) && same(normalized(b.sequence[0]), key))
  }

  /**
   * What can follow the pending prefix in `field`, for the which-key menu, in the table's order: each
   * next key once, a group when longer bindings start with it (named by `groups`, else "+prefix"),
   * else its binding's menu label. Empty with nothing pending.
   */
  continuations(field: Field): WhichKeyEntry[] {
    const n = this.pending.length
    if (n === 0) return []
    const live = this.bindings.filter((b) => covers(b, field) && b.sequence.length > n && startsWith(b.sequence, this.pending))
    const out: WhichKeyEntry[] = []
    const seen: EKey[] = []
    for (const binding of live) {
      const nextKey = normalized(binding.sequence[n])
      if (seen.some((k) => same(k, nextKey))) continue
      const next = [...this.pending, nextKey]
      const isGroup = live.some((b) => b.sequence.length > n + 1 && startsWith(b.sequence, next))
      const group = isGroup ? this.groups.find((g) => g.sequence.length === next.length && startsWith(g.sequence, next)) : undefined
      const label = isGroup ? (group?.name ?? '+prefix') : menuLabel(binding)
      if (label === null) continue
      seen.push(nextKey)
      const section = isGroup ? group?.section : binding.section
      out.push(section ? { key: emacsNotation([nextKey]), label, isGroup, section } : { key: emacsNotation([nextKey]), label, isGroup })
    }
    return out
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
 * Org's S-<right>: the next TODO state in the configured order (issue #39), none → each active state →
 * each closed state → none. A state no longer in the list goes to none.
 */
export const nextTodo = (t: Todo | null): Todo | null => stepState(t, 1)

/** Org's S-<left>: nextTodo backwards, none → the last closed state → … → the first active state → none. */
export const previousTodo = (t: Todo | null): Todo | null => stepState(t, -1)
