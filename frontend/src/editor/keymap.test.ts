import { describe, expect, it } from 'vitest'
import { newNode } from '@/model/types'
import { keyToCommand, ownsKey, OPT_CODES, type KeyContext } from './keymap'

type Keys = Parameters<typeof keyToCommand>[0]

const node = newNode({ id: 'n', parent_id: 'p', title: 'hello' })

/** A caret in the middle of "hello" at depth 1, with a previous sibling. */
function ctx(over: Partial<KeyContext> = {}): KeyContext {
  return {
    node,
    field: 'title',
    atStart: false,
    atEnd: false,
    offset: 2,
    isEmpty: false,
    hasPrevSibling: true,
    hasChildren: true,
    isOnlyRow: false,
    depth: 1,
    ...over,
  }
}

function key(k: string, mods: Partial<Omit<Keys, 'key'>> = {}): Keys {
  return { key: k, code: '', metaKey: false, altKey: false, shiftKey: false, ctrlKey: false, ...mods }
}

/** An Opt chord: matched on the physical key's code, as on a Mac Opt+T's key is a dagger. */
const opt = (code: string, extra: Partial<Omit<Keys, 'key'>> = {}): Keys => key('', { altKey: true, code, ...extra })

describe('keyToCommand', () => {
  describe('Enter in a title', () => {
    it('at the end of a leaf creates a sibling after the node', () => {
      expect(keyToCommand(key('Enter'), ctx({ atEnd: true, offset: 5, hasChildren: false }))).toEqual({
        type: 'createSibling',
        afterId: 'n',
      })
    })

    it('at the end of a row with open children creates their first; folded, a sibling after the subtree', () => {
      expect(keyToCommand(key('Enter'), ctx({ atEnd: true, offset: 5, hasChildren: true }))).toEqual({
        type: 'createChild',
        parentId: 'n',
        first: true,
      })
      const folded = ctx({ atEnd: true, offset: 5, hasChildren: true })
      folded.node = { ...folded.node, collapsed: true }
      expect(keyToCommand(key('Enter'), folded)).toEqual({ type: 'createSibling', afterId: 'n' })
    })

    it('mid-title splits at the caret', () => {
      expect(keyToCommand(key('Enter'), ctx({ offset: 2 }))).toEqual({ type: 'splitTitle', id: 'n', offset: 2 })
    })

    it('at the start of a non-empty title splits at 0', () => {
      expect(keyToCommand(key('Enter'), ctx({ atStart: true, offset: 0 }))).toEqual({
        type: 'splitTitle',
        id: 'n',
        offset: 0,
      })
    })

    it('in an empty title below the top level outdents', () => {
      const empty = ctx({ isEmpty: true, atStart: true, atEnd: true, offset: 0 })
      expect(keyToCommand(key('Enter'), empty)).toEqual({ type: 'outdent', id: 'n' })
    })

    it('in an empty title at the top level creates a sibling', () => {
      const empty = ctx({ isEmpty: true, atStart: true, atEnd: true, offset: 0, depth: 0, hasChildren: false })
      expect(keyToCommand(key('Enter'), empty)).toEqual({ type: 'createSibling', afterId: 'n' })
    })

    it('owns Ctrl+Enter so WebKit never splits a title with it', () => {
      expect(ownsKey(key('Enter', { ctrlKey: true }))).toBe(true)
      expect(keyToCommand(key('Enter', { ctrlKey: true }), ctx())).toBeNull()
    })

    it('Opt+Enter zooms into the row', () => {
      expect(keyToCommand(opt('Enter'), ctx())).toBe('zoomIn')
      expect(ownsKey(opt('Enter'))).toBe(true)
    })

    it('Alt+Shift+Enter creates a sibling carrying the row\'s todo', () => {
      const c = ctx({ offset: 2 })
      c.node = { ...c.node, todo: 'TODO' }
      expect(keyToCommand(opt('Enter', { shiftKey: true }), c)).toEqual({
        type: 'createSibling',
        afterId: 'n',
        todo: 'TODO',
      })
      expect(keyToCommand(opt('Enter', { shiftKey: true }), ctx({ field: 'body' }))).toBeNull()
      expect(ownsKey(opt('Enter', { shiftKey: true }))).toBe(true)
    })

    it('Shift+Enter moves to the body', () => {
      expect(keyToCommand(key('Enter', { shiftKey: true }), ctx())).toBe('focusBody')
    })
  })

  describe('Enter in a body', () => {
    it('is left to the browser (a newline)', () => {
      expect(keyToCommand(key('Enter'), ctx({ field: 'body', atEnd: true }))).toBeNull()
      expect(keyToCommand(key('Enter', { shiftKey: true }), ctx({ field: 'body' }))).toBeNull()
    })
  })

  describe('Tab', () => {
    it('indents', () => {
      expect(keyToCommand(key('Tab'), ctx())).toEqual({ type: 'indent', id: 'n' })
    })

    it('does nothing without a previous sibling to indent under', () => {
      expect(keyToCommand(key('Tab'), ctx({ hasPrevSibling: false }))).toBeNull()
    })

    it('Shift+Tab outdents', () => {
      expect(keyToCommand(key('Tab', { shiftKey: true }), ctx())).toEqual({ type: 'outdent', id: 'n' })
    })

    it('Shift+Tab does nothing at the top of the view', () => {
      expect(keyToCommand(key('Tab', { shiftKey: true }), ctx({ depth: 0 }))).toBeNull()
    })

    it('works from the body too', () => {
      expect(keyToCommand(key('Tab'), ctx({ field: 'body' }))).toEqual({ type: 'indent', id: 'n' })
    })
  })

  describe('Alt+arrows', () => {
    it('Alt+Up and Alt+Down move the node, keeping the caret', () => {
      expect(keyToCommand(key('ArrowUp', { altKey: true, code: 'ArrowUp' }), ctx())).toEqual({
        type: 'moveUp',
        id: 'n',
        caret: { field: 'title', offset: 2 },
      })
      expect(keyToCommand(key('ArrowDown', { altKey: true, code: 'ArrowDown' }), ctx({ field: 'body', offset: 4 }))).toEqual({
        type: 'moveDown',
        id: 'n',
        caret: { field: 'body', offset: 4 },
      })
    })

    it('Alt+Left/Right are the Mac word jump everywhere, never zoom', () => {
      const edge = { atStart: true, atEnd: true, offset: 0 }
      for (const code of ['ArrowLeft', 'ArrowRight']) {
        expect(keyToCommand(key(code, { altKey: true, code }), ctx({ atEnd: true, offset: 5 }))).toBeNull()
        expect(keyToCommand(key(code, { altKey: true, code }), ctx(edge))).toBeNull()
        expect(keyToCommand(key(code, { altKey: true, code }), ctx({ field: 'body', ...edge }))).toBeNull()
        expect(ownsKey(key(code, { altKey: true, code }))).toBe(false)
      }
    })
  })

  it('Escape zooms out from a title, and returns from a body to its title', () => {
    expect(keyToCommand(key('Escape'), ctx())).toBe('zoomOut')
    expect(keyToCommand(key('Escape'), ctx({ field: 'body' }))).toBe('leaveBody')
  })

  describe('Cmd binds nothing', () => {
    it('Cmd+arrows, Cmd+K, Cmd+Shift+N, Cmd+Shift+Backspace are the browser\'s', () => {
      for (const k of [
        key('ArrowUp', { metaKey: true }),
        key('ArrowDown', { metaKey: true }),
        key('ArrowUp', { metaKey: true, shiftKey: true }),
        key('k', { metaKey: true }),
        key('k', { metaKey: true, shiftKey: true }),
        key('n', { metaKey: true, shiftKey: true }),
        key('Backspace', { metaKey: true, shiftKey: true }),
      ]) {
        expect(keyToCommand(k, ctx())).toBeNull()
        expect(ownsKey(k)).toBe(false)
      }
    })
  })

  describe('Opt chords', () => {
    it('Opt+T cycles the todo state', () => {
      expect(keyToCommand(opt('KeyT'), ctx())).toEqual({ type: 'cycleTodo', id: 'n' })
    })

    it('Opt+. folds an open row and owns the key even where it does nothing', () => {
      expect(keyToCommand(opt('Period'), ctx())).toEqual({ type: 'setCollapsed', id: 'n', collapsed: true })
      const folded = ctx({ node: { ...node, collapsed: true } })
      expect(keyToCommand(opt('Period'), folded)).toEqual({ type: 'setCollapsed', id: 'n', collapsed: false })
      expect(keyToCommand(opt('Period'), ctx({ hasChildren: false }))).toBeNull()
      expect(ownsKey(opt('Period'))).toBe(true)
    })

    it('Opt+Shift+. toggles fold-all', () => {
      expect(keyToCommand(opt('Period', { shiftKey: true }), ctx())).toBe('foldAllToggle')
      expect(keyToCommand(opt('Period', { shiftKey: true }), ctx({ hasChildren: false, field: 'body' }))).toBe('foldAllToggle')
    })

    it('Opt+1/2/3 set priority A/B/C, and the same key again clears it', () => {
      for (const [code, letter] of [['Digit1', 'A'], ['Digit2', 'B'], ['Digit3', 'C']] as const) {
        expect(keyToCommand(opt(code), ctx())).toEqual({ type: 'setTaskField', id: 'n', field: 'priority', value: letter })
        expect(keyToCommand(opt(code), ctx({ node: { ...node, priority: letter } }))).toEqual({
          type: 'setTaskField',
          id: 'n',
          field: 'priority',
          value: null,
        })
      }
    })

    it('Opt+K opens the picker, Opt+Shift+K teleports, Opt+J adds a note', () => {
      expect(keyToCommand(opt('KeyK'), ctx())).toBe('openPicker')
      expect(keyToCommand(opt('KeyK', { shiftKey: true }), ctx({ field: 'body' }))).toBe('teleport')
      expect(keyToCommand(opt('KeyJ'), ctx())).toBe('addNote')
    })

    it('Opt+Shift+A archives (owned); bare Opt+A is left to the shell', () => {
      expect(keyToCommand(opt('KeyA', { shiftKey: true }), ctx())).toBe('archive')
      expect(ownsKey(opt('KeyA', { shiftKey: true }))).toBe(true)
      expect(keyToCommand(opt('KeyA'), ctx())).toBeNull()
      expect(ownsKey(opt('KeyA'))).toBe(false)
    })

    it('Opt+Shift+Backspace deletes the subtree, never the whole view, and is owned either way', () => {
      expect(keyToCommand(opt('Backspace', { shiftKey: true }), ctx())).toEqual({ type: 'deleteNode', id: 'n' })
      expect(keyToCommand(opt('Backspace', { shiftKey: true }), ctx({ isOnlyRow: true }))).toBeNull()
      expect(ownsKey(opt('Backspace', { shiftKey: true }))).toBe(true)
    })

    it('Opt+Z undoes, Opt+Shift+Z redoes', () => {
      expect(keyToCommand(opt('KeyZ'), ctx())).toBe('undo')
      expect(keyToCommand(opt('KeyZ', { shiftKey: true }), ctx())).toBe('redo')
    })

    it('word motion and dead keys stay with the browser', () => {
      // Opt+D is the deadline picker's since issue #72 (Mike's choice); Opt+F and Opt+B stay.
      for (const code of ['KeyF', 'KeyB', 'KeyE', 'KeyN', 'KeyU', 'KeyI', 'Backquote']) {
        expect(keyToCommand(opt(code), ctx())).toBeNull()
        expect(ownsKey(opt(code))).toBe(false)
      }
      expect(keyToCommand(opt('Backspace'), ctx())).toBeNull()
      expect(ownsKey(opt('Backspace'))).toBe(false)
    })

    it('OPT_CODES lists the codes the row binds', () => {
      expect([...OPT_CODES].sort()).toEqual(
        ['Backspace', 'Digit1', 'Digit2', 'Digit3', 'Enter', 'KeyD', 'KeyJ', 'KeyK', 'KeyQ', 'KeyS', 'KeyT', 'KeyZ', 'Period'].sort(),
      )
    })

    it('opens the focused pickers (issue #72)', () => {
      expect(keyToCommand(opt('KeyS'), ctx())).toBe('pickScheduled')
      expect(keyToCommand(opt('KeyD'), ctx())).toBe('pickDeadline')
      expect(keyToCommand(opt('KeyQ'), ctx())).toBe('pickTags')
      expect(keyToCommand(opt('KeyT', { shiftKey: true }), ctx())).toBe('pickState')
      expect(keyToCommand(opt('KeyT'), ctx())).toEqual({ type: 'cycleTodo', id: ctx().node.id })
      for (const code of ['KeyS', 'KeyD', 'KeyQ']) expect(ownsKey(opt(code))).toBe(true)
    })
  })

  describe('Ctrl', () => {
    it('Ctrl+O opens the body from a title and returns from a body, owned either way', () => {
      expect(keyToCommand(key('o', { ctrlKey: true }), ctx())).toBe('focusBody')
      expect(keyToCommand(key('o', { ctrlKey: true }), ctx({ field: 'body' }))).toBe('leaveBody')
      expect(ownsKey(key('o', { ctrlKey: true }))).toBe(true)
    })

    it('Opt+Shift+J toggles the notes', () => {
      expect(keyToCommand(opt('KeyJ', { shiftKey: true }), ctx())).toBe('toggleNotes')
    })

    it('Ctrl+Opt+J pops the notes out, from a title and a body', () => {
      const k = key('j', { code: 'KeyJ', ctrlKey: true, altKey: true })
      expect(keyToCommand(k, ctx())).toBe('popNotes')
      expect(keyToCommand(k, ctx({ field: 'body' }))).toBe('popNotes')
    })

    it('Ctrl+Opt+Shift+J and Ctrl+J are not ours', () => {
      expect(keyToCommand(key('j', { code: 'KeyJ', ctrlKey: true, altKey: true, shiftKey: true }), ctx())).toBeNull()
      expect(keyToCommand(key('j', { code: 'KeyJ', ctrlKey: true }), ctx())).toBeNull()
    })

    it('ownsKey claims Ctrl+Opt+J', () => {
      expect(ownsKey(key('j', { code: 'KeyJ', ctrlKey: true, altKey: true }))).toBe(true)
      expect(ownsKey(key('j', { code: 'KeyJ', ctrlKey: true }))).toBe(false)
    })

    it('Ctrl+T is retired; Ctrl+Z is the browser\'s', () => {
      expect(keyToCommand(key('t', { ctrlKey: true }), ctx())).toBeNull()
      expect(ownsKey(key('t', { ctrlKey: true }))).toBe(false)
      expect(keyToCommand(key('z', { ctrlKey: true }), ctx())).toBeNull()
    })
  })

  describe('ownsKey', () => {
    it('claims Tab even when it does nothing, so focus stays put; plain keys are not claimed', () => {
      expect(ownsKey(key('Tab'))).toBe(true)
      expect(ownsKey(key('Tab', { shiftKey: true }))).toBe(true)
      expect(ownsKey(key('Tab', { metaKey: true }))).toBe(false)
      expect(ownsKey(key('ArrowUp'))).toBe(false)
      expect(ownsKey(key('Backspace'))).toBe(false)
    })
  })

  describe('Backspace', () => {
    const emptyLeaf = (over: Partial<KeyContext> = {}) =>
      ctx({ node: { ...node, title: '' }, isEmpty: true, atStart: true, atEnd: true, offset: 0, hasChildren: false, ...over })

    it('at the start of an empty title deletes the node', () => {
      expect(keyToCommand(key('Backspace'), emptyLeaf())).toEqual({ type: 'deleteNode', id: 'n' })
    })

    it('never deletes the last row of the view, a row with children, or a row with a body', () => {
      expect(keyToCommand(key('Backspace'), emptyLeaf({ isOnlyRow: true }))).toBeNull()
      expect(keyToCommand(key('Backspace'), emptyLeaf({ hasChildren: true }))).toBeNull()
      expect(keyToCommand(key('Backspace'), emptyLeaf({ node: { ...node, title: '', body: 'b' } }))).toBeNull()
    })

    it('never deletes a row with live notes; one whose notes are all deleted still goes', () => {
      const note = (deleted: boolean) => ({ id: '01A', at: '[2026-11-23 Mon 14:02]', text: 'n', deleted, ts: 1, op_id: 'op1' })
      expect(keyToCommand(key('Backspace'), emptyLeaf({ node: { ...node, title: '', log: [note(false)] } }))).toBeNull()
      expect(keyToCommand(key('Backspace'), emptyLeaf({ node: { ...node, title: '', log: [note(true)] } }))).toEqual({
        type: 'deleteNode',
        id: 'n',
      })
    })

    it('at the start of a non-empty title joins with the previous row', () => {
      expect(keyToCommand(key('Backspace'), ctx({ atStart: true, offset: 0 }))).toEqual({
        type: 'joinWithPrevious',
        id: 'n',
      })
    })

    it('anywhere else is left to the browser', () => {
      expect(keyToCommand(key('Backspace'), ctx())).toBeNull()
    })

    it('at the start of an empty body leaves the body (so it goes)', () => {
      expect(keyToCommand(key('Backspace'), ctx({ field: 'body', isEmpty: true, atStart: true, atEnd: true, offset: 0 }))).toBe(
        'leaveBody',
      )
    })

    it('at the start of a non-empty body never joins it into the title', () => {
      expect(keyToCommand(key('Backspace'), ctx({ field: 'body', atStart: true, offset: 0 }))).toBeNull()
    })
  })

  describe('undo and redo', () => {
    it('Cmd+Z undoes, Cmd+Shift+Z redoes (OS convention; Shift may report Z)', () => {
      expect(keyToCommand(key('z', { metaKey: true }), ctx())).toBe('undo')
      expect(keyToCommand(key('z', { metaKey: true, shiftKey: true }), ctx())).toBe('redo')
      expect(keyToCommand(key('Z', { metaKey: true, shiftKey: true }), ctx())).toBe('redo')
    })
  })

  describe('everything else is left to the browser', () => {
    it.each([
      ['plain letter', key('a')],
      ['plain arrows', key('ArrowUp')],
      ['Cmd+A', key('a', { metaKey: true })],
      ['Ctrl+Enter', key('Enter', { ctrlKey: true })],
      ['Ctrl+Z', key('z', { ctrlKey: true })],
      ['Ctrl+T', key('t', { ctrlKey: true })],
      ['Ctrl+Cmd+T', key('t', { ctrlKey: true, metaKey: true })],
      ['Opt+F', opt('KeyF')],
      ['Cmd+Alt+Up', key('ArrowUp', { metaKey: true, altKey: true })],
    ])('%s', (_name, k) => {
      expect(keyToCommand(k, ctx())).toBeNull()
    })
  })
})

describe('Writing mode keys', () => {
  const w = (over: Partial<KeyContext> = {}) => ctx({ writing: true, ...over })

  it('Enter at the end of a title, or on an empty one, goes into its body; mid-title still splits', () => {
    expect(keyToCommand(key('Enter'), w({ atEnd: true, offset: 5 }))).toBe('focusBody')
    expect(keyToCommand(key('Enter'), w({ isEmpty: true, atEnd: true, atStart: true, offset: 0 }))).toBe('focusBody')
    expect(keyToCommand(key('Enter'), w())).toEqual({ type: 'splitTitle', id: 'n', offset: 2 })
  })

  it('off-mode, Enter at the end still makes a row and an empty title still outdents', () => {
    expect(keyToCommand(key('Enter'), ctx({ atEnd: true, hasChildren: false }))).toEqual({ type: 'createSibling', afterId: 'n' })
    expect(keyToCommand(key('Enter'), ctx({ isEmpty: true, atEnd: true }))).toEqual({ type: 'outdent', id: 'n' })
  })

  it('in a body, Opt+Enter is a new heading after the subtree and Opt+Shift+Enter a first subheading', () => {
    expect(keyToCommand(opt('Enter'), w({ field: 'body' }))).toEqual({ type: 'createSibling', afterId: 'n' })
    expect(keyToCommand(opt('Enter', { shiftKey: true }), w({ field: 'body' }))).toBe('newSubheading')
  })

  it('in the zoomed heading\'s own body, Opt+Enter does nothing and Opt+Shift+Enter makes its first child', () => {
    expect(keyToCommand(opt('Enter'), w({ field: 'body', zoomHeader: true }))).toBeNull()
    expect(keyToCommand(opt('Enter', { shiftKey: true }), w({ field: 'body', zoomHeader: true }))).toBe('newSubheading')
  })

  it('in a title Opt+Enter still zooms in; off-mode it zooms from a body too', () => {
    expect(keyToCommand(opt('Enter'), w())).toBe('zoomIn')
    expect(keyToCommand(opt('Enter'), ctx({ field: 'body' }))).toBe('zoomIn')
    expect(keyToCommand(opt('Enter', { shiftKey: true }), ctx({ field: 'body' }))).toBeNull()
  })

  it('Cmd+Enter zooms in from a title or a body, in both modes', () => {
    for (const c of [ctx(), ctx({ field: 'body' }), w(), w({ field: 'body' })])
      expect(keyToCommand(key('Enter', { metaKey: true }), c)).toBe('zoomIn')
  })

  it('Cmd+B, Cmd+I, Cmd+E are the markup keys in any mode, and the row keeps them', () => {
    expect(keyToCommand(key('b', { metaKey: true }), ctx())).toBe('markupBold')
    expect(keyToCommand(key('i', { metaKey: true }), ctx({ field: 'body' }))).toBe('markupItalic')
    expect(keyToCommand(key('e', { metaKey: true }), w())).toBe('markupCode')
    expect(keyToCommand(key('b', { metaKey: true, shiftKey: true }), ctx())).toBeNull()
  })

  it('Escape in the zoomed heading\'s body zooms out (issue #70)', () => {
    expect(keyToCommand(key('Escape'), w({ field: 'body', zoomHeader: true }))).toBe('zoomOut')
  })
})
