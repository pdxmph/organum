import { act, fireEvent, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import App from '@/App'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'

// Rows render only when the scroll container has a height (the virtualizer).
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

async function app(path: string) {
  const store = await Store.boot(null)
  const A = store.dispatch({ type: 'createChild', parentId: null, title: 'A' })!.focus!.id
  store.setFocus(null)
  const view = render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  return { store, A, ...view }
}

const opt = (code: string, key = 'x') => act(() => void fireEvent.keyDown(window, { key, code, altKey: true }))
const page = () => document.querySelector<HTMLElement>('.app > main')

describe('the non-editing views take focus (issue #11)', () => {
  it.each(['/', '/open', '/log', '/settings', '/tag/x'])('landing on %s focuses the page', async (path) => {
    await app(path)
    expect(page()).not.toBeNull()
    expect(document.activeElement).toBe(page())
  })

  it('landing on /help puts the caret in its search (issue #24)', async () => {
    await app('/help')
    expect(page()).not.toBeNull()
    expect(document.activeElement).toBe(page()!.querySelector('input.help-search'))
  })

  it('landing on a Preview focuses the page', async () => {
    const store = await Store.boot(null)
    const id = store.dispatch({ type: 'createChild', parentId: null, title: 'P' })!.focus!.id
    store.setFocus(null)
    render(
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={[`/n/${id}/preview`]}>
          <App />
        </MemoryRouter>
      </StoreContext.Provider>,
    )
    expect(page()?.classList.contains('preview')).toBe(true)
    expect(document.activeElement).toBe(page())
  })

  it('leaving a focused row for the Agenda (Opt+A) puts focus on the Agenda, not the body', async () => {
    const { store, A } = await app('/outline')
    act(() => store.setFocus({ id: A, field: 'title', offset: 0 }))
    const row = document.querySelector<HTMLElement>(`[data-node-id="${A}"] [data-field="title"]`)
    expect(document.activeElement).toBe(row)
    opt('KeyA', 'å')
    expect(page()?.classList.contains('agenda')).toBe(true)
    expect(document.activeElement).toBe(page())
  })

  it('the window regaining focus with nothing focused refocuses the page', async () => {
    await app('/')
    act(() => page()!.blur())
    expect(document.activeElement).toBe(document.body)
    act(() => void window.dispatchEvent(new Event('focus')))
    expect(document.activeElement).toBe(page())
  })

  it('a field that holds focus keeps it', async () => {
    await app('/settings')
    const select = document.querySelector<HTMLElement>('select')!
    act(() => select.focus())
    act(() => void window.dispatchEvent(new Event('focus')))
    expect(document.activeElement).toBe(select)
  })
})
