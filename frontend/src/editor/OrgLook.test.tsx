import 'fake-indexeddb/auto'
import { toggleWriting } from '@/writing/mode'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import App from '@/App'
import { orgPlanning, orgStars, readLook } from '@/look'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'

// jsdom does no layout: give the scroller a viewport and every row a height so the virtualizer renders rows.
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
afterEach(() => {
  localStorage.removeItem('organon:look')
  localStorage.removeItem('organon:density')
})

/** A, with A1 (with A1a) and A2 under it, then B. */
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
        </MemoryRouter>
      </StoreContext.Provider>
    </StrictMode>,
  )
}

const rowOf = (container: HTMLElement, id: string) => container.querySelector<HTMLElement>(`.outline-page [data-node-id="${id}"]`)!
const starsOf = (row: HTMLElement) => row.querySelector('.bullet--stars')?.textContent

describe('look helpers', () => {
  it('stars: the leading ones and the last, by org level', () => {
    expect(orgStars(1)).toEqual({ lead: '', last: '*' })
    expect(orgStars(3)).toEqual({ lead: '**', last: '*' })
  })

  it('planning: as the org export writes it, deadline first, stamps bracketed', () => {
    expect(orgPlanning({ deadline: '2026-11-30 Mon', scheduled: '2026-11-27 Fri', closed: '2026-11-21 Sat 09:05' })).toEqual([
      'DEADLINE: <2026-11-30 Mon>',
      'SCHEDULED: <2026-11-27 Fri>',
      'CLOSED: [2026-11-21 Sat 09:05]',
    ])
    expect(orgPlanning({ deadline: null, scheduled: null, closed: null })).toEqual([])
  })

  it('Clean by default; a stored value that is not a look is Clean', () => {
    expect(readLook()).toBe('clean')
    localStorage.setItem('organon:look', 'fancy')
    expect(readLook()).toBe('clean')
    localStorage.setItem('organon:look', 'org')
    expect(readLook()).toBe('org')
  })
})

describe('Org look', () => {
  async function taskRow(density: 'calm' | 'full') {
    localStorage.setItem('organon:look', 'org')
    localStorage.setItem('organon:density', density)
    const { store, ids } = await seeded()
    store.dispatch({ type: 'setTodo', id: ids.B, todo: 'TODO' })
    store.dispatch({ type: 'setTaskField', id: ids.B, field: 'priority', value: 'B' })
    store.dispatch({ type: 'setTaskField', id: ids.B, field: 'tags', value: ['work', 'home'] })
    store.dispatch({ type: 'setTaskField', id: ids.B, field: 'deadline', value: '2026-11-30 Mon' })
    store.dispatch({ type: 'setBody', id: ids.B, body: '- [x] one\n- [ ] two' })
    store.setFocus(null)
    const { container } = renderApp(store)
    return rowOf(container, ids.B)
  }

  it('full: stars, the bare keyword, [#B], the title, [1/2] and :work:home:, then the raw planning line', async () => {
    const row = await taskRow('full')
    expect(document.documentElement.dataset.look).toBe('org')
    expect(row.classList.contains('row--org')).toBe(true)
    expect(row.style.paddingLeft).toBe('0px')
    const line = row.querySelector('.row-line')!
    expect([...line.children].map((el) => el.className)).toEqual([
      'bullet bullet--stars',
      'chip chip--todo chip--org',
      'meta-priority',
      'row-title',
      'meta-cookie',
      'row-tags row-tags--org',
    ])
    expect(starsOf(row)).toBe('*')
    expect(line.querySelector('.chip')!.textContent).toBe('TODO')
    expect(line.querySelector('.meta-priority')!.textContent).toBe('[#B]')
    expect(line.querySelector('.meta-cookie')!.textContent).toBe('[1/2]')
    expect(line.querySelector('.row-tags')!.textContent).toBe(':work:home:')
    expect(row.querySelector(':scope > .task-meta--org')!.textContent).toBe('DEADLINE: <2026-11-30 Mon>')
  })

  it('calm: the planning line joins the title line, as in Clean', async () => {
    const row = await taskRow('calm')
    expect(row.querySelector('.row-line > .task-meta--inline.task-meta--org')!.textContent).toBe('DEADLINE: <2026-11-30 Mon>')
    expect(row.querySelector(':scope > .task-meta')).toBeNull()
  })

  it('stars count the heading level in the file, under a zoom too; the zoomed heading has its own', async () => {
    localStorage.setItem('organon:look', 'org')
    const { store, ids } = await seeded()
    const outline = renderApp(store)
    expect(starsOf(rowOf(outline.container, ids.A))).toBe('*')
    expect(starsOf(rowOf(outline.container, ids.A1a))).toBe('***')
    expect(rowOf(outline.container, ids.A1a).querySelector('.stars-lead')!.textContent).toBe('**')
    outline.unmount()
    const zoomed = renderApp(store, `/n/${ids.A}`)
    expect(starsOf(rowOf(zoomed.container, ids.A1))).toBe('**')
    expect(starsOf(rowOf(zoomed.container, ids.A1a))).toBe('***')
    expect(zoomed.container.querySelector('.outline-header .org-stars')!.textContent).toBe('*')
  })

  it('a folded heading has no chevron; it ends in ..., which unfolds it', async () => {
    localStorage.setItem('organon:look', 'org')
    const { store, ids } = await seeded()
    store.dispatch({ type: 'setCollapsed', id: ids.A, collapsed: true })
    const { container } = renderApp(store)
    const row = rowOf(container, ids.A)
    expect(row.querySelector('.fold')).toBeNull()
    const ellipsis = screen.getByRole('button', { name: 'Expand A' })
    expect(ellipsis.textContent).toBe('...')
    fireEvent.click(ellipsis)
    expect(store.tree.stored(ids.A)!.collapsed).toBe(false)
    expect(rowOf(container, ids.A).querySelector('.org-ellipsis')).toBeNull()
  })

  it('clicking the stars zooms in, as the bullet does', async () => {
    localStorage.setItem('organon:look', 'org')
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    fireEvent.click(rowOf(container, ids.A1).querySelector('.bullet--stars')!)
    expect(container.querySelector('.outline-header')?.getAttribute('data-zoom-id')).toBe(ids.A1)
  })

  it('Writing mode stays Clean', async () => {
    localStorage.setItem('organon:look', 'org')
    const { store, ids } = await seeded()
    toggleWriting(store.tree, ids.A)
    const { container } = renderApp(store, `/n/${ids.A}`)
    expect(container.querySelector('.outline--writing')).not.toBeNull()
    expect(container.querySelector('.row--org')).toBeNull()
    expect(container.querySelector('.outline-header .org-stars')).toBeNull()
  })

  it('Opt+Shift+M flips Clean and Org, and the choice is kept on the device', async () => {
    const { store, ids } = await seeded()
    const { container } = renderApp(store)
    expect(document.documentElement.dataset.look).toBe('clean')
    expect(rowOf(container, ids.A).querySelector('.bullet--stars')).toBeNull()
    act(() => {
      fireEvent.keyDown(document.body, { altKey: true, shiftKey: true, code: 'KeyM', key: 'Â' })
    })
    expect(document.documentElement.dataset.look).toBe('org')
    expect(localStorage.getItem('organon:look')).toBe('org')
    expect(starsOf(rowOf(container, ids.A))).toBe('*')
    act(() => {
      fireEvent.keyDown(document.body, { altKey: true, shiftKey: true, code: 'KeyM', key: 'Â' })
    })
    expect(document.documentElement.dataset.look).toBe('clean')
  })
})
