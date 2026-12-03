// Issue #70: Escape always goes up one rung, so pressing it enough times gets you home.
// A note or a body goes to its title, a title zooms out, the zoomed heading's own prose
// (Writing mode) zooms out, and with no row focused Escape zooms out too. Zooming out of a
// heading's prose or out of nothing puts the caret at the end of the heading it left.
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import App from '@/App'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { reloadWriting, toggleWriting } from '@/writing/mode'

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

/** Book > Essay (body "Intro") > Part, opened zoomed into Essay. */
async function zoomed({ writing = false } = {}) {
  const store = await Store.boot(null)
  const add = (parentId: string | null, title: string, body = '') =>
    store.dispatch({ type: 'createChild', parentId, title, body })!.focus!.id
  const B = add(null, 'Book')
  const E = add(B, 'Essay', 'Intro')
  const P = add(E, 'Part')
  if (writing) toggleWriting(store.tree, E)
  store.setFocus(null)
  const view = render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={[`/n/${E}`]}>
        <App />
        <Where />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  return { store, B, E, P, ...view }
}

const location = () => screen.getByTestId('location').textContent

/** Takes the caret out of every row, as a click on the margin does. */
function dropCaret(store: Store) {
  act(() => {
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    store.setFocus(null)
  })
}

describe('Escape gets you home (issue #70)', () => {
  it('in the zoomed heading\'s prose (Writing mode), zooms out to the heading, caret at its title\'s end', async () => {
    const { store, B, E, container } = await zoomed({ writing: true })
    act(() => store.setFocus({ id: E, field: 'body', offset: 2 }))
    const prose = container.querySelector<HTMLElement>('.outline-zoom-body [data-field="body"]')!
    expect(document.activeElement).toBe(prose)
    act(() => void fireEvent.keyDown(prose, { key: 'Escape', code: 'Escape' }))
    expect(location()).toBe(`/n/${B}`)
    expect(store.focus).toMatchObject({ id: E, field: 'title', offset: 'Essay'.length })
  })

  it('with no row focused, zooms out, caret at the end of the heading it left', async () => {
    const { store, B, E } = await zoomed()
    dropCaret(store)
    act(() => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }))
    expect(location()).toBe(`/n/${B}`)
    expect(store.focus).toMatchObject({ id: E, field: 'title', offset: 'Essay'.length })
    // Again: up to the root, on Book.
    dropCaret(store)
    act(() => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }))
    expect(location()).toBe('/outline')
    expect(store.focus).toMatchObject({ id: B, field: 'title', offset: 'Book'.length })
  })

  it('with no row focused in Writing mode, zooms out as well', async () => {
    const { store, B, E } = await zoomed({ writing: true })
    dropCaret(store)
    act(() => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }))
    expect(location()).toBe(`/n/${B}`)
    expect(store.focus).toMatchObject({ id: E, field: 'title' })
  })

  it('a heading\'s body goes to its title first, then the title zooms out', async () => {
    const { store, B, P } = await zoomed()
    act(() => void store.dispatch({ type: 'setBody', id: P, body: 'text' }))
    act(() => store.setFocus({ id: P, field: 'body', offset: 0 }))
    const body = document.activeElement as HTMLElement
    expect(body.dataset.field).toBe('body')
    act(() => void fireEvent.keyDown(body, { key: 'Escape', code: 'Escape' }))
    expect(store.focus).toMatchObject({ id: P, field: 'title' })
    const title = document.activeElement as HTMLElement
    expect(title.dataset.field).toBe('title')
    act(() => void fireEvent.keyDown(title, { key: 'Escape', code: 'Escape' }))
    expect(location()).toBe(`/n/${B}`)
  })

  it('at the root with no row focused, does nothing', async () => {
    const { store, B } = await zoomed()
    dropCaret(store)
    act(() => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }))
    dropCaret(store)
    act(() => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }))
    expect(location()).toBe('/outline')
    expect(store.focus).toMatchObject({ id: B })
    dropCaret(store)
    act(() => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }))
    expect(location()).toBe('/outline')
    expect(store.focus).toBeNull()
  })

  it('with the key panel open, Escape closes the panel and stays in the zoom', async () => {
    const { store, E } = await zoomed()
    dropCaret(store)
    act(() => void fireEvent.keyDown(window, { key: '˙', code: 'KeyH', altKey: true }))
    expect(document.querySelector('aside.help--panel')).not.toBeNull()
    dropCaret(store)
    act(() => void fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' }))
    expect(document.querySelector('aside.help--panel')).toBeNull()
    expect(location()).toBe(`/n/${E}`)
  })
})
