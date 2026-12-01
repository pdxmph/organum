import { describe, expect, it } from 'vitest'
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
    expect(entries).toContainEqual({ key: 'C-t', label: 'Cycle TODO', isGroup: false })
    expect(entries).toContainEqual({ key: 'C-x', label: '+organon', isGroup: true })
    expect(entries).toContainEqual({ key: ',', label: '+priority', isGroup: true })
    expect(entries).toContainEqual({ key: 'a', label: '+agenda', isGroup: true })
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
      { key: 'a', label: 'Priority A', isGroup: false },
      { key: 'b', label: 'Priority B', isGroup: false },
      { key: 'c', label: 'Priority C', isGroup: false },
      { key: 'SPC', label: 'No priority', isGroup: false },
    ])
  })

  it('on a page, C-c offers only what runs with no row', () => {
    const k = EmacsKeymap.emacs(true)
    k.press(C('c'), 'page')
    const keys = k.continuations('page').map((e) => e.key)
    expect(keys).toContain('a')
    expect(keys).not.toContain('C-t')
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
      expect(top).toContainEqual({ key: 'SPC', label: 'Search', isGroup: false })
      k.press(K('m'), field)
      expect(k.continuations(field)).toContainEqual({ key: 's', label: '+subtree', isGroup: true })
    }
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
})
