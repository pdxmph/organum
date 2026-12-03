import { describe, expect, it } from 'vitest'
import { menuSections } from './EchoLine'
import { DEFAULT_LEADER, EMACS_BINDINGS, EmacsKeymap, doomLeader, leaderProblem } from './emacs'

const C = (key: string) => ({ key, ctrl: true })
const K = (key: string) => ({ key })
const M = (key: string) => ({ key, alt: true })
const SPC = M(' ')

describe('which-key menu (issue #27)', () => {
  it('Emacs without the menu: Escape in a prefix is undefined, as before', () => {
    const k = EmacsKeymap.emacs(false)
    k.press(C('c'), 'title')
    expect(k.press(K('Escape'), 'title')).toEqual({ kind: 'unbound', echo: 'C-c ESC is undefined' })
  })

  it('with the menu: Escape closes, Backspace steps back a key, then closes', () => {
    const k = EmacsKeymap.emacs(true)
    k.press(C('c'), 'title')
    expect(k.press(K('Escape'), 'title')).toEqual({ kind: 'closed' })
    expect(k.isPending).toBe(false)
    k.press(C('c'), 'title')
    k.press(C('x'), 'title')
    expect(k.press(K('Backspace'), 'title')).toEqual({ kind: 'pending', echo: 'C-c-' })
    expect(k.press(K('Backspace'), 'title')).toEqual({ kind: 'closed' })
  })

  it('lists what follows C-c, groups named, aliases left out, each key once', () => {
    const k = EmacsKeymap.emacs(true)
    k.press(C('c'), 'title')
    const entries = k.continuations('title')
    expect(entries).toContainEqual({ key: 'C-t', label: 'Cycle TODO', isGroup: false, section: 'Tasks' })
    expect(entries).toContainEqual({ key: 'C-x', label: '+organon', isGroup: true, section: 'Views' })
    expect(entries).toContainEqual({ key: ',', label: '+priority', isGroup: true, section: 'Tasks' })
    expect(entries).toContainEqual({ key: 'a', label: '+agenda', isGroup: true, section: 'Views' })
    const keys = entries.map((e) => e.key)
    expect(new Set(keys).size).toBe(keys.length)
    // C-c & is listed; its alias C-c 7 (label null) is not.
    expect(keys).toContain('&')
    expect(keys).not.toContain('7')
  })

  it('uses the menu wording: C-c , names b, c and SPC though the key reference does not', () => {
    const k = EmacsKeymap.emacs(true)
    k.press(C('c'), 'title')
    k.press(K(','), 'title')
    expect(k.continuations('title')).toEqual([
      { key: 'a', label: 'Priority A', isGroup: false, section: 'Tasks' },
      { key: 'b', label: 'Priority B', isGroup: false, section: 'Tasks' },
      { key: 'c', label: 'Priority C', isGroup: false, section: 'Tasks' },
      { key: 'SPC', label: 'No priority', isGroup: false, section: 'Tasks' },
    ])
  })

  it('on a page, C-c offers only what runs with no row', () => {
    const k = EmacsKeymap.emacs(true)
    k.press(C('c'), 'page')
    const keys = k.continuations('page').map((e) => e.key)
    expect(keys).toContain('a')
    expect(keys).not.toContain('C-t')
  })

  it('on a view that is not the outline, C-c offers no outline-only key (issue #47)', () => {
    const k = EmacsKeymap.emacs(true)
    k.press(C('c'), 'view')
    const keys = k.continuations('view').map((e) => e.key)
    expect(keys).toContain('a')
    expect(keys).not.toContain('C-e')
    k.press(C('x'), 'view')
    const organon = k.continuations('view').map((e) => e.key)
    expect(organon).toEqual(expect.arrayContaining(['m', 't']))
    expect(organon).not.toContain('w')
    expect(organon).not.toContain('z')
  })

  it('on a view, the outline-only keys are unbound, not run', () => {
    const k = EmacsKeymap.emacs(true)
    expect(k.press({ key: 'Tab', shift: true }, 'view')).toEqual({ kind: 'passThrough' })
    k.press(C('c'), 'view')
    expect(k.press(C('e'), 'view')).toEqual({ kind: 'unbound', echo: 'C-c C-e is undefined' })
    // The outline with no caret still has them, and the leader's row keys (they say to put the caret in a row).
    k.press(C('c'), 'page')
    expect(k.press(C('e'), 'page').kind).toBe('run')
    const d = EmacsKeymap.doom()
    d.press(SPC, 'page')
    d.press(K('m'), 'page')
    expect(d.press(K('t'), 'page').kind).toBe('run')
  })

  it('nothing pending: no entries', () => {
    expect(EmacsKeymap.emacs(true).continuations('title')).toEqual([])
  })
})

describe('Doom leader (issue #27)', () => {
  it('M-SPC opens the leader in a row and on a page; m is +org, groups below it named', () => {
    for (const field of ['title', 'body', 'page'] as const) {
      const k = EmacsKeymap.doom()
      expect(k.press(SPC, field)).toEqual({ kind: 'pending', echo: 'M-SPC-' })
      const top = k.continuations(field)
      expect(top).toContainEqual({ key: 'm', label: '+org', isGroup: true })
      expect(top).toContainEqual({ key: 'SPC', label: 'Search', isGroup: false, section: 'Navigation' })
      k.press(K('m'), field)
      expect(k.continuations(field)).toContainEqual({ key: 's', label: '+subtree', isGroup: true, section: 'Structure' })
    }
  })

  it('on a view that is not the outline, the leader offers no row keys and no outline-only ones (issue #47)', () => {
    const k = EmacsKeymap.doom()
    k.press(SPC, 'view')
    const top = k.continuations('view').map((e) => e.key)
    expect(top).toEqual(expect.arrayContaining(['SPC', 'n', 'o', 'f', 't', 'b', 'h']))
    expect(top).not.toContain('m')
    k.press(K('o'), 'view')
    const open = k.continuations('view').map((e) => e.key)
    expect(open).toEqual(expect.arrayContaining(['a', 't', 'l', 'o']))
    expect(open).not.toContain('p')
    k.reset()
    k.press(SPC, 'view')
    k.press(K('t'), 'view')
    const toggle = k.continuations('view').map((e) => e.key)
    expect(toggle).toEqual(expect.arrayContaining(['m', 't']))
    expect(toggle).not.toContain('w')
    expect(toggle).not.toContain('n')
  })

  it('runs a leader sequence', () => {
    const k = EmacsKeymap.doom()
    k.press(SPC, 'page')
    k.press(K('o'), 'page')
    expect(k.press(K('t'), 'page')).toEqual({ kind: 'run', target: { kind: 'navigate', to: '/open' } })
    k.press(SPC, 'title')
    k.press(K('m'), 'title')
    k.press(K('s'), 'title')
    expect(k.press(K('h'), 'title')).toEqual({ kind: 'run', target: { kind: 'row', action: 'promote' } })
  })

  it('keeps every Emacs key', () => {
    const k = EmacsKeymap.doom()
    k.press(C('c'), 'title')
    expect(k.press(C('t'), 'title').kind).toBe('run')
  })

  it('a custom leader replaces M-SPC', () => {
    const k = EmacsKeymap.doom(C(' '))
    expect(k.press(SPC, 'page')).toEqual({ kind: 'passThrough' })
    expect(k.press(C(' '), 'page')).toEqual({ kind: 'pending', echo: 'C-SPC-' })
    expect(k.starts(C(' '), 'page')).toBe(true)
  })

  it('leader sequences are unique and the default leader starts no Emacs key', () => {
    const ids = doomLeader().map((b) => JSON.stringify(b.sequence))
    expect(new Set(ids).size).toBe(ids.length)
    expect(leaderProblem(DEFAULT_LEADER)).toBeNull()
    expect(EMACS_BINDINGS.some((b) => b.sequence[0].key === ' ' && b.sequence[0].alt)).toBe(false)
  })
})

describe('leaderProblem', () => {
  it('needs Ctrl or Option, refuses Cmd, C-g and Emacs keys', () => {
    expect(leaderProblem({ key: 'm', alt: true })).toBeNull()
    expect(leaderProblem({ key: ' ', ctrl: true })).toBeNull()
    expect(leaderProblem({ key: 'm' })).toMatch(/Ctrl or Option/)
    expect(leaderProblem({ key: 'm', shift: true })).toMatch(/Ctrl or Option/)
    expect(leaderProblem({ key: 'k', meta: true, ctrl: true })).toMatch(/Cmd/)
    expect(leaderProblem({ key: 'g', ctrl: true })).toMatch(/keyboard-quit/)
    expect(leaderProblem({ key: 'c', ctrl: true })).toBe('C-c is already an Emacs prefix')
    expect(leaderProblem({ key: 'f', alt: true })).toBe('M-f is already an Emacs key')
    expect(leaderProblem({ key: 'Alt', alt: true })).toMatch(/press a key/)
  })

  it('every entry the menu shows has a section, but the leader\'s +org (issue #44)', () => {
    const missing: string[] = []
    const check = (k: EmacsKeymap, field: 'title' | 'body', path: string) => {
      for (const e of k.continuations(field)) {
        if (!e.section && !(path === 'SPC' && e.label === '+org')) missing.push(`${path} ${e.key} ${e.label}`)
      }
    }
    for (const field of ['title', 'body'] as const) {
      const emacs = [[C('c')], [C('c'), C('x')], [C('c'), K(',')], [C('c'), K('a')], [C('x')], [C('x'), K('n')], [C('h')]]
      for (const prefix of emacs) {
        const k = EmacsKeymap.emacs(true)
        for (const p of prefix) k.press(p, field)
        check(k, field, prefix.map((p) => p.key).join(' '))
      }
      const doom = [[], [K('m')], [K('m'), K('s')], [K('m'), K('p')], [K('m'), K('d')], [K('n')], [K('o')], [K('f')], [K('t')], [K('b')], [K('h')]]
      for (const prefix of doom) {
        const k = EmacsKeymap.doom()
        k.press(SPC, field)
        for (const p of prefix) k.press(p, field)
        check(k, field, ['SPC', ...prefix.map((p) => p.key)].join(' '))
      }
    }
    expect(missing).toEqual([])
  })

  it('menuSections: in SECTIONS order, unsectioned last as More, long ones run on into columns', () => {
    const e = (key: string, section?: 'Tasks' | 'Navigation') => ({ key, label: key, isGroup: false, ...(section ? { section } : {}) })
    const out = menuSections([e('a', 'Tasks'), e('b'), e('c', 'Navigation'), e('d', 'Tasks'), e('e', 'Tasks')], 2)
    expect(out.map((s) => s.heading)).toEqual(['Navigation', 'Tasks', 'More'])
    expect(out[1].columns.map((c) => c.map((x) => x.key))).toEqual([['a', 'd'], ['e']])
    expect(menuSections([e('x'), e('y')]).map((s) => s.heading)).toEqual([null])
  })
})

