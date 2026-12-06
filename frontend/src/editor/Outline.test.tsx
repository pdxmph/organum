import 'fake-indexeddb/auto'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import type { Op } from '@/model/types'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'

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

function LocationProbe() {
  return <div data-testid="location">{useLocation().pathname}</div>
}

/** A, with A1 (with A1a) and A2 under it, then B. Returns the store and ids by title. */
async function seeded() {
  const store = await Store.boot(null)
  const add = (parentId: string | null, title: string) => {
    store.dispatch({ type: 'createChild', parentId, title })
    return store.focus!.id
  }
  const A = add(null, 'A')
  const A1 = add(A, 'A1')
  const A1a = add(A1, 'A1a')
  const A2 = add(A, 'A2')
  const B = add(null, 'B')
  store.setFocus(null)
  return { store, ids: { A, A1, A1a, A2, B } }
}

function renderApp(store: Store, path = '/outline') {
  return render(
    <StrictMode>
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={[path]}>
          <App />
          <LocationProbe />
        </MemoryRouter>
      </StoreContext.Provider>
    </StrictMode>,
  )
}

/** Each rendered row as [title, depth, padding-left]. */
function rows(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLElement>('[data-node-id]')].map((row) => [
    row.querySelector('[data-field="title"]')!.textContent,
    Number(row.dataset.depth),
    row.style.paddingLeft,
  ])
}

function titleOf(container: HTMLElement, id: string): HTMLElement {
  return container.querySelector<HTMLElement>(`[data-node-id="${id}"] [data-field="title"]`)!
}

/** Root font size in jsdom (16px), times the 0.75rem top padding under the Views nav or a zoom header. */
const TOP_PADDING_PX = 12

/** One hundred root rows titled "row 0" .. "row 99", no focus. */
async function longOutline() {
  const store = await Store.boot(null)
  for (let i = 0; i < 100; i++) store.dispatch({ type: 'createChild', parentId: null, title: `row ${i}` })
  store.setFocus(null)
  return store
}

/** jsdom does not scroll: make the scroller's scrollTo move scrollTop and fire scroll. */
function mockScroller(container: HTMLElement) {
  const el = container.querySelector<HTMLElement>('.outline-scroll')!
  const state = { top: 0, scrollTo: (opts: ScrollToOptions) => el.scrollTo(opts) }
  Object.defineProperty(el, 'scrollTop', { configurable: true, get: () => state.top })
  Object.defineProperty(el, 'scrollHeight', { configurable: true, get: () => TOP_PADDING_PX + 100 * 28 })
  el.scrollTo = ((opts: ScrollToOptions) => {
    state.top = opts.top ?? state.top
    // Async, like a real scroll: a sync event from inside a layout effect makes React warn about flushSync.
    queueMicrotask(() => el.dispatchEvent(new Event('scroll')))
  }) as typeof el.scrollTo
  return state
}

function nextFrame() {
  return act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
}

describe('Outline', () => {
  it('an archived row says where it came from (issue #84)', async () => {
    const { store, ids } = await seeded()
    store.dispatch({ type: 'archiveSubtree', id: ids.A1a })
    // Open the archive and its mirror headings so the row is on screen.
    for (const n of store.tree.nodes.values()) if (n.collapsed) store.dispatch({ type: 'setCollapsed', id: n.id, collapsed: false })
    const { container } = renderApp(store)
    const row = await vi.waitFor(() => container.querySelector<HTMLElement>(`[data-node-id="${ids.A1a}"]`)!)
    expect(row.querySelector('.row-origin')!.textContent).toMatch(/^From A › A1 · archived \d+ \w{3}$/)
    expect(container.querySelector(`[data-node-id="${ids.B}"] .row-origin`)).toBeNull()
  })


  it('renders rows in depth order, indented by depth', async () => {
    const { store } = await seeded()
    const { container } = renderApp(store)
    expect(rows(container)).toEqual([
      ['A', 0, '0rem'],
      ['A1', 1, '1.5rem'],
      ['A1a', 2, '3rem'],
      ['A2', 1, '1.5rem'],
      ['B', 0, '0rem'],
    ])
  })

  it('the root view, under the Views nav, has the same tight top padding as a zoom', async () => {
    const { store, ids } = await seeded()
    const { container, unmount } = renderApp(store)
    const firstStart = () => container.querySelector<HTMLElement>('.outline-item')!.style.transform
    expect(firstStart()).toBe(`translateY(${TOP_PADDING_PX}px)`)
    unmount()
    const zoomed = renderApp(store, `/n/${ids.A}`)
    expect(zoomed.container.querySelector<HTMLElement>('.outline-item')!.style.transform).toBe(
      `translateY(${TOP_PADDING_PX}px)`,
    )
  })

  it('zooms when a bullet is clicked: route, breadcrumbs, rows', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom into A1' }))

    expect(screen.getByTestId('location')).toHaveTextContent(`/n/${ids.A1}`)
    expect(store.zoomId).toBe(ids.A1)
    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumbs' })
    expect(within(crumbs).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Home', '/outline'],
      ['A', `/n/${ids.A}`],
    ])
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('A1')
    expect(rows(container)).toEqual([['A1a', 0, '0rem']])

    fireEvent.click(within(crumbs).getByRole('link', { name: 'Home' }))
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/outline$/)
    expect(store.zoomId).toBeNull()
    expect(rows(container)).toHaveLength(5)
  })

  it('renders the zoomed view straight from a /n/:id URL', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store, `/n/${ids.A}`)
    expect(rows(container).map((r) => r[0])).toEqual(['A1', 'A1a', 'A2'])
  })

  it('goes home when the zoomed node does not exist', async () => {
    const { store } = await seeded()
    renderApp(store, '/n/NOPE')
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/outline$/)
  })

  it('a deep link to a node not here yet waits for the first sync run, then shows the zoom', async () => {
    const store = await Store.boot(null)
    // What a sync loop does as it starts: the first run has not settled.
    store.setFirstSyncSettled(false)
    const { container } = renderApp(store, '/n/LATER')
    expect(screen.getByTestId('location')).toHaveTextContent('/n/LATER')
    expect(rows(container)).toEqual([])
    // No scaffold while waiting, anywhere.
    expect(store.tree.nodes.size).toBe(0)
    act(() => {
      store.applyRemote([
        remoteOp('LATER', 'create', { value: { parent_id: null, rank: 'm', title: 'later' } }),
        remoteOp('KID', 'create', { value: { parent_id: 'LATER', rank: 'm', title: 'kid' } }),
      ])
      store.setFirstSyncSettled(true)
    })
    expect(screen.getByTestId('location')).toHaveTextContent('/n/LATER')
    expect(container.querySelector('.outline-heading')).toHaveTextContent('later')
    expect(rows(container).map((r) => r[0])).toEqual(['kid'])
  })

  it('a deep link waiting for the first sync run says Loading…, as static text', async () => {
    const store = await Store.boot(null)
    store.setFirstSyncSettled(false)
    const { container } = renderApp(store, '/n/LATER')
    const notice = screen.getByText('Loading…')
    expect(notice.tagName).toBe('P')
    expect(notice).toHaveClass('notice')
    expect(notice.children).toHaveLength(0)
    act(() => {
      store.applyRemote([remoteOp('LATER', 'create', { value: { parent_id: null, rank: 'm', title: 'later' } })])
      store.setFirstSyncSettled(true)
    })
    expect(screen.queryByText('Loading…')).toBeNull()
    expect(container.querySelector('.outline-heading')).toHaveTextContent('later')
  })

  it('a deleted zoom target going home shows no Loading…', async () => {
    const { store, ids } = await seeded()
    store.setFirstSyncSettled(false)
    store.dispatch({ type: 'deleteNode', id: ids.B })
    renderApp(store, `/n/${ids.B}`)
    expect(screen.queryByText('Loading…')).toBeNull()
  })

  it('a deep link to a node still unknown once the first sync run settles goes home', async () => {
    const store = await Store.boot(null)
    store.setFirstSyncSettled(false)
    renderApp(store, '/n/NEVER')
    expect(screen.getByTestId('location')).toHaveTextContent('/n/NEVER')
    act(() => store.setFirstSyncSettled(true))
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/outline$/)
  })

  it('a deep link to a deleted node goes home at once, without waiting for sync', async () => {
    const { store, ids } = await seeded()
    store.setFirstSyncSettled(false)
    store.dispatch({ type: 'deleteNode', id: ids.B })
    renderApp(store, `/n/${ids.B}`)
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/outline$/)
  })

  it('a collapsed node hides its children and shows the fold affordance', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    expect(screen.getByRole('button', { name: 'Collapse A' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByRole('button', { name: /Collapse B|Expand B/ })).toBeNull()

    act(() => {
      store.dispatch({ type: 'setCollapsed', id: ids.A, collapsed: true })
    })
    expect(rows(container).map((r) => r[0])).toEqual(['A', 'B'])
    const expand = screen.getByRole('button', { name: 'Expand A' })
    expect(expand).toHaveAttribute('aria-expanded', 'false')
    expect(container.querySelector(`[data-node-id="${ids.A}"]`)).toHaveClass('row--collapsed')

    fireEvent.click(expand)
    expect(store.tree.nodes.get(ids.A)!.collapsed).toBe(false)
    expect(rows(container).map((r) => r[0])).toEqual(['A', 'A1', 'A1a', 'A2', 'B'])
  })

  it('typing into a title dispatches setTitle', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    const title = titleOf(container, ids.B)
    title.textContent = 'Bee'
    fireEvent.input(title)
    expect(store.tree.nodes.get(ids.B)!.title).toBe('Bee')
    expect(screen.getByRole('button', { name: 'Zoom into Bee' })).toBeInTheDocument()
  })

  it('never overwrites the text of a focused field from the store, but syncs it once blurred', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    const title = titleOf(container, ids.B)
    act(() => title.focus())
    expect(document.activeElement).toBe(title)

    act(() => {
      store.dispatch({ type: 'setTitle', id: ids.B, title: 'from elsewhere' })
    })
    expect(title.textContent).toBe('B')

    act(() => title.blur())
    act(() => {
      store.dispatch({ type: 'setTitle', id: ids.B, title: 'synced' })
    })
    expect(title.textContent).toBe('synced')
  })

  it('records native focus in the store without moving the caret', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => titleOf(container, ids.A2).focus())
    expect(store.focus).toMatchObject({ id: ids.A2, field: 'title' })
  })

  it('moves the caret to store.focus after render', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A1, field: 'title', offset: 1 }))
    const title = titleOf(container, ids.A1)
    expect(document.activeElement).toBe(title)
    const sel = document.getSelection()!
    expect(sel.focusNode).toBe(title.firstChild)
    expect(sel.focusOffset).toBe(1)
  })

  it('scrolls a row outside the virtual window into view before placing the caret', async () => {
    const store = await longOutline()
    const { container } = renderApp(store)
    const scroller = mockScroller(container)
    const target = store.tree.children(null)[90]
    expect(titleOf(container, target.id)).toBeNull()

    act(() => store.setFocus({ id: target.id, field: 'title', offset: 2 }))
    await nextFrame()

    const title = titleOf(container, target.id)
    expect(title).not.toBeNull()
    expect(document.activeElement).toBe(title)
    expect(document.getSelection()!.focusOffset).toBe(2)
    expect(scroller.top).toBeGreaterThan(0)
  })

  it('scrolls to a row that is mounted in the overscan but below the viewport', async () => {
    const store = await longOutline()
    const { container } = renderApp(store)
    const scroller = mockScroller(container)
    // About 28 rows fit in the 800px viewport; overscan mounts 10 more.
    const target = store.tree.children(null)[31]
    expect(titleOf(container, target.id)).not.toBeNull()

    act(() => store.setFocus({ id: target.id, field: 'title', offset: 0 }))
    await nextFrame()

    expect(document.activeElement).toBe(titleOf(container, target.id))
    const rowEnd = TOP_PADDING_PX + 32 * 28
    expect(scroller.top).toBeGreaterThanOrEqual(rowEnd - 800)
  })

  it('keeps the focused row mounted and focused while it is scrolled far away and back', async () => {
    const store = await longOutline()
    const { container } = renderApp(store)
    const scroller = mockScroller(container)
    const first = store.tree.children(null)[0]
    act(() => store.setFocus({ id: first.id, field: 'title', offset: 1 }))
    const title = titleOf(container, first.id)
    expect(document.activeElement).toBe(title)

    await act(async () => scroller.scrollTo({ top: 2000 }))
    expect(titleOf(container, store.tree.children(null)[1].id)).toBeNull()
    expect(titleOf(container, first.id)).toBe(title)
    expect(document.activeElement).toBe(title)

    await act(async () => scroller.scrollTo({ top: 0 }))
    expect(document.activeElement).toBe(title)
  })

  it('renders a body only when it has text or holds the caret, and edits dispatch setBody', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    const bodyOf = () => container.querySelector<HTMLElement>(`[data-node-id="${ids.B}"] [data-field="body"]`)
    expect(bodyOf()).toBeNull()

    act(() => store.setFocus({ id: ids.B, field: 'body', offset: 0 }))
    expect(bodyOf()).not.toBeNull()
    expect(document.activeElement).toBe(bodyOf())

    bodyOf()!.textContent = 'line one\nline two'
    fireEvent.input(bodyOf()!)
    expect(store.tree.nodes.get(ids.B)!.body).toBe('line one\nline two')

    act(() => store.setFocus({ id: ids.A, field: 'title', offset: 0 }))
    expect(bodyOf()).toBeNull()
    expect(container.querySelector(`[data-node-id="${ids.B}"] [data-body-view]`)).toHaveTextContent('line one')
  })

  // jsdom has no plaintext-only, so these run the fallback path.
  it('Enter in a body inserts a newline at the caret and keeps one node', async () => {
    const { store, ids } = await seeded()
    store.dispatch({ type: 'setBody', id: ids.B, body: 'onetwo' })
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'body', offset: 3 }))
    const body = container.querySelector<HTMLElement>(`[data-node-id="${ids.B}"] [data-field="body"]`)!
    const count = store.tree.nodes.size
    fireEvent.keyDown(body, { key: 'Enter' })
    expect(store.tree.nodes.get(ids.B)!.body).toBe('one\ntwo')
    expect(store.tree.nodes.size).toBe(count)
    expect(body.textContent).toBe('one\ntwo')
    expect(document.getSelection()!.focusOffset).toBe(4)

    // At the very end: the stored text gets one "\n", the DOM the extra one that shows the empty line.
    act(() => store.setFocus({ id: ids.B, field: 'body', offset: 7 }))
    fireEvent.keyDown(body, { key: 'Enter', shiftKey: true })
    expect(store.tree.nodes.get(ids.B)!.body).toBe('one\ntwo\n')
    expect(body.textContent).toBe('one\ntwo\n\n')
  })

  it('markup a browser leaves in a body is read as plain lines and flattened', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'body', offset: 0 }))
    const body = container.querySelector<HTMLElement>(`[data-node-id="${ids.B}"] [data-field="body"]`)!
    body.innerHTML = 'a<div>b</div>'
    document.getSelection()!.collapse(body.childNodes[1].firstChild!, 1)
    fireEvent.input(body)
    expect(store.tree.nodes.get(ids.B)!.body).toBe('a\nb')
    expect(body.innerHTML).toBe('a\nb')
    expect(document.getSelection()!.focusOffset).toBe(3)
  })

  it('a checkbox item in a body is a box the reader ticks; the headline carries the tally', async () => {
    const { store, ids } = await seeded()
    store.dispatch({ type: 'setBody', id: ids.B, body: '- [ ] milk\n- [x] eggs' })
    const { container } = renderApp(store)
    const row = container.querySelector<HTMLElement>(`[data-node-id="${ids.B}"]`)!
    expect(row.querySelector('.meta-cookie')).toHaveTextContent('1/2')
    const boxes = within(row).getAllByRole('checkbox')
    expect(boxes.map((b) => b.getAttribute('aria-checked'))).toEqual(['false', 'true'])
    expect(row.querySelector('[data-body-view]')).toHaveClass('row-body--list')

    fireEvent.mouseDown(boxes[0])
    fireEvent.click(boxes[0])
    expect(store.tree.nodes.get(ids.B)!.body).toBe('- [x] milk\n- [x] eggs')
    // A tick is an edit, not a place to type: the body stays rendered.
    expect(row.querySelector('[data-field="body"]')).toBeNull()
    expect(row.querySelector('.meta-cookie')).toHaveTextContent('2/2')
    expect(row.querySelector('.meta-cookie')).toHaveAttribute('data-complete')
  })

  it('Enter on a checkbox item adds the next; on an empty item it ends the list; Opt+X ticks, Ctrl+Enter does not', async () => {
    const { store, ids } = await seeded()
    store.dispatch({ type: 'setBody', id: ids.B, body: '- [x] milk' })
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'body', offset: 10 }))
    const body = container.querySelector<HTMLElement>(`[data-node-id="${ids.B}"] [data-field="body"]`)!
    setCaret(body, 10)
    fireEvent.keyDown(body, { key: 'Enter' })
    expect(store.tree.nodes.get(ids.B)!.body).toBe('- [x] milk\n- [ ] ')
    expect(document.getSelection()!.focusOffset).toBe(17)

    fireEvent.keyDown(body, { key: 'Enter' })
    expect(store.tree.nodes.get(ids.B)!.body).toBe('- [x] milk\n')

    setCaret(body, 3)
    fireEvent.keyDown(body, { key: 'Enter', ctrlKey: true })
    expect(store.tree.nodes.get(ids.B)!.body).toBe('- [x] milk\n')
    fireEvent.keyDown(body, { altKey: true, code: 'KeyX', key: '≈' })
    expect(store.tree.nodes.get(ids.B)!.body).toBe('- [ ] milk\n')
    expect(document.getSelection()!.focusOffset).toBe(3)
  })

  it('an unfocused body shows rendered markup; a click on it opens the plain editable', async () => {
    const { store, ids } = await seeded()
    store.dispatch({ type: 'setBody', id: ids.B, body: 'a *b* [[https://x.example][x]]' })
    const { container } = renderApp(store)
    const row = container.querySelector<HTMLElement>(`[data-node-id="${ids.B}"]`)!
    const view = row.querySelector<HTMLElement>('[data-body-view]')!
    expect(row.querySelector('[data-field="body"]')).toBeNull()
    expect(view.querySelector('.md-bold')).toHaveTextContent('*b*')
    expect(view.querySelector('a.md-link')).toHaveAttribute('href', 'https://x.example')

    fireEvent.mouseDown(view.querySelector('.md-bold')!)
    const body = row.querySelector<HTMLElement>('[data-field="body"]')!
    expect(document.activeElement).toBe(body)
    expect(body.textContent).toBe('a *b* [[https://x.example][x]]')
    expect(row.querySelector('[data-body-view]')).toBeNull()
  })

  it('an empty tree renders one empty row with the caret in it', async () => {
    const store = await Store.boot(null)
    const { container } = renderApp(store)
    expect(store.tree.nodes.size).toBe(1)
    const [node] = store.tree.children(null)
    expect(rows(container)).toEqual([['', 0, '0rem']])
    expect(document.activeElement).toBe(titleOf(container, node.id))
    expect(store.focus).toEqual({ id: node.id, field: 'title', offset: 0 })
  })

  it('focus leaving the rows (to the page) clears store.focus a frame later', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'title', offset: 0 }))
    expect(document.activeElement).toBe(titleOf(container, ids.B))
    act(() => titleOf(container, ids.B).blur())
    expect(store.focus).not.toBeNull() // deferred: a keyed move may still put it back
    await nextFrame()
    expect(store.focus).toBeNull()
  })

  it('focus moving to a breadcrumb link clears store.focus', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store, `/n/${ids.A}`)
    act(() => store.setFocus({ id: ids.A1, field: 'title', offset: 0 }))
    act(() => within(container.querySelector('nav')!).getByRole('link', { name: 'Home' }).focus())
    await nextFrame()
    expect(store.focus).toBeNull()
  })

  it('a move that re-renders the focused row keeps store.focus and the caret', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'title', offset: 1 }))
    act(() => {
      fireEvent.keyDown(titleOf(container, ids.B), { key: 'ArrowUp', code: 'ArrowUp', altKey: true })
    })
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['B', 'A'])
    await nextFrame()
    expect(store.focus).toMatchObject({ id: ids.B, field: 'title' })
    expect(document.activeElement).toBe(titleOf(container, ids.B))
  })

  it('focus moving from one row to another keeps store.focus on the new row', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'title', offset: 0 }))
    act(() => titleOf(container, ids.A).focus())
    await nextFrame()
    expect(store.focus).toMatchObject({ id: ids.A, field: 'title' })
  })

  it('shows a non-blocking notice when storage is unavailable', async () => {
    const { store } = await seeded()
    renderApp(store)
    expect(screen.getByText('Storage unavailable; edits stay in memory for this session.')).toBeTruthy()
  })
})

describe('Outline task rows', () => {
  it('a TODO row shows the state chip; clicking it cycles the state to DONE', async () => {
    const { store, ids } = await seeded()
    store.dispatch({ type: 'setTodo', id: ids.A1, todo: 'TODO' })
    const { container } = renderApp(store)
    const row = container.querySelector<HTMLElement>(`[data-node-id="${ids.A1}"]`)!
    expect(row.dataset.todo).toBe('TODO')
    const chip = within(row).getByRole('button', { name: 'State: TODO. Cycle' })
    expect(chip.className).toBe('chip chip--todo')
    // The chip sits between the bullet and the title.
    const line = row.querySelector('.row-line')!
    expect([...line.children].map((el) => el.className)).toEqual(['fold', 'bullet', 'chip chip--todo', 'row-title'])
    fireEvent.click(chip)
    expect(row.dataset.todo).toBe('DONE')
    expect(row.classList.contains('row--done')).toBe(true)
    expect(within(row).getByRole('button', { name: 'State: DONE. Cycle' })).toBeTruthy()
  })

  it('a press on the chip does not move the caret', async () => {
    const { store, ids } = await seeded()
    store.dispatch({ type: 'setTodo', id: ids.B, todo: 'TODO' })
    const { container } = renderApp(store)
    const chip = within(container.querySelector<HTMLElement>(`[data-node-id="${ids.B}"]`)!).getByRole('button', {
      name: 'State: TODO. Cycle',
    })
    expect(fireEvent.pointerDown(chip)).toBe(false)
    expect(fireEvent.mouseDown(chip)).toBe(false)
  })

  it('a prose row has no chip and no data-todo', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    const row = container.querySelector<HTMLElement>(`[data-node-id="${ids.B}"]`)!
    expect(row.querySelector('.chip')).toBeNull()
    expect(row.hasAttribute('data-todo')).toBe(false)
    expect(row.classList.contains('row--done')).toBe(false)
  })

  async function taskRow(density: 'calm' | 'full') {
    localStorage.setItem('organon:density', density)
    const { store, ids } = await seeded()
    store.dispatch({ type: 'setTodo', id: ids.B, todo: 'TODO' })
    store.dispatch({ type: 'setTaskField', id: ids.B, field: 'priority', value: 'B' })
    store.dispatch({ type: 'setTaskField', id: ids.B, field: 'tags', value: ['work'] })
    store.dispatch({ type: 'setTaskField', id: ids.B, field: 'deadline', value: '2026-11-30 Mon' })
    store.dispatch({ type: 'setBody', id: ids.B, body: 'notes' })
    const { container } = renderApp(store)
    localStorage.removeItem('organon:density')
    return container.querySelector<HTMLElement>(`[data-node-id="${ids.B}"]`)!
  }

  it('full: the planning line sits under the title line, before the body; the cookie and tags are on the title line', async () => {
    const row = await taskRow('full')
    expect(document.documentElement.dataset.density).toBe('full')
    expect([...row.children].map((el) => el.className)).toEqual(['row-line', 'task-meta', 'row-body row-body--view'])
    expect([...row.querySelector('.row-line')!.children].map((el) => el.className)).toEqual([
      'bullet',
      'chip chip--todo',
      'meta-priority',
      'row-title',
      'row-tags',
    ])
  })

  it('calm (the default): the planning line joins the title line and a dot marks the hidden metadata', async () => {
    const row = await taskRow('calm')
    expect(document.documentElement.dataset.density).toBe('calm')
    expect([...row.children].map((el) => el.className)).toEqual(['row-line', 'row-body row-body--view'])
    expect([...row.querySelector('.row-line')!.children].map((el) => el.className)).toEqual([
      'bullet',
      'chip chip--todo',
      'meta-priority',
      'row-title',
      'row-tags',
      'task-meta task-meta--inline',
      'row-meta-dot',
    ])
  })

  it('calm: a row whose only hidden metadata is its notes still gets the dot; deleting the note takes it away', async () => {
    localStorage.setItem('organon:density', 'calm')
    const { store, ids } = await seeded()
    store.dispatch({ type: 'addLogEntry', id: ids.B, entryId: '01NOTE' })
    store.dispatch({ type: 'setLogText', id: ids.B, entryId: '01NOTE', text: 'called back' })
    store.setFocus(null)
    const { container } = renderApp(store)
    localStorage.removeItem('organon:density')
    const row = () => container.querySelector<HTMLElement>(`[data-node-id="${ids.B}"]`)!
    expect(row().querySelector('.row-meta-dot')).not.toBeNull()
    act(() => store.dispatch({ type: 'deleteLogEntry', id: ids.B, entryId: '01NOTE' }))
    expect(row().querySelector('.row-meta-dot')).toBeNull()
  })
})

describe('Outline teleport', () => {
  it('Opt+Shift+K opens the palette on the row; Escape closes it and puts the caret back at its offset', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 1 }))
    const keydown = fireEvent.keyDown(titleOf(container, ids.A2), { altKey: true, shiftKey: true, code: 'KeyK', key: '˚' })
    expect(keydown).toBe(false)
    await nextFrame()
    expect(store.teleport).toBe(ids.A2)
    const dialog = screen.getByRole('dialog', { name: 'Teleport' })
    expect(dialog.contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(within(dialog).getByRole('searchbox'), { key: 'Escape' })
    await nextFrame()
    expect(store.teleport).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(store.focus).toEqual({ id: ids.A2, field: 'title', offset: 1 })
    expect(document.activeElement).toBe(titleOf(container, ids.A2))
    expect(document.getSelection()!.focusOffset).toBe(1)
  })

  it('Enter moves the row under the picked heading and the caret goes to the row after it', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A1, field: 'title', offset: 0 }))
    fireEvent.keyDown(titleOf(container, ids.A1), { altKey: true, shiftKey: true, code: 'KeyK', key: '˚' })
    await nextFrame()
    const dialog = screen.getByRole('dialog', { name: 'Teleport' })
    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'B' } })
    fireEvent.keyDown(within(dialog).getByRole('searchbox'), { key: 'Enter' })
    await nextFrame()
    expect(store.teleport).toBeNull()
    expect(store.tree.effectiveParent(ids.A1)).toBe(ids.B)
    expect(store.focus).toEqual({ id: ids.A2, field: 'title', offset: 0 })
    expect(document.activeElement).toBe(titleOf(container, ids.A2))
  })

  it('Opt+Enter moves the row like Enter, with no zoom', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A1, field: 'title', offset: 0 }))
    fireEvent.keyDown(titleOf(container, ids.A1), { altKey: true, shiftKey: true, code: 'KeyK', key: '˚' })
    await nextFrame()
    const dialog = screen.getByRole('dialog', { name: 'Teleport' })
    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'B' } })
    fireEvent.keyDown(within(dialog).getByRole('searchbox'), { key: 'Enter', altKey: true })
    await nextFrame()
    expect(store.teleport).toBeNull()
    expect(store.tree.effectiveParent(ids.A1)).toBe(ids.B)
    expect(store.zoomId).toBeNull()
    expect(store.focus).toEqual({ id: ids.A2, field: 'title', offset: 0 })
    expect(document.activeElement).toBe(titleOf(container, ids.A2))
  })

  it('a store write while the palette is open (the typing buffer flushing) leaves focus in the palette', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 1 }))
    fireEvent.keyDown(titleOf(container, ids.A2), { altKey: true, shiftKey: true, code: 'KeyK', key: '˚' })
    await nextFrame()
    const dialog = screen.getByRole('dialog', { name: 'Teleport' })
    expect(dialog.contains(document.activeElement)).toBe(true)
    // The flush writes the tree and a fresh focus for the row.
    act(() => store.dispatch({ type: 'setTitle', id: ids.A2, title: 'A2 typed' }))
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 8 }))
    await nextFrame()
    expect(store.teleport).toBe(ids.A2)
    expect(dialog.contains(document.activeElement)).toBe(true)
    fireEvent.keyDown(within(dialog).getByRole('searchbox'), { key: 'Enter' })
    await nextFrame()
    expect(store.tree.effectiveParent(ids.A2)).toBeNull()
    expect(store.teleport).toBeNull()
  })

  it('zooming out with the palette open closes it', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store, `/n/${ids.A}`)
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 0 }))
    act(() => store.setTeleport(ids.A2))
    await nextFrame()
    expect(screen.getByRole('dialog', { name: 'Teleport' })).not.toBeNull()
    fireEvent.click(within(container.querySelector('nav')!).getByRole('link', { name: 'Home' }))
    await nextFrame()
    expect(store.teleport).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('Outline keys', () => {
  it('the boot-time empty row is not on the undo stack: Cmd+Z keeps it', async () => {
    const store = await Store.boot(null)
    const { container } = renderApp(store)
    const [node] = store.tree.children(null)
    fireEvent.keyDown(titleOf(container, node.id), { key: 'z', metaKey: true })
    expect(store.tree.children(null).map((n) => n.id)).toEqual([node.id])
    expect(store.undo()).toBeNull()
  })

  it('Cmd+Z while the field is focused rewrites its text from the store and keeps the caret there', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'title', offset: 1 }))
    const title = titleOf(container, ids.B)
    title.textContent = 'Bee'
    fireEvent.input(title)
    expect(store.tree.nodes.get(ids.B)!.title).toBe('Bee')

    const keydown = fireEvent.keyDown(title, { key: 'z', metaKey: true })
    expect(keydown).toBe(false) // preventDefault: no native undo on top
    expect(store.tree.nodes.get(ids.B)!.title).toBe('B')
    expect(title.textContent).toBe('B')
    expect(document.activeElement).toBe(title)
    expect(document.getSelection()!.focusOffset).toBe(1)

    fireEvent.keyDown(title, { key: 'z', metaKey: true, shiftKey: true })
    expect(title.textContent).toBe('Bee')
  })

  it('collapsing the parent of the focused row moves the caret to the end of the parent title', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A1a, field: 'title', offset: 0 }))
    fireEvent.click(screen.getByRole('button', { name: 'Collapse A' }))
    expect(store.focus).toEqual({ id: ids.A, field: 'title', offset: 1 })
    expect(document.activeElement).toBe(titleOf(container, ids.A))
  })

  it('Enter mid-title splits, and the split row shows its new text once the caret leaves', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A1, field: 'title', offset: 1 }))
    fireEvent.keyDown(titleOf(container, ids.A1), { key: 'Enter' })
    const [, second] = store.tree.children(ids.A)
    expect(store.tree.nodes.get(ids.A1)!.title).toBe('A')
    expect(second.title).toBe('1')
    expect(document.activeElement).toBe(titleOf(container, second.id))
    expect(titleOf(container, ids.A1).textContent).toBe('A')
  })

  it('Backspace on the only row of the view keeps it', async () => {
    const store = await Store.boot(null)
    const { container } = renderApp(store)
    const [node] = store.tree.children(null)
    fireEvent.keyDown(titleOf(container, node.id), { key: 'Backspace' })
    expect(store.tree.children(null).map((n) => n.id)).toEqual([node.id])
  })

  it('Opt+Enter into a leaf lands the caret in a new empty child, off the undo stack', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'title', offset: 1 }))
    act(() => {
      fireEvent.keyDown(titleOf(container, ids.B), { altKey: true, code: 'Enter', key: 'Enter' })
    })
    expect(screen.getByTestId('location')).toHaveTextContent(`/n/${ids.B}`)
    const kids = store.tree.children(ids.B)
    expect(kids.map((n) => n.title)).toEqual([''])
    expect(store.focus).toEqual({ id: kids[0].id, field: 'title', offset: 0 })
    expect(document.activeElement).toBe(titleOf(container, kids[0].id))
    // The scaffold child is not on the undo stack: Cmd+Z takes the last real edit (seeding B).
    act(() => {
      store.undo()
    })
    expect(store.tree.nodes.get(ids.B)!.deleted_at).not.toBeNull()
  })

  it('zooming into a leaf and back out leaves no empty child behind, and nothing to undo for it', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'title', offset: 1 }))
    act(() => {
      fireEvent.keyDown(titleOf(container, ids.B), { altKey: true, code: 'Enter', key: 'Enter' })
    })
    const [scaffold] = store.tree.children(ids.B)
    expect(scaffold.title).toBe('')
    act(() => {
      fireEvent.keyDown(titleOf(container, scaffold.id), { key: 'Escape' })
    })
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/outline$/)
    expect(store.tree.children(ids.B)).toEqual([])
    // Purged: held, never pushed, so no tombstone either.
    expect(store.tree.nodes.has(scaffold.id)).toBe(false)
    expect(rows(container).map((r) => r[0])).toEqual(['A', 'A1', 'A1a', 'A2', 'B'])
    expect(store.focus).toEqual({ id: ids.B, field: 'title', offset: 1 })
    act(() => {
      store.undo()
    })
    expect(store.tree.nodes.get(ids.B)!.deleted_at).not.toBeNull() // seeding B, not the scaffold
  })

  it('a zoom from a leaf to its parent (same outline, new view) cleans up the scaffold', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store, `/n/${ids.A1a}`)
    const [scaffold] = store.tree.children(ids.A1a)
    expect(scaffold.title).toBe('')
    act(() => {
      fireEvent.click(within(container.querySelector('nav')!).getByRole('link', { name: 'A1' }))
    })
    expect(screen.getByTestId('location')).toHaveTextContent(`/n/${ids.A1}`)
    expect(store.tree.children(ids.A1a)).toEqual([])
    expect(rows(container).map((r) => r[0])).toEqual(['A1a'])
  })

  it('a held scaffold left by a reload inside a leaf zoom is purged when the view is left', async () => {
    const { store, ids } = await seeded()
    store.dispatch({ type: 'createChild', parentId: ids.B }, { history: false, held: true })
    const [stale] = store.tree.children(ids.B)
    store.setFocus(null)
    const { container } = renderApp(store, `/n/${ids.B}`)
    expect(store.tree.children(ids.B).map((n) => n.title)).toEqual([''])
    act(() => {
      fireEvent.click(within(container.querySelector('nav')!).getByRole('link', { name: 'Home' }))
    })
    expect(store.tree.children(ids.B)).toEqual([])
    expect(store.tree.nodes.has(stale.id)).toBe(false)
  })

  it('a pushed scaffold from before held creates, left inside a leaf zoom, is deleted when the view is left', async () => {
    // A persisted empty child under leaf B, as an app kill inside /n/B leaves it.
    const { store, ids } = await seeded()
    store.dispatch({ type: 'createChild', parentId: ids.B }, { history: false })
    const [stale] = store.tree.children(ids.B)
    store.setFocus(null)
    const { container } = renderApp(store, `/n/${ids.B}`)
    // Adopted, so the view still shows one empty row. (StrictMode's mount, cleanup, mount
    // cycle removes the adopted row and makes a fresh scaffold; either way there is one.)
    expect(store.tree.children(ids.B).map((n) => n.title)).toEqual([''])
    act(() => {
      fireEvent.click(within(container.querySelector('nav')!).getByRole('link', { name: 'Home' }))
    })
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/outline$/)
    expect(store.tree.children(ids.B)).toEqual([])
    expect(store.tree.nodes.get(stale.id)!.deleted_at).not.toBeNull()
  })

  it('pagehide inside a leaf zoom removes the unused scaffold before the page goes', async () => {
    const { store, ids } = await seeded()
    renderApp(store, `/n/${ids.B}`)
    const [scaffold] = store.tree.children(ids.B)
    expect(scaffold.title).toBe('')
    act(() => {
      window.dispatchEvent(new Event('pagehide'))
    })
    expect(store.tree.nodes.has(scaffold.id)).toBe(false)
  })

  it('a scaffold row that was typed into stays when the view is left', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'title', offset: 1 }))
    act(() => {
      fireEvent.keyDown(titleOf(container, ids.B), { altKey: true, code: 'Enter', key: 'Enter' })
    })
    const [scaffold] = store.tree.children(ids.B)
    const title = titleOf(container, scaffold.id)
    title.textContent = 'kid'
    fireEvent.input(title)
    act(() => {
      fireEvent.keyDown(title, { key: 'Escape' })
    })
    expect(store.tree.children(ids.B).map((n) => n.title)).toEqual(['kid'])
  })

  it('the sole empty row at the root survives leaving the root', async () => {
    const store = await Store.boot(null)
    const { container } = renderApp(store)
    const [only] = store.tree.children(null)
    act(() => {
      fireEvent.click(within(container).getByRole('button', { name: 'Zoom into untitled' }))
    })
    expect(screen.getByTestId('location')).toHaveTextContent(`/n/${only.id}`)
    expect(store.tree.nodes.get(only.id)!.deleted_at).toBeNull()
  })

  it('a view emptied by undo gets a fresh empty row', async () => {
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'only' })
    const { container } = renderApp(store)
    act(() => {
      store.undo()
    })
    expect(store.tree.children(null).map((n) => n.title)).toEqual([''])
    expect(rows(container)).toEqual([['', 0, '0rem']])
  })

  it('Down from a title goes to its own body when it has one', async () => {
    const { store, ids } = await seeded()
    store.dispatch({ type: 'setBody', id: ids.A2, body: 'notes' })
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 1 }))
    act(() => {
      fireEvent.keyDown(titleOf(container, ids.A2), { key: 'ArrowDown' })
    })
    expect(store.focus).toEqual({ id: ids.A2, field: 'body', offset: 1 })
  })

  it('Opt+. on a row without children changes nothing and keeps the key', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'title', offset: 1 }))
    const before = store.tree
    expect(fireEvent.keyDown(titleOf(container, ids.B), { altKey: true, code: 'Period', key: '≥' })).toBe(false)
    expect(store.tree).toBe(before)
  })

  it('Tab indents from the live caret and Shift+Tab outdents', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'title', offset: 1 }))
    expect(fireEvent.keyDown(titleOf(container, ids.B), { key: 'Tab' })).toBe(false)
    expect(store.tree.nodes.get(ids.B)!.parent_id).toBe(ids.A)
    fireEvent.keyDown(titleOf(container, ids.B), { key: 'Tab', shiftKey: true })
    expect(store.tree.nodes.get(ids.B)!.parent_id).toBeNull()
  })

  it('Tab with nothing to indent under still stays in the outline', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A, field: 'title', offset: 0 }))
    expect(fireEvent.keyDown(titleOf(container, ids.A), { key: 'Tab' })).toBe(false)
    expect(store.tree.nodes.get(ids.A)!.parent_id).toBeNull()
  })

  it('unmapped keys are left to the browser', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'title', offset: 1 }))
    expect(fireEvent.keyDown(titleOf(container, ids.B), { key: 'a' })).toBe(true)
  })

  it('pasting several lines into a title makes a sibling per further non-empty line', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'title', offset: 1 }))
    // jsdom has no execCommand; the browser path is covered in e2e/keys.spec.ts.
    const execCommand = vi.fn(() => true)
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand })
    const pasted = fireEvent.paste(titleOf(container, ids.B), {
      clipboardData: { getData: (type: string) => (type === 'text/plain' ? 'x\ny\n\nz' : '') },
    })
    expect(pasted).toBe(false)
    expect(execCommand).toHaveBeenCalledWith('insertText', false, 'x')
    Reflect.deleteProperty(document, 'execCommand')
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['A', 'B', 'y', 'z'])
    const z = store.tree.children(null)[3]
    expect(store.focus).toEqual({ id: z.id, field: 'title', offset: 1 })
  })
})

/** A pulled op from another device, stamped `ahead` ms from now (a skewed clock can run ahead). */
let remoteSeq = 0
function remoteOp(node_id: string, kind: Op['kind'], extra: Partial<Op> = {}, ahead = 1): Op {
  remoteSeq++
  return { op_id: `ZZREMOTE${String(remoteSeq).padStart(6, '0')}`, device_id: 'other', node_id, kind, ts: Date.now() + ahead, ...extra }
}

describe('Outline and remote changes', () => {
  it('a remote title change on the focused row leaves the DOM alone and shows after blur (Review Focus 3)', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'title', offset: 1 }))
    const title = titleOf(container, ids.B)
    expect(document.activeElement).toBe(title)

    act(() => {
      store.applyRemote([remoteOp(ids.B, 'set', { field: 'title', value: 'from afar' })])
    })
    expect(store.tree.nodes.get(ids.B)!.title).toBe('from afar')
    expect(title.textContent).toBe('B')
    expect(document.activeElement).toBe(title)
    expect(store.focus).toMatchObject({ id: ids.B, field: 'title' })

    act(() => title.blur())
    expect(title.textContent).toBe('from afar')
  })

  it('typing after a remote title change keeps what was typed, even against a clock running ahead (Review Focus 3)', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'title', offset: 1 }))
    const title = titleOf(container, ids.B)

    act(() => {
      store.applyRemote([remoteOp(ids.B, 'set', { field: 'title', value: 'from afar' }, 60_000)])
    })
    title.textContent = 'Bee'
    fireEvent.input(title)
    expect(store.tree.nodes.get(ids.B)!.title).toBe('Bee')

    act(() => title.blur())
    expect(title.textContent).toBe('Bee')
  })

  it('a remote delete of the focused row moves the caret to the end of the previous visible row', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 0 }))
    act(() => {
      store.applyRemote([remoteOp(ids.A2, 'delete')])
    })
    expect(store.focus).toEqual({ id: ids.A1a, field: 'title', offset: 3 })
    expect(document.activeElement).toBe(titleOf(container, ids.A1a))
  })

  it('a remote delete of the row the picker is open on closes it and puts the caret in the previous row', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 0 }))
    act(() => store.setPicker(ids.A2))
    await nextFrame()
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
    act(() => {
      store.applyRemote([remoteOp(ids.A2, 'delete')])
    })
    await nextFrame()
    expect(store.picker).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    // The deleted-focus rule moves the focus; the caret follows it into the DOM.
    expect(store.focus).toEqual({ id: ids.A1a, field: 'title', offset: 3 })
    expect(document.activeElement).toBe(titleOf(container, ids.A1a))
  })

  it('the zoomed node keeps its chip and metadata in the heading; the chip cycles it and right-click opens the picker', async () => {
    const { store, ids } = await seeded()
    store.dispatch({ type: 'setTodo', id: ids.A1, todo: 'TODO' })
    store.dispatch({ type: 'setTaskField', id: ids.A1, field: 'priority', value: 'A' })
    store.dispatch({ type: 'setTaskField', id: ids.A1, field: 'tags', value: ['work'] })
    store.setFocus(null)
    const { container } = renderApp(store, `/n/${ids.A1}`)
    const header = container.querySelector<HTMLElement>('.outline-header')!
    expect(header.dataset.todo).toBe('TODO')
    expect(within(header).getByRole('heading', { level: 1 })).toHaveTextContent('A1')
    expect(header.querySelector('.meta-priority')).toHaveTextContent('A')
    expect(header.querySelector('.row-tags .meta-tag')).toHaveTextContent('work')
    fireEvent.click(within(header).getByRole('button', { name: 'State: TODO. Cycle' }))
    expect(store.tree.nodes.get(ids.A1)!.todo).toBe('DONE')
    expect(header.querySelector('.task-meta')).toHaveTextContent('Closed')
    fireEvent.contextMenu(within(header).getByRole('button', { name: 'State: DONE. Cycle' }))
    await nextFrame()
    expect(store.picker).toBe(ids.A1)
    expect(screen.getByRole('dialog')).not.toBeNull()
  })

  it('leaving the outline with the picker open closes it: coming back shows no picker', async () => {
    const { store, ids } = await seeded()
    renderApp(store)
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 0 }))
    act(() => store.setPicker(ids.A2))
    await nextFrame()
    expect(screen.getByRole('dialog')).not.toBeNull()
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Views' })).getByRole('link', { name: 'Agenda' }))
    expect(screen.getByTestId('location').textContent).toBe('/')
    expect(store.picker).toBeNull()
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Views' })).getByRole('link', { name: 'Outline' }))
    await nextFrame()
    expect(screen.getByTestId('location').textContent).toBe('/outline')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('zooming out with the picker open closes it', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store, `/n/${ids.A}`)
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 0 }))
    act(() => store.setPicker(ids.A2))
    await nextFrame()
    expect(screen.getByRole('dialog')).not.toBeNull()
    fireEvent.click(within(container.querySelector('nav')!).getByRole('link', { name: 'Home' }))
    await nextFrame()
    expect(screen.getByTestId('location').textContent).toBe('/outline')
    expect(store.picker).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a picker set on a node not in the view does not open', async () => {
    const { store, ids } = await seeded()
    renderApp(store, `/n/${ids.A1}`)
    act(() => store.setPicker(ids.B))
    await nextFrame()
    expect(store.picker).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a picker closed by a remote delete, with store.focus unchanged, puts the caret back in the focused field', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A1, field: 'title', offset: 1 }))
    // Open on a row below the focused one: the delete neither moves the
    // focused row nor touches store.focus, so no focus change puts the caret back.
    act(() => store.setPicker(ids.A2))
    await nextFrame()
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
    const focus = store.focus
    act(() => {
      store.applyRemote([remoteOp(ids.A2, 'delete')])
    })
    await nextFrame()
    expect(store.picker).toBeNull()
    expect(store.focus).toBe(focus)
    expect(document.activeElement).toBe(titleOf(container, ids.A1))
  })

  it('a remote delete of the focused row at the top of the view moves the caret to the first row left', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A, field: 'body', offset: 0 }))
    act(() => {
      // A remote deleteNode deletes the whole subtree.
      store.applyRemote([ids.A, ids.A1, ids.A1a, ids.A2].map((id) => remoteOp(id, 'delete')))
    })
    expect(store.focus).toEqual({ id: ids.B, field: 'title', offset: 0 })
    expect(document.activeElement).toBe(titleOf(container, ids.B))
  })

  it("a remote delete of the focused row's ancestor moves the caret to the previous row still showing", async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A1a, field: 'title', offset: 2 }))
    act(() => {
      store.applyRemote([ids.A1, ids.A1a].map((id) => remoteOp(id, 'delete')))
    })
    expect(store.focus).toEqual({ id: ids.A, field: 'title', offset: 1 })
    expect(document.activeElement).toBe(titleOf(container, ids.A))
  })

  it('a remote delete of every row in the view leaves the caret in the fresh scaffold row', async () => {
    const { store, ids } = await seeded()
    renderApp(store, `/n/${ids.A1}`)
    act(() => store.setFocus({ id: ids.A1a, field: 'title', offset: 0 }))
    expect(store.focus).not.toBeNull()
    act(() => {
      store.applyRemote([remoteOp(ids.A1a, 'delete')])
    })
    // The view then gets its scaffold row (and the caret in it), as any emptied view does.
    expect(store.focus?.id).not.toBe(ids.A1a)
    expect(store.tree.nodes.get(store.focus?.id ?? '')?.deleted_at ?? null).toBeNull()
  })

  it('a remote delete of the zoom target while it is open goes home, the caret on its first row', async () => {
    const { store, ids } = await seeded()
    renderApp(store, `/n/${ids.A}`)
    act(() => store.setFocus({ id: ids.A1, field: 'title', offset: 0 }))
    act(() => {
      store.applyRemote([ids.A, ids.A1, ids.A1a, ids.A2].map((id) => remoteOp(id, 'delete')))
    })
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/outline$/)
    // Home with no caret: it lands on the first row, as any arrival does (issue #8).
    expect(store.focus).toEqual({ id: store.tree.children(null)[0].id, field: 'title', offset: 0 })
  })

  it('a remote move of the focused row out of the zoom clears the focus', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store, `/n/${ids.A}`)
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 0 }))
    act(() => {
      store.applyRemote([remoteOp(ids.A2, 'set', { field: 'parent_id', value: ids.B })])
    })
    expect(store.focus).toBeNull()
    expect(container.querySelector(`[data-node-id="${ids.A2}"]`)).toBeNull()
    expect(screen.getByTestId('location')).toHaveTextContent(`/n/${ids.A}`)
  })

  it('a remote move of the focused row within the zoom keeps the focus', async () => {
    const { store, ids } = await seeded()
    renderApp(store, `/n/${ids.A}`)
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 1 }))
    act(() => {
      store.applyRemote([remoteOp(ids.A2, 'set', { field: 'parent_id', value: ids.A1 })])
    })
    expect(store.focus).toEqual({ id: ids.A2, field: 'title', offset: 1 })
  })
})

describe('Outline and remote moves of the focused row', () => {
  it('a remote reorder that moves the focused row keeps the caret in it at the same offset', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A, field: 'title', offset: 0 }))
    const title = titleOf(container, ids.A)
    title.textContent = 'Abc'
    fireEvent.input(title)
    setCaret(title, 2)
    const below = store.tree.nodes.get(ids.B)!.rank + 'V'
    act(() => {
      store.applyRemote([remoteOp(ids.A, 'set', { field: 'rank', value: below })])
    })
    await nextFrame()
    expect(rows(container).map((r) => r[0])).toEqual(['B', 'Abc', 'A1', 'A1a', 'A2'])
    expect(document.activeElement).toBe(titleOf(container, ids.A))
    expect(document.getSelection()!.focusOffset).toBe(2)
    expect(store.focus).toEqual({ id: ids.A, field: 'title', offset: 2 })
  })

  it('a remote reparent of the focused row keeps the caret in it', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 1 }))
    act(() => {
      store.applyRemote([remoteOp(ids.A2, 'set', { field: 'parent_id', value: ids.B })])
    })
    await nextFrame()
    expect(rows(container).map((r) => r[0])).toEqual(['A', 'A1', 'A1a', 'B', 'A2'])
    expect(document.activeElement).toBe(titleOf(container, ids.A2))
    expect(document.getSelection()!.focusOffset).toBe(1)
    expect(store.focus).toMatchObject({ id: ids.A2, field: 'title', offset: 1 })
  })
})

/** Puts a collapsed DOM selection at offset in el's text, as a user click would. */
function setCaret(el: HTMLElement, offset: number) {
  const range = document.createRange()
  range.setStart(el.firstChild ?? el, offset)
  range.collapse(true)
  const sel = document.getSelection()!
  sel.removeAllRanges()
  sel.addRange(range)
}

describe('Outline fold all', () => {
  it('Opt+Shift+. with the caret three levels deep folds all and puts the caret at the end of the top-level ancestor title', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A1a, field: 'title', offset: 2 }))
    const keydown = fireEvent.keyDown(titleOf(container, ids.A1a), { key: '˘', code: 'Period', altKey: true, shiftKey: true })
    expect(keydown).toBe(false)
    expect(store.tree.nodes.get(ids.A)!.collapsed).toBe(true)
    expect(store.tree.nodes.get(ids.A1)!.collapsed).toBe(true)
    expect(store.focus).toEqual({ id: ids.A, field: 'title', offset: 1 })
    expect(document.activeElement).toBe(titleOf(container, ids.A))
    // One undo step opens both again and returns the caret to where it was.
    act(() => void store.undo())
    expect(store.tree.nodes.get(ids.A)!.collapsed).toBe(false)
    expect(store.tree.nodes.get(ids.A1)!.collapsed).toBe(false)
    expect(store.focus).toEqual({ id: ids.A1a, field: 'title', offset: 2 })
  })

  it('Opt+Shift+. from a row unfolds all when all are folded, once', async () => {
    const { store, ids } = await seeded()
    act(() => void store.dispatch({ type: 'foldAll', zoomId: null }))
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.B, field: 'title', offset: 0 }))
    const dispatch = vi.spyOn(store, 'dispatch')
    fireEvent.keyDown(titleOf(container, ids.B), { key: '˘', code: 'Period', altKey: true, shiftKey: true })
    expect(store.tree.nodes.get(ids.A)!.collapsed).toBe(false)
    expect(store.tree.nodes.get(ids.A1)!.collapsed).toBe(false)
    // The row handled it; the shell's global key does not run it a second time.
    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(store.focus).toEqual({ id: ids.B, field: 'title', offset: 0 })
  })

  it('the Views nav button folds all, then unfolds, its label and glyph showing what it will do', async () => {
    const { store, ids } = await seeded()
    renderApp(store)
    const nav = screen.getByRole('navigation', { name: 'Views' })
    const fold = within(nav).getByRole('button', { name: 'Fold all' })
    expect(fold.querySelector('[data-icon]')).toHaveAttribute('data-icon', 'fold-all')
    fireEvent.click(fold)
    expect(store.tree.nodes.get(ids.A)!.collapsed).toBe(true)
    expect(store.tree.nodes.get(ids.A1)!.collapsed).toBe(true)
    const unfold = within(nav).getByRole('button', { name: 'Unfold all' })
    expect(unfold.querySelector('[data-icon]')).toHaveAttribute('data-icon', 'unfold-all')
    fireEvent.click(unfold)
    expect(store.tree.nodes.get(ids.A)!.collapsed).toBe(false)
    expect(store.tree.nodes.get(ids.A1)!.collapsed).toBe(false)
    expect(within(nav).getByRole('button', { name: 'Fold all' })).toBeInTheDocument()
  })

  it('the Views nav button follows a remote fold change', async () => {
    const { store, ids } = await seeded()
    renderApp(store)
    const nav = screen.getByRole('navigation', { name: 'Views' })
    fireEvent.click(within(nav).getByRole('button', { name: 'Fold all' }))
    expect(within(nav).getByRole('button', { name: 'Unfold all' })).toBeInTheDocument()
    act(() => {
      store.applyRemote([remoteOp(ids.A, 'set', { field: 'collapsed', value: false })])
    })
    expect(within(nav).getByRole('button', { name: 'Fold all' })).toBeInTheDocument()
  })

  it('the Views nav has no fold button off the outline', async () => {
    const { store } = await seeded()
    renderApp(store, '/')
    const nav = screen.getByRole('navigation', { name: 'Views' })
    expect(within(nav).queryByRole('button', { name: /fold all/i })).toBeNull()
  })
})

describe('Outline Opt chords', () => {
  it('Opt+. folds a row with children; Opt+Shift+. folds every open row', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A, field: 'title', offset: 1 }))
    expect(fireEvent.keyDown(titleOf(container, ids.A), { altKey: true, code: 'Period', key: '≥' })).toBe(false)
    expect(store.tree.nodes.get(ids.A)!.collapsed).toBe(true)
    fireEvent.keyDown(titleOf(container, ids.A), { altKey: true, code: 'Period', key: '≥' })
    expect(store.tree.nodes.get(ids.A)!.collapsed).toBe(false)
    fireEvent.keyDown(titleOf(container, ids.A), { altKey: true, shiftKey: true, code: 'Period', key: '˘' })
    expect(store.tree.nodes.get(ids.A)!.collapsed).toBe(true)
    expect(store.tree.nodes.get(ids.A1)!.collapsed).toBe(true)
  })

  it('Opt+K opens the picker', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    act(() => store.setFocus({ id: ids.A2, field: 'title', offset: 1 }))
    fireEvent.keyDown(titleOf(container, ids.A2), { altKey: true, code: 'KeyK', key: '˚' })
    await nextFrame()
    expect(screen.queryByRole('dialog')).not.toBeNull()
  })
})
