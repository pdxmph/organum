import 'fake-indexeddb/auto'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { setKeyBindings } from './emacsMode'

// jsdom does no layout: give the scroll container a viewport and rows a height so the virtualizer renders.
const patched = ['clientHeight', 'offsetHeight'] as const
const originals = patched.map((key) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, key))
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('outline-scroll') ? 800 : 0
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 28 })
})
afterAll(() => {
  patched.forEach((key, i) => {
    const original = originals[i]
    if (original) Object.defineProperty(HTMLElement.prototype, key, original)
    else Reflect.deleteProperty(HTMLElement.prototype, key)
  })
})

/** Rows A then B (B has a previous sibling, so Tab on it would indent). */
async function seeded(body: string) {
  const store = await Store.boot(null)
  store.dispatch({ type: 'createChild', parentId: null, title: 'A' })
  store.dispatch({ type: 'createChild', parentId: null, title: 'B' })
  const B = store.focus!.id
  store.dispatch({ type: 'setBody', id: B, body })
  store.setFocus(null)
  const { container } = render(
    <StrictMode>
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={['/outline']}>
          <App />
        </MemoryRouter>
      </StoreContext.Provider>
    </StrictMode>,
  )
  const row = () => container.querySelector<HTMLElement>(`[data-node-id="${B}"]`)!
  const focusBody = (offset: number) => {
    act(() => store.setFocus({ id: B, field: 'body', offset }))
    const el = row().querySelector<HTMLElement>('[data-field="body"]')!
    setCaret(el, offset)
    return el
  }
  return { store, B, row, focusBody, body: () => store.tree.nodes.get(B)!.body }
}

function setCaret(el: HTMLElement, offset: number) {
  const range = document.createRange()
  range.setStart(el.firstChild ?? el, offset)
  range.collapse(true)
  const sel = document.getSelection()!
  sel.removeAllRanges()
  sel.addRange(range)
  document.dispatchEvent(new Event('selectionchange'))
}

const caret = () => document.getSelection()!.focusOffset

describe('org tables: keys in a body', () => {
  it('Tab aligns a fresh row and goes to the next cell, then adds a row past the end', async () => {
    const t = await seeded('|name|qty')
    const el = t.focusBody(5)
    fireEvent.keyDown(el, { key: 'Tab' })
    expect(t.body()).toBe('| name | qty |')
    expect(caret()).toBe(9)
    fireEvent.keyDown(el, { key: 'Tab' })
    expect(t.body()).toBe('| name | qty |\n|      |     |')
    expect(caret()).toBe(17)
    // Still B's body, not indented under A.
    expect(t.row().dataset.depth).toBe('0')
  })

  it('Shift+Tab goes back a cell; Enter goes down a row; Opt+X realigns in place', async () => {
    const t = await seeded('| a | b |\n| c | d |')
    const el = t.focusBody(16)
    fireEvent.keyDown(el, { key: 'Tab', shiftKey: true })
    expect(caret()).toBe(12)
    fireEvent.keyDown(el, { key: 'Enter' })
    expect(t.body()).toBe('| a | b |\n| c | d |\n|   |   |')
    expect(caret()).toBe(22)
    setCaret(el, 2)
    el.textContent = '| aaa | b |\n| c | d |\n|   |   |'
    fireEvent.input(el)
    setCaret(el, 5)
    fireEvent.keyDown(el, { altKey: true, code: 'KeyX', key: '≈' })
    expect(t.body()).toBe('| aaa | b |\n| c   | d |\n|     |   |')
    expect(caret()).toBe(5)
  })

  it('Tab outside a table still indents the row', async () => {
    const t = await seeded('plain')
    const el = t.focusBody(2)
    fireEvent.keyDown(el, { key: 'Tab' })
    expect(t.body()).toBe('plain')
    expect(t.row().dataset.depth).toBe('1')
  })

  it('the body goes monospaced while the caret is on a table line', async () => {
    const t = await seeded('intro\n| a |')
    const el = t.focusBody(2)
    expect(el).not.toHaveClass('row-body--table')
    setCaret(el, 8)
    expect(el).toHaveClass('row-body--table')
    setCaret(el, 1)
    expect(el).not.toHaveClass('row-body--table')
  })
})

describe('org tables: the rendered body', () => {
  it('draws a table with a header above the first hline, markup in cells, text around it', async () => {
    const t = await seeded('Groceries\n| item | qty |\n|------+-----|\n| *milk* | 2 |\nafter')
    const view = t.row().querySelector<HTMLElement>('[data-body-view]')!
    const table = view.querySelector('table.md-table')!
    expect([...table.querySelectorAll('thead th')].map((c) => c.textContent)).toEqual(['item', 'qty'])
    const cells = [...table.querySelectorAll('tbody td')]
    expect(cells.map((c) => c.textContent)).toEqual(['*milk*', '2'])
    expect(cells[0].querySelector('.md-bold')).not.toBeNull()
    expect(view.textContent).toContain('Groceries')
    expect(view.textContent).toContain('after')
    // A body holding a table is never folded to its first line in Calm.
    expect(view).toHaveClass('row-body--list')
  })

  it('without an hline every row is a body row', async () => {
    const t = await seeded('| a | b |\n| c | d |')
    const table = t.row().querySelector('table.md-table')!
    expect(table.querySelector('thead')).toBeNull()
    expect(table.querySelectorAll('tbody tr')).toHaveLength(2)
  })
})

describe('org tables: Emacs keys', () => {
  it('TAB and S-TAB move between cells on a table line; C-c C-c realigns', async () => {
    setKeyBindings('emacs')
    try {
      const t = await seeded('|a|bb')
      const el = t.focusBody(2)
      act(() => void fireEvent.keyDown(el, { key: 'Tab', code: 'Tab' }))
      expect(t.body()).toBe('| a | bb |')
      expect(caret()).toBe(6)
      act(() => void fireEvent.keyDown(el, { key: 'Tab', code: 'Tab', shiftKey: true }))
      expect(caret()).toBe(2)
      el.textContent = '| abc | bb |'
      fireEvent.input(el)
      setCaret(el, 5)
      act(() => void fireEvent.keyDown(el, { key: 'c', code: 'KeyC', ctrlKey: true }))
      act(() => void fireEvent.keyDown(el, { key: 'c', code: 'KeyC', ctrlKey: true }))
      expect(t.body()).toBe('| abc | bb |')
      el.textContent = '|abc|bb|'
      fireEvent.input(el)
      setCaret(el, 4)
      act(() => void fireEvent.keyDown(el, { key: 'c', code: 'KeyC', ctrlKey: true }))
      act(() => void fireEvent.keyDown(el, { key: 'c', code: 'KeyC', ctrlKey: true }))
      expect(t.body()).toBe('| abc | bb |')
      expect(caret()).toBe(5)
    } finally {
      setKeyBindings('organon')
    }
  })
})

describe('org tables: the phone toolbar', () => {
  it('Indent and Outdent become Next cell and Previous cell while the caret is on a table line', async () => {
    const original = window.matchMedia
    window.matchMedia = vi.fn((q: string) => ({
      matches: q === '(pointer: coarse)',
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia
    try {
      const t = await seeded('intro\n|a|bb')
      const el = t.focusBody(2)
      act(() => el.focus())
      setCaret(el, 2)
      expect(screen.getByRole('button', { name: 'Indent' })).toBeInTheDocument()
      act(() => setCaret(el, 8))
      const next = screen.getByRole('button', { name: 'Next cell' })
      expect(screen.getByRole('button', { name: 'Previous cell' })).toBeInTheDocument()
      act(() => void fireEvent.click(next))
      expect(t.body()).toBe('intro\n| a | bb |')
      expect(caret()).toBe(12)
      act(() => void fireEvent.click(screen.getByRole('button', { name: 'Previous cell' })))
      expect(caret()).toBe(8)
      expect(t.row().dataset.depth).toBe('0')
    } finally {
      window.matchMedia = original
    }
  })
})
