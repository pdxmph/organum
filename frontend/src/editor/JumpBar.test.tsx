import 'fake-indexeddb/auto'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { setCaretOffset } from './caret'

// jsdom does no layout. Give the scroll container a viewport and every row a
// height so the virtualizer renders rows.
const patched = ['clientHeight', 'offsetHeight'] as const
const originals = patched.map((key) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, key))
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('outline-scroll') ? 800 : 0
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get: () => 28,
  })
})
afterAll(() => {
  patched.forEach((key, i) => {
    const original = originals[i]
    if (original) Object.defineProperty(HTMLElement.prototype, key, original)
    else Reflect.deleteProperty(HTMLElement.prototype, key)
  })
})

/** alpha, with apple (with deep thing) and avocado under it, then beta match. */
async function seeded() {
  const store = await Store.boot(null)
  const add = (parentId: string | null, title: string) => {
    store.dispatch({ type: 'createChild', parentId, title })
    return store.focus!.id
  }
  const A = add(null, 'alpha')
  const A1 = add(A, 'apple')
  const A1a = add(A1, 'deep thing')
  const A2 = add(A, 'avocado')
  const B = add(null, 'beta match')
  store.setFocus(null)
  return { store, ids: { A, A1, A1a, A2, B } }
}

/** One hundred root rows titled "row 0" .. "row 99", no focus. */
async function longOutline() {
  const store = await Store.boot(null)
  for (let i = 0; i < 100; i++) store.dispatch({ type: 'createChild', parentId: null, title: `row ${i}` })
  store.setFocus(null)
  return store
}

function renderApp(store: Store, path = '/outline') {
  return render(
    <StrictMode>
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </StoreContext.Provider>
    </StrictMode>,
  )
}

function titleOf(container: HTMLElement, id: string): HTMLElement {
  return container.querySelector<HTMLElement>(`[data-node-id="${id}"] [data-field="title"]`)!
}

/** The ids of the rows carrying the jump highlight. */
function jumpRows(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLElement>('.row--jump')].map((r) => r.dataset.nodeId)
}

/** jsdom does not scroll: make the scroller's scrollTo move scrollTop and fire scroll. */
function mockScroller(container: HTMLElement, rowCount: number) {
  const el = container.querySelector<HTMLElement>('.outline-scroll')!
  const state = { top: 0 }
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => state.top })
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => 12 + rowCount * 28 })
  el.scrollTo = ((opts: ScrollToOptions) => {
    state.top = opts.top ?? state.top
    queueMicrotask(() => el.dispatchEvent(new Event('scroll')))
  }) as typeof el.scrollTo
  return state
}

const OPT_SLASH = { key: '÷', altKey: true, code: 'Slash' }

function openJump(target: Element | Window = window) {
  let notPrevented = true
  act(() => void (notPrevented = fireEvent.keyDown(target, OPT_SLASH)))
  return notPrevented
}

function nextFrame() {
  return act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
}

function bar() {
  return screen.getByRole('dialog', { name: 'Jump' })
}

function input() {
  return within(bar()).getByRole('searchbox', { name: 'Jump' }) as HTMLInputElement
}

function type(value: string) {
  act(() => void fireEvent.change(input(), { target: { value } }))
}

function key(k: string, extra: Partial<KeyboardEventInit> = {}) {
  act(() => void fireEvent.keyDown(input(), { key: k, ...extra }))
}

function counter() {
  return bar().querySelector('.jump-count')!.textContent
}

describe('JumpBar', () => {
  it('optSlashFromRowOpensBarWithoutTyping', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A, field: 'title', offset: 1 }))
    expect(document.activeElement).toBe(titleOf(container, ids.A))

    expect(openJump(titleOf(container, ids.A))).toBe(false)
    expect(bar()).toBeInTheDocument()
    expect(document.activeElement).toBe(input())
    expect(titleOf(container, ids.A).textContent).toBe('alpha')
    expect(store.tree.nodes.get(ids.A)!.title).toBe('alpha')
    // The bar sits inside .outline, between the Views nav and the scroller, so the row keeps store.focus.
    expect(bar().parentElement).toHaveClass('outline')
    expect(bar().nextElementSibling).toHaveClass('outline-scroll')
    await act(() => new Promise<void>((r) => requestAnimationFrame(() => r())))
    expect(store.focus).toMatchObject({ id: ids.A })
  })

  it('typingMovesHighlightAndCounter', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 0 }))
    openJump()
    expect(counter()).toBe('0 / 0')
    type('beta')
    expect(jumpRows(container)).toEqual([ids.B])
    expect(counter()).toBe('1 / 1')
    expect(bar().querySelector('.jump-hit mark')!.textContent).toBe('beta')
    // Hits for "a": alpha, apple, avocado, beta match; the first at or after the caret row is avocado.
    type('a')
    expect(jumpRows(container)).toEqual([ids.A2])
    expect(counter()).toBe('3 / 4')
    // No <mark> inside a contentEditable title.
    expect(container.querySelector('[data-field="title"] mark')).toBeNull()
  })

  it('downUpAndOptSlashCycleWithWrap', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    openJump()
    type('a')
    expect([counter(), jumpRows(container)]).toEqual(['1 / 4', [ids.A]])
    key('ArrowDown')
    expect([counter(), jumpRows(container)]).toEqual(['2 / 4', [ids.A1]])
    key('÷', { altKey: true, code: 'Slash' })
    expect([counter(), jumpRows(container)]).toEqual(['3 / 4', [ids.A2]])
    key('ArrowDown')
    expect(counter()).toBe('4 / 4')
    key('ArrowDown')
    expect([counter(), jumpRows(container)]).toEqual(['1 / 4', [ids.A]])
    key('ArrowUp')
    expect([counter(), jumpRows(container)]).toEqual(['4 / 4', [ids.B]])
    expect(input().value).toBe('a')
  })

  it('hitInsideFoldUnfoldsAncestorsOnce', async () => {
    const { store, ids } = await seeded()
    store.dispatch({ type: 'setCollapsed', id: ids.A1, collapsed: true })
    const undoDepth = () => (store as unknown as { undoStack: unknown[] }).undoStack.length
    const before = undoDepth()
    const { container } = renderApp(store)
    expect(titleOf(container, ids.A1a)).toBeNull()
    const dispatch = vi.spyOn(store, 'dispatch')
    const unfolds = () => dispatch.mock.calls.filter(([cmd]) => cmd.type === 'setCollapsed')

    openJump()
    type('deep')
    expect(store.tree.nodes.get(ids.A1)!.collapsed).toBe(false)
    expect(jumpRows(container)).toEqual([ids.A1a])
    expect(unfolds()).toEqual([[{ type: 'setCollapsed', id: ids.A1, collapsed: false }, { history: false }]])
    // Again to the same hit: already open, no second dispatch.
    key('ArrowDown')
    expect(counter()).toBe('1 / 1')
    key('Escape')
    openJump()
    type('deep')
    expect(unfolds()).toHaveLength(1)
    expect(undoDepth()).toBe(before)
    // Escape leaves the unfold in place.
    key('Escape')
    expect(store.tree.nodes.get(ids.A1)!.collapsed).toBe(false)
  })

  it('enterLandsCaretAtTitleEnd', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A, field: 'title', offset: 0 }))
    openJump()
    type('beta')
    key('Enter')
    expect(store.focus).toEqual({ id: ids.B, field: 'title', offset: 'beta match'.length })
    expect(screen.queryByRole('dialog', { name: 'Jump' })).toBeNull()
    expect(document.activeElement).toBe(titleOf(container, ids.B))
    expect(jumpRows(container)).toEqual([])
  })

  it('enterUnfoldsTheHit', async () => {
    const { store, ids } = await seeded()
    store.dispatch({ type: 'setCollapsed', id: ids.A1, collapsed: true })
    const undoDepth = () => (store as unknown as { undoStack: unknown[] }).undoStack.length
    const before = undoDepth()
    const { container } = renderApp(store)
    openJump()
    type('apple')
    key('Enter')
    expect(store.tree.nodes.get(ids.A1)!.collapsed).toBe(false)
    expect(undoDepth()).toBe(before)
    expect(store.focus).toEqual({ id: ids.A1, field: 'title', offset: 'apple'.length })
    expect(titleOf(container, ids.A1a)).not.toBeNull()
  })

  it('optEnterZoomsIntoTheHit', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    openJump()
    type('apple')
    key('Enter', { altKey: true })
    await act(async () => {})
    expect(screen.queryByRole('dialog', { name: 'Jump' })).toBeNull()
    expect(container.querySelector('.outline-header')?.getAttribute('data-zoom-id')).toBe(ids.A1)
    expect(jumpRows(container)).toEqual([])
  })

  it('cmdEnterLandsWithoutZooming', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    openJump()
    type('apple')
    key('Enter', { metaKey: true })
    await act(async () => {})
    expect(screen.queryByRole('dialog', { name: 'Jump' })).toBeNull()
    expect(container.querySelector('.outline-header')?.getAttribute('data-zoom-id')).not.toBe(ids.A1)
  })

  it('escapeRestoresFocus', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 2 }))
    openJump()
    type('beta')
    expect(jumpRows(container)).toEqual([ids.B])
    key('Escape')
    expect(store.focus).toEqual({ id: ids.A2, field: 'title', offset: 2 })
    expect(screen.queryByRole('dialog', { name: 'Jump' })).toBeNull()
    expect(document.activeElement).toBe(titleOf(container, ids.A2))
    expect(jumpRows(container)).toEqual([])
  })

  it('escape with no row focused puts the scroll back where it was', async () => {
    const store = await longOutline()
    const { container } = renderApp(store)
    // No row focused (the outline puts a caret on arrival, issue #8).
    act(() => store.setFocus(null))
    const scroller = mockScroller(container, 100)
    openJump()
    type('row 90')
    await act(async () => {})
    expect(scroller.top).toBeGreaterThan(0)
    expect(container.querySelector('.row--jump [data-field="title"]')!.textContent).toBe('row 90')
    key('Escape')
    await act(async () => {})
    expect(scroller.top).toBe(0)
    expect(store.focus).toBeNull()
  })

  it('noMatchesEnterCloses', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A, field: 'title', offset: 3 }))
    openJump()
    const dispatch = vi.spyOn(store, 'dispatch')
    type('zzz')
    expect(counter()).toBe('0 / 0')
    expect(jumpRows(container)).toEqual([])
    key('Enter')
    expect(screen.queryByRole('dialog', { name: 'Jump' })).toBeNull()
    expect(store.focus).toEqual({ id: ids.A, field: 'title', offset: 3 })
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('the close button closes like Escape', async () => {
    const { store, ids } = await seeded()
    renderApp(store)
    act(() => store.setFocus({ id: ids.A, field: 'title', offset: 1 }))
    openJump()
    type('beta')
    act(() => void fireEvent.click(within(bar()).getByRole('button', { name: 'Close' })))
    expect(screen.queryByRole('dialog', { name: 'Jump' })).toBeNull()
    expect(store.focus).toEqual({ id: ids.A, field: 'title', offset: 1 })
  })

  it('the bar keeps DOM focus when the caret moved since store.focus was set', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A, field: 'title', offset: 1 }))
    const title = titleOf(container, ids.A)
    setCaretOffset(title, 4)
    openJump(title)
    expect(document.activeElement).toBe(input())
    await nextFrame()
    expect(document.activeElement).toBe(input())
    // The captured focus is the live caret: Escape returns there.
    key('Escape')
    expect(store.focus).toEqual({ id: ids.A, field: 'title', offset: 4 })
  })

  it('focus leaving the bar closes it without restoring; Opt+/ then opens it fresh', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A, field: 'title', offset: 1 }))
    openJump()
    type('beta')
    expect(jumpRows(container)).toEqual([ids.B])
    act(() => titleOf(container, ids.A2).focus())
    await nextFrame()
    expect(screen.queryByRole('dialog', { name: 'Jump' })).toBeNull()
    expect(jumpRows(container)).toEqual([])
    expect(document.activeElement).toBe(titleOf(container, ids.A2))
    expect(store.focus).toMatchObject({ id: ids.A2 })
    openJump(titleOf(container, ids.A2))
    expect(document.activeElement).toBe(input())
    expect(input().value).toBe('')
    expect(counter()).toBe('0 / 0')
  })

  it('Opt+Shift+/ over the bar closes it (the palette takes focus)', async () => {
    const { store } = await seeded()
    renderApp(store)
    openJump()
    type('beta')
    act(() => void fireEvent.keyDown(input(), { key: '¿', code: 'Slash', altKey: true, shiftKey: true }))
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeInTheDocument()
    await nextFrame()
    expect(screen.queryByRole('dialog', { name: 'Jump' })).toBeNull()
  })

  it('a window losing focus leaves the bar open', async () => {
    const { store } = await seeded()
    renderApp(store)
    openJump()
    act(() => void fireEvent.blur(input(), { relatedTarget: null }))
    await nextFrame()
    expect(document.activeElement).toBe(input())
    expect(bar()).toBeInTheDocument()
  })

  it('Opt+/ with the bar already open puts the caret back in it, query kept', async () => {
    const { store } = await seeded()
    renderApp(store)
    openJump()
    type('beta')
    act(() => input().blur())
    expect(openJump()).toBe(false)
    expect(document.activeElement).toBe(input())
    await nextFrame()
    expect(input().value).toBe('beta')
    expect(counter()).toBe('1 / 1')
  })
})
