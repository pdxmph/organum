import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import App from '@/App'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { rowAction, setKeyBindings } from './emacsMode'
import { toggleWriting } from '@/writing/mode'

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
beforeEach(() => setKeyBindings('emacs'))
afterEach(() => setKeyBindings('organon'))

function Where() {
  return <div data-testid="location">{useLocation().pathname}</div>
}

/** A (with A1 under it), then B; the caret in A's title. */
async function outline() {
  const store = await Store.boot(null)
  const add = (parentId: string | null, title: string) => store.dispatch({ type: 'createChild', parentId, title })!.focus!.id
  const A = add(null, 'A')
  const A1 = add(A, 'A1')
  const B = add(null, 'B')
  const view = render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={['/outline']}>
        <App />
        <Where />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  act(() => store.setFocus({ id: A, field: 'title', offset: 1 }))
  const title = (id: string) => view.container.querySelector<HTMLElement>(`[data-node-id="${id}"] [data-field="title"]`)!
  return { store, A, A1, B, title, ...view }
}

const ctrl = (el: HTMLElement, letter: string) =>
  act(() => void fireEvent.keyDown(el, { key: letter, code: `Key${letter.toUpperCase()}`, ctrlKey: true }))

describe('Emacs keys in a row', () => {
  it('C-c C-t cycles TODO, with the prefix on the echo line between', async () => {
    const { store, A, title } = await outline()
    ctrl(title(A), 'c')
    expect(document.querySelector('.echo-line')).toHaveTextContent('C-c-')
    ctrl(title(A), 't')
    expect(store.tree.nodes.get(A)!.todo).toBe('TODO')
  })

  it('an unbound sequence says so and changes nothing; C-g quits', async () => {
    const { store, A, title } = await outline()
    ctrl(title(A), 'c')
    ctrl(title(A), 'y')
    expect(document.querySelector('.echo-line')).toHaveTextContent('C-c C-y is undefined')
    ctrl(title(A), 'c')
    ctrl(title(A), 'g')
    expect(document.querySelector('.echo-line')).toHaveTextContent('Quit')
    expect(store.tree.nodes.get(A)!.todo).toBeNull()
  })

  it('TAB folds the row; S-<up> raises the priority; S-<left> steps TODO back', async () => {
    const { store, A, title } = await outline()
    act(() => void fireEvent.keyDown(title(A), { key: 'Tab', code: 'Tab' }))
    expect(store.tree.nodes.get(A)!.collapsed).toBe(true)
    act(() => void fireEvent.keyDown(title(A), { key: 'ArrowUp', code: 'ArrowUp', shiftKey: true }))
    expect(store.tree.nodes.get(A)!.priority).toBe('B')
    // From none, back through org's order: the last closed state (issue #39).
    act(() => void fireEvent.keyDown(title(A), { key: 'ArrowLeft', code: 'ArrowLeft', shiftKey: true }))
    expect(store.tree.nodes.get(A)!.todo).toBe('CANCELLED')
    act(() => void fireEvent.keyDown(title(A), { key: 'ArrowRight', code: 'ArrowRight', shiftKey: true }))
    expect(store.tree.nodes.get(A)!.todo).toBeNull()
    act(() => void fireEvent.keyDown(title(A), { key: 'ArrowRight', code: 'ArrowRight', shiftKey: true }))
    expect(store.tree.nodes.get(A)!.todo).toBe('TODO')
    act(() => void fireEvent.keyDown(title(A), { key: 'ArrowRight', code: 'ArrowRight', shiftKey: true }))
    expect(store.tree.nodes.get(A)!.todo).toBe('NEXT')
  })

  it('C-c C-x a tags the row ARCHIVE in place; C-c C-x C-s archives it and the caret goes to the next row', async () => {
    const { store, A, B, title } = await outline()
    ctrl(title(A), 'c')
    ctrl(title(A), 'x')
    act(() => void fireEvent.keyDown(title(A), { key: 'a', code: 'KeyA' }))
    expect(store.tree.nodes.get(A)!.tags).toEqual(['ARCHIVE'])
    expect(store.tree.nodes.get(A)!.collapsed).toBe(true)
    ctrl(title(A), 'c')
    ctrl(title(A), 'x')
    ctrl(title(A), 's')
    expect(store.tree.nodes.get(store.tree.effectiveParent(A)!)!.title).toBe('Archive')
    expect(store.focus).toMatchObject({ id: B, field: 'title' })
  })

  it('C-c C-n goes to the next heading; C-c C-u back up to the parent', async () => {
    const { store, A, A1, title } = await outline()
    ctrl(title(A), 'c')
    ctrl(title(A), 'n')
    expect(store.focus).toMatchObject({ id: A1, field: 'title' })
    ctrl(title(A1), 'c')
    ctrl(title(A1), 'u')
    expect(store.focus).toMatchObject({ id: A, field: 'title' })
  })

  it("Option is Meta: Organon's Opt+T no longer cycles TODO in a row, and isn't prevented", async () => {
    const { store, A, title } = await outline()
    let prevented = true
    act(() => {
      prevented = !fireEvent.keyDown(title(A), { key: '†', code: 'KeyT', altKey: true })
    })
    expect(prevented).toBe(false)
    expect(store.tree.nodes.get(A)!.todo).toBeNull()
  })

  it('C-c a t opens the Open view; C-h b the key reference with the Emacs table', async () => {
    const { A, title } = await outline()
    ctrl(title(A), 'h')
    act(() => void fireEvent.keyDown(title(A), { key: 'b', code: 'KeyB' }))
    expect(screen.getByText('Emacs keys (in a row)')).toBeInTheDocument()
    expect(screen.getByText('C-c C-t')).toBeInTheDocument()
    ctrl(title(A), 'c')
    act(() => void fireEvent.keyDown(title(A), { key: 'a', code: 'KeyA' }))
    act(() => void fireEvent.keyDown(title(A), { key: 't', code: 'KeyT' }))
    expect(screen.getByTestId('location')).toHaveTextContent('/open')
  })

  it('off, the keys are Organon\'s: Ctrl+C is left alone and Opt+T cycles', async () => {
    setKeyBindings('organon')
    const { store, A, title } = await outline()
    ctrl(title(A), 'c')
    expect(document.querySelector('.echo-line')).toBeNull()
    act(() => void fireEvent.keyDown(title(A), { key: '†', code: 'KeyT', altKey: true }))
    expect(store.tree.nodes.get(A)!.todo).toBe('TODO')
  })
})

describe('Emacs row actions on the document (issue #8)', () => {
  async function doc() {
    const store = await Store.boot(null)
    const add = (parentId: string | null, title: string, body = '') => {
      const id = store.dispatch({ type: 'createChild', parentId, title })!.focus!.id
      if (body) store.dispatch({ type: 'setBody', id, body })
      return id
    }
    const E = add(null, 'Essay', 'intro')
    const P1 = add(E, 'Part one', 'first')
    const P2 = add(E, 'Part two')
    const P2a = add(P2, 'Part two a', 'last words')
    return { store, E, P1, P2, P2a, navigate: (() => {}) as never }
  }
  const here = (id: string, field: 'title' | 'body' = 'title', offset = 0) => ({ id, field, offset })

  it('M-< goes to the first row of the view, at its start', async () => {
    const { store, E, P2a, navigate } = await doc()
    store.setZoom(E)
    expect(rowAction('documentStart', { store, navigate, node: store.tree.nodes.get(P2a)! }, here(P2a, 'body', 3))).toBe(true)
    expect(store.focus).toMatchObject({ field: 'title', offset: 0 })
    expect(store.tree.nodes.get((store.focus as { id: string }).id)!.title).toBe('Part one')
  })

  it('M-> goes to the end of the last row: its body when it has one', async () => {
    const { store, E, P1, P2a, navigate } = await doc()
    store.setZoom(E)
    rowAction('documentEnd', { store, navigate, node: store.tree.nodes.get(P1)! }, here(P1))
    expect(store.focus).toEqual({ id: P2a, field: 'body', offset: 'last words'.length })
  })

  it("M-> ends on the last row's title when it has no body; folded rows are skipped", async () => {
    const { store, E, P1, P2, navigate } = await doc()
    store.dispatch({ type: 'setCollapsed', id: P2, collapsed: true })
    store.setZoom(E)
    rowAction('documentEnd', { store, navigate, node: store.tree.nodes.get(P1)! }, here(P1))
    expect(store.focus).toEqual({ id: P2, field: 'title', offset: 'Part two'.length })
  })

  it("in Writing mode, M-< goes to the zoomed heading's own prose", async () => {
    const { store, E, P2a, navigate } = await doc()
    store.setZoom(E)
    toggleWriting(store.tree, E)
    try {
      rowAction('documentStart', { store, navigate, node: store.tree.nodes.get(P2a)! }, here(P2a))
      expect(store.focus).toEqual({ id: E, field: 'body', offset: 0 })
    } finally {
      toggleWriting(store.tree, E)
    }
  })

  it("M-RET in the zoomed heading's own prose makes its first child, inside the view", async () => {
    const { store, E, P1, navigate } = await doc()
    store.setZoom(E)
    expect(rowAction('newRowAfter', { store, navigate, node: store.tree.nodes.get(E)! }, here(E, 'body', 5))).toBe(true)
    const kids = store.tree.children(E).map((n) => n.id)
    expect(kids).toHaveLength(3)
    expect(kids[1]).toBe(P1)
    expect(store.focus).toMatchObject({ id: kids[0], field: 'title' })
    expect(store.tree.children(null).map((n) => n.id)).toEqual([E])
  })
})

describe('Emacs keys on a page with no row (issue #11)', () => {
  async function page(path: string) {
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'A' })
    store.setFocus(null)
    render(
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={[path]}>
          <App />
          <Where />
        </MemoryRouter>
      </StoreContext.Provider>,
    )
    return store
  }
  const at = () => (document.activeElement as HTMLElement | null) ?? document.body
  const key = (k: string, mods: { ctrlKey?: boolean; shiftKey?: boolean } = {}) =>
    act(() => void fireEvent.keyDown(at(), { key: k, code: /^[a-z]$/.test(k) ? `Key${k.toUpperCase()}` : k, ...mods }))
  const location = () => screen.getByTestId('location')

  it('C-c a o from the Agenda opens the outline', async () => {
    await page('/')
    key('c', { ctrlKey: true })
    expect(document.querySelector('.echo-line')).toHaveTextContent('C-c-')
    key('a')
    key('o')
    expect(location()).toHaveTextContent('/outline')
  })

  it('C-c a l from Settings opens the log', async () => {
    await page('/settings')
    key('c', { ctrlKey: true })
    key('a')
    key('l')
    expect(location()).toHaveTextContent('/log')
  })

  it('C-h b on the Agenda opens the key reference; C-s opens search', async () => {
    await page('/')
    key('h', { ctrlKey: true })
    key('b')
    expect(screen.getByText('Emacs keys (in a row)')).toBeInTheDocument()
    // The reference opens into its search field (issue #24), where keys type; Escape gives the page back.
    key('Escape')
    expect(screen.queryByText('Emacs keys (in a row)')).toBeNull()
    key('s', { ctrlKey: true })
    expect(document.querySelector('.search-palette, [role="dialog"]')).not.toBeNull()
  })

  it('C-g drops a pending prefix; a row-only key is undefined, not a crash', async () => {
    await page('/open')
    key('c', { ctrlKey: true })
    key('g', { ctrlKey: true })
    expect(document.querySelector('.echo-line')).toHaveTextContent('Quit')
    key('c', { ctrlKey: true })
    key('t', { ctrlKey: true })
    expect(document.querySelector('.echo-line')).toHaveTextContent('C-c C-t is undefined')
    expect(location()).toHaveTextContent('/open')
  })

  it('Opt chords still work on a page in Emacs mode', async () => {
    await page('/')
    act(() => void fireEvent.keyDown(at(), { key: '¬', code: 'KeyL', altKey: true }))
    expect(location()).toHaveTextContent('/outline')
  })

  it('Organon keys: Ctrl+C on a page does nothing', async () => {
    setKeyBindings('organon')
    await page('/')
    key('c', { ctrlKey: true })
    expect(document.querySelector('.echo-line')).toBeNull()
  })
})
