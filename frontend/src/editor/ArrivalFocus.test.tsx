import { act, fireEvent, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import App from '@/App'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { toggleWriting } from '@/writing/mode'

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
  const add = (parentId: string | null, title: string) => store.dispatch({ type: 'createChild', parentId, title })!.focus!.id
  const A = add(null, 'A')
  const A1 = add(A, 'A1')
  const B = add(null, 'B')
  store.setFocus(null)
  const view = render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  return { store, A, A1, B, ...view }
}

const optL = () => act(() => void fireEvent.keyDown(window, { key: '¬', code: 'KeyL', altKey: true }))

describe('the caret on arriving at the outline (issue #8)', () => {
  it('Agenda, then Opt+L: the caret is in the first row, so typing lands', async () => {
    const { store, A } = await app('/')
    expect(store.focus).toBeNull()
    optL()
    expect(store.focus).toEqual({ id: A, field: 'title', offset: 0 })
    const el = document.querySelector<HTMLElement>(`[data-node-id="${A}"] [data-field="title"]`)
    expect(document.activeElement).toBe(el)
  })

  it('an arrival with a caret already chosen (a row opened from the Agenda) keeps it', async () => {
    const { store, B } = await app('/')
    act(() => store.setFocus({ id: B, field: 'title', offset: 1 }))
    optL()
    expect(store.focus).toEqual({ id: B, field: 'title', offset: 1 })
  })

  it("Writing mode: the caret goes to the zoomed heading's prose", async () => {
    const store = await Store.boot(null)
    const A = store.dispatch({ type: 'createChild', parentId: null, title: 'A', })!.focus!.id
    store.dispatch({ type: 'setBody', id: A, body: 'intro' })
    store.dispatch({ type: 'createChild', parentId: A, title: 'A1' })
    store.setFocus(null)
    toggleWriting(store.tree, A)
    try {
      render(
        <StoreContext.Provider value={store}>
          <MemoryRouter initialEntries={[`/n/${A}`]}>
            <App />
          </MemoryRouter>
        </StoreContext.Provider>,
      )
      expect(store.focus).toEqual({ id: A, field: 'body', offset: 'intro'.length })
    } finally {
      toggleWriting(store.tree, A)
    }
  })
})

describe('a stray key on the outline (issue #8)', () => {
  it('a letter with no field focused puts the caret back in the row it left, and is not eaten', async () => {
    const { store, B } = await app('/outline')
    act(() => store.setFocus({ id: B, field: 'title', offset: 1 }))
    // Focus leaves the rows (a click on the margin): the outline clears store.focus a frame later.
    act(() => (document.activeElement as HTMLElement).blur())
    await act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))))
    expect(store.focus).toBeNull()
    let ev!: KeyboardEvent
    act(() => {
      ev = new KeyboardEvent('keydown', { key: 'x', code: 'KeyX', bubbles: true, cancelable: true })
      document.body.dispatchEvent(ev)
    })
    expect(ev.defaultPrevented).toBe(false)
    expect(store.focus).toMatchObject({ id: B, field: 'title', offset: 1 })
    expect(document.activeElement).toBe(document.querySelector(`[data-node-id="${B}"] [data-field="title"]`))
  })

  it('Enter or an arrow restores the caret without acting; Opt chords and modifiers are left to the app', async () => {
    const { store, A } = await app('/outline')
    act(() => store.setFocus(null))
    act(() => (document.activeElement as HTMLElement | null)?.blur?.())
    let ev!: KeyboardEvent
    act(() => {
      ev = new KeyboardEvent('keydown', { key: 'Shift', code: 'ShiftLeft', bubbles: true, cancelable: true })
      document.body.dispatchEvent(ev)
    })
    expect(store.focus).toBeNull()
    act(() => {
      ev = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })
      document.body.dispatchEvent(ev)
    })
    expect(ev.defaultPrevented).toBe(true)
    expect(store.focus).toMatchObject({ id: A, field: 'title', offset: 0 })
    expect(store.tree.children(null)).toHaveLength(2)
  })
})
