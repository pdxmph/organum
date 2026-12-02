import { describe, expect, it } from 'vitest'
import { EMACS_BINDINGS, EmacsKeymap, emacsNotation, eventKey, nextTodo, previousTodo, priorityDown, priorityUp } from './emacs'

const C = (key: string, shift = false) => ({ key, ctrl: true, shift })
const K = (key: string, shift = false) => ({ key, shift })

describe('EmacsKeymap', () => {
  it('runs a prefix chord, showing the prefix on the way', () => {
    const k = new EmacsKeymap()
    expect(k.press(C('c'), 'title')).toEqual({ kind: 'pending', echo: 'C-c-' })
    expect(k.press(C('t'), 'title')).toEqual({ kind: 'run', target: { kind: 'chord', chord: { code: 'KeyT', alt: true, shift: false } } })
    expect(k.isPending).toBe(false)
  })

  it('a three-key prefix goes through C-c C-x', () => {
    const k = new EmacsKeymap()
    k.press(C('c'), 'body')
    expect(k.press(C('x'), 'body')).toEqual({ kind: 'pending', echo: 'C-c C-x-' })
    expect(k.press(K('m'), 'body').kind).toBe('run')
  })

  it('an unbound sequence after a prefix is undefined; with no prefix it passes through', () => {
    const k = new EmacsKeymap()
    k.press(C('c'), 'title')
    expect(k.press(C('y'), 'title')).toEqual({ kind: 'unbound', echo: 'C-c C-y is undefined' })
    expect(k.press(C('a'), 'title')).toEqual({ kind: 'passThrough' })
    expect(k.press(K('x'), 'title')).toEqual({ kind: 'passThrough' })
  })

  it('C-g cancels a pending prefix', () => {
    const k = new EmacsKeymap()
    k.press(C('c'), 'title')
    expect(k.press(C('g'), 'title')).toEqual({ kind: 'cancelled' })
    expect(k.isPending).toBe(false)
  })

  it('scopes: M-RET makes a row in a title and a row after the subtree in a body; S-arrows are title-only', () => {
    const k = new EmacsKeymap()
    expect(k.press({ key: 'Enter', alt: true }, 'title')).toEqual({ kind: 'run', target: { kind: 'chord', chord: { code: 'Enter', key: 'Enter' } } })
    expect(k.press({ key: 'Enter', alt: true }, 'body')).toEqual({ kind: 'run', target: { kind: 'row', action: 'newRowAfter' } })
    expect(k.press(K('ArrowLeft', true), 'body')).toEqual({ kind: 'passThrough' })
    expect(k.press(K('ArrowLeft', true), 'title')).toEqual({ kind: 'run', target: { kind: 'row', action: 'todoBack' } })
  })

  it('a letter is matched lowercased', () => {
    const k = new EmacsKeymap()
    k.press(C('c'), 'title')
    k.press(K(','), 'title')
    expect(k.press(K('A'), 'title')).toEqual({ kind: 'run', target: { kind: 'row', action: 'priorityA' } })
  })

  it('every listed sequence is unique per scope', () => {
    const seen = new Set<string>()
    for (const b of EMACS_BINDINGS) {
      for (const scope of b.scope === 'any' ? ['title', 'body'] : [b.scope]) {
        const id = `${scope} ${JSON.stringify(b.sequence.map((k) => [k.key, !!k.ctrl, !!k.alt, !!k.shift]))}`
        expect(seen.has(id), id).toBe(false)
        seen.add(id)
      }
    }
  })
})

describe('notation and keys', () => {
  it('names keys as Emacs does', () => {
    expect(emacsNotation([C('c'), C('t')])).toBe('C-c C-t')
    expect(emacsNotation([{ key: 'ArrowRight', alt: true, shift: true }])).toBe('M-S-<right>')
    expect(emacsNotation([K('Tab', true)])).toBe('S-TAB')
    expect(emacsNotation([{ key: '<', alt: true, shift: true }])).toBe('M-<')
    expect(emacsNotation([C('c'), K(','), K(' ')])).toBe('C-c , SPC')
  })

  it('reads Option and Ctrl keys by their physical key', () => {
    expect(eventKey({ key: 'ƒ', code: 'KeyF', altKey: true, ctrlKey: false, shiftKey: false })).toEqual({ key: 'f', alt: true, ctrl: false, shift: false })
    expect(eventKey({ key: '¯', code: 'Comma', altKey: true, ctrlKey: false, shiftKey: true })).toEqual({ key: '<', alt: true, ctrl: false, shift: true })
    expect(eventKey({ key: '/', code: 'Slash', altKey: false, ctrlKey: true, shiftKey: false })).toEqual({ key: '/', alt: false, ctrl: true, shift: false })
    expect(eventKey({ key: 'Enter', code: 'Enter', altKey: false, ctrlKey: false, shiftKey: false }).key).toBe('Enter')
  })
})

describe('org row rules', () => {
  it('priority up: none → B → A → none; down: none → B → C → none', () => {
    expect([null, 'B', 'A'].map((p) => priorityUp(p as never))).toEqual(['B', 'A', null])
    expect(priorityUp('C')).toBe('B')
    expect([null, 'B', 'C'].map((p) => priorityDown(p as never))).toEqual(['B', 'C', null])
    expect(priorityDown('A')).toBe('B')
  })
  it('TODO back: none → DONE → TODO → none, others to TODO', () => {
    // Org's order through every state (issue #39): none, TODO, NEXT, WAITING, DONE, CANCELLED.
    expect(nextTodo(null)).toBe('TODO')
    expect(nextTodo('TODO')).toBe('NEXT')
    expect(nextTodo('WAITING')).toBe('DONE')
    expect(nextTodo('CANCELLED')).toBeNull()
    expect(previousTodo(null)).toBe('CANCELLED')
    expect(previousTodo('DONE')).toBe('WAITING')
    expect(previousTodo('TODO')).toBeNull()
    expect(previousTodo('GONE')).toBeNull()
  })
})

describe('M-< and M-> (issue #8)', () => {
  it('go to the start and end of the view, not the field', () => {
    const k = new EmacsKeymap()
    expect(k.press({ key: '<', alt: true, shift: true }, 'title')).toEqual({ kind: 'run', target: { kind: 'row', action: 'documentStart' } })
    expect(k.press({ key: '>', alt: true, shift: true }, 'body')).toEqual({ kind: 'run', target: { kind: 'row', action: 'documentEnd' } })
    expect(k.press({ key: ',', alt: true, shift: true }, 'title')).toEqual({ kind: 'run', target: { kind: 'row', action: 'documentStart' } })
    expect(k.press({ key: '.', alt: true, shift: true }, 'title')).toEqual({ kind: 'run', target: { kind: 'row', action: 'documentEnd' } })
  })
})

describe('Save and Save As (issue #31)', () => {
  const save = { kind: 'chord', chord: { code: 'KeyS', key: 's', meta: true } }
  const saveAs = { kind: 'chord', chord: { code: 'KeyS', key: 's', meta: true, shift: true } }

  it('C-x C-s presses Cmd+S and C-x C-w Cmd+Shift+S, in a row and on a page', () => {
    for (const field of ['title', 'body', 'page'] as const) {
      const k = new EmacsKeymap()
      k.press(C('x'), field)
      expect(k.press(C('s'), field)).toEqual({ kind: 'run', target: save })
      k.press(C('x'), field)
      expect(k.press(C('w'), field)).toEqual({ kind: 'run', target: saveAs })
    }
  })

  it("Doom's SPC f s saves and SPC f S saves as", () => {
    const k = EmacsKeymap.doom()
    const leader = { key: ' ', alt: true }
    expect(k.press(leader, 'page').kind).toBe('pending')
    expect(k.press(K('f'), 'page').kind).toBe('pending')
    expect(k.press(K('s'), 'page')).toEqual({ kind: 'run', target: save })
    k.press(leader, 'title')
    k.press(K('f'), 'title')
    expect(k.press(K('S', true), 'title')).toEqual({ kind: 'run', target: saveAs })
  })
})
