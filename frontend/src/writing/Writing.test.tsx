import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import App from '@/App'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { reloadWriting, writingAt } from './mode'

// jsdom does no layout: give the scroller a viewport and rows a height, as Outline.test does.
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
beforeEach(() => {
  localStorage.removeItem('organon:writing')
  reloadWriting()
})
afterEach(() => localStorage.removeItem('organon:writing'))

function Where() {
  return <div data-testid="location">{useLocation().pathname}</div>
}

/** Essay (body "Intro"), with Part under it, and Part's body "P". */
async function essay() {
  const store = await Store.boot(null)
  const add = (parentId: string | null, title: string, body = '') =>
    store.dispatch({ type: 'createChild', parentId, title, body })!.focus!.id
  const E = add(null, 'Essay', 'Intro')
  const P = add(E, 'Part', 'P')
  store.setFocus(null)
  const view = render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={[`/n/${E}`]}>
        <App />
        <Where />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  return { store, E, P, ...view }
}

const optW = () => act(() => void fireEvent.keyDown(window, { key: '∑', code: 'KeyW', altKey: true }))
const field = (c: HTMLElement, id: string, f: 'title' | 'body') =>
  c.querySelector<HTMLElement>(`.outline-scroll [data-node-id="${id}"] [data-field="${f}"]`)!

describe('Writing mode', () => {
  it('Opt+W toggles it for the zoomed heading, shown by the header marker', async () => {
    const { store, E, container } = await essay()
    const marker = screen.getByRole('button', { name: 'Writing' })
    expect(marker).toHaveAttribute('aria-pressed', 'false')
    optW()
    expect(writingAt(store.tree, E)).toBe(true)
    expect(marker).toHaveAttribute('aria-pressed', 'true')
    expect(container.querySelector('.outline--writing')).not.toBeNull()
    fireEvent.click(marker)
    expect(writingAt(store.tree, E)).toBe(false)
  })

  it('shows the zoomed heading\'s prose in the header, editable in place', async () => {
    const { store, E, container } = await essay()
    expect(container.querySelector('.outline-zoom-body')).toBeNull()
    optW()
    const view = container.querySelector<HTMLElement>('.outline-zoom-body [data-body-view]')!
    expect(view).toHaveTextContent('Intro')
    act(() => store.setFocus({ id: E, field: 'body', offset: 5 }))
    const editable = container.querySelector<HTMLElement>('.outline-zoom-body [data-field="body"]')!
    expect(document.activeElement).toBe(editable)
    // Opt+Shift+Enter from the opening prose makes the first subheading.
    act(() => void fireEvent.keyDown(editable, { key: 'Enter', code: 'Enter', altKey: true, shiftKey: true }))
    const first = store.tree.children(E)[0]
    expect(first.title).toBe('')
    expect(store.focus).toMatchObject({ id: first.id, field: 'title' })
  })

  it('Enter at a title\'s end goes into its prose; Opt+Enter there makes the next heading after the subtree', async () => {
    const { store, E, P, container } = await essay()
    optW()
    act(() => store.setFocus({ id: P, field: 'title', offset: 4 }))
    const title = field(container, P, 'title')
    act(() => void fireEvent.keyDown(title, { key: 'Enter', code: 'Enter' }))
    expect(store.focus).toMatchObject({ id: P, field: 'body', offset: 0 })
    const body = field(container, P, 'body')
    act(() => void fireEvent.keyDown(body, { key: 'Enter', code: 'Enter', altKey: true }))
    const kids = store.tree.children(E)
    expect(kids.map((k) => k.title)).toEqual(['Part', ''])
    expect(store.focus).toMatchObject({ id: kids[1].id, field: 'title' })
  })

  it('off-mode, Opt+Enter in a body still zooms in', async () => {
    const { store, P, container } = await essay()
    act(() => store.setFocus({ id: P, field: 'body', offset: 0 }))
    act(() => void fireEvent.keyDown(field(container, P, 'body'), { key: 'Enter', code: 'Enter', altKey: true }))
    expect(screen.getByTestId('location')).toHaveTextContent(`/n/${P}`)
  })

  it('Opt+Shift+P opens the preview, which renders the piece and goes back on Escape', async () => {
    const { E } = await essay()
    act(() => void fireEvent.keyDown(window, { key: '∏', code: 'KeyP', altKey: true, shiftKey: true }))
    expect(screen.getByTestId('location')).toHaveTextContent(`/n/${E}/preview`)
    expect(screen.getByRole('heading', { level: 1, name: 'Essay' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Part' })).toBeInTheDocument()
    expect(screen.getByText('Intro')).toBeInTheDocument()
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }))
    expect(screen.getByTestId('location')).toHaveTextContent(`/n/${E}`)
  })

  it('the preview draws an org table in the prose as a table', async () => {
    const { store, E } = await essay()
    act(() => void store.dispatch({ type: 'setBody', id: E, body: 'Intro\n| k | v |\n|---+---|\n| *a* | 1 |' }))
    act(() => void fireEvent.keyDown(window, { key: '∏', code: 'KeyP', altKey: true, shiftKey: true }))
    const table = document.querySelector('table.md-table')!
    expect([...table.querySelectorAll('th')].map((c) => c.textContent)).toEqual(['k', 'v'])
    expect([...table.querySelectorAll('td')].map((c) => c.innerHTML)).toEqual(['<strong>a</strong>', '1'])
  })

  it('a leaf in Writing mode gets no empty scaffold row: its own prose takes the caret', async () => {
    const { store, P, container } = await essay()
    act(() => void fireEvent.click(container.querySelector(`[data-node-id="${P}"] .bullet`)!))
    expect(store.tree.children(P)).toHaveLength(1)
    optW()
    expect(store.tree.children(P)).toHaveLength(0)
    expect(store.focus).toMatchObject({ id: P, field: 'body' })
    expect(container.querySelector('.outline-zoom-body [data-field="body"]')).not.toBeNull()
  })

  it('zooming into a leaf already in Writing mode puts the caret at the end of its prose', async () => {
    const { store, E, P, container } = await essay()
    optW()
    // No caret: the zoom chooses it (the outline puts one in E's prose on arrival, issue #8).
    act(() => store.setFocus(null))
    act(() => void fireEvent.click(container.querySelector(`[data-node-id="${P}"] .bullet`)!))
    expect(writingAt(store.tree, P)).toBe(true)
    expect(store.tree.children(P)).toHaveLength(0)
    expect(store.focus).toMatchObject({ id: P, field: 'body', offset: 1 })
    void E
  })

  it('at the root, Opt+W zooms into the focused row with Writing on, and Opt+Shift+P previews it', async () => {
    const store = await Store.boot(null)
    const E = store.dispatch({ type: 'createChild', parentId: null, title: 'Essay' })!.focus!.id
    render(
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={['/outline']}>
          <App />
          <Where />
        </MemoryRouter>
      </StoreContext.Provider>,
    )
    act(() => store.setFocus({ id: E, field: 'title', offset: 5 }))
    act(() => void fireEvent.keyDown(window, { key: '∏', code: 'KeyP', altKey: true, shiftKey: true }))
    expect(screen.getByTestId('location')).toHaveTextContent(`/n/${E}/preview`)
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }))
    act(() => void fireEvent.keyDown(window, { key: '∑', code: 'KeyW', altKey: true }))
    expect(screen.getByTestId('location')).toHaveTextContent(`/n/${E}`)
    expect(writingAt(store.tree, E)).toBe(true)
  })

  it('at the root with no row focused, Opt+W says why nothing happened', async () => {
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'Essay' })
    store.setFocus(null)
    render(
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={['/outline']}>
          <App />
        </MemoryRouter>
      </StoreContext.Provider>,
    )
    // Focus gone from the rows (the outline puts a caret on arrival, issue #8).
    act(() => store.setFocus(null))
    act(() => void fireEvent.keyDown(window, { key: '∑', code: 'KeyW', altKey: true }))
    expect(document.querySelector('.echo-line')).toHaveTextContent('zoom into a heading')
  })
})
