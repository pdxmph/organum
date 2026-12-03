import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import App from '@/App'
import type { Op } from '@/model/types'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { LogPage } from './LogPage'

// jsdom does no layout: give the outline's scroll container a viewport and every row a height so rows render.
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

const NEW = '01K00000000000000000000002'
const OLD = '01K00000000000000000000001'
const TOP = '01K00000000000000000000003'

function LocationProbe() {
  return <div data-testid="location">{useLocation().pathname}</div>
}

/** Notes put on node id as a pulled op would. */
function pullNotes(store: Store, id: string, value: Array<{ id: string; at: string; text: string }>) {
  const op: Op = {
    op_id: `01JZZZZZZZZZZZZZZZZZZZZZZ${value[0].id.slice(-1)}`,
    device_id: 'other',
    node_id: id,
    kind: 'set',
    field: 'log',
    value: value.map((e) => ({ ...e, deleted: false })),
    ts: 1,
  }
  store.applyRemote([op])
}

/** `Admin Work` holding `Renew the parking permit` with two notes on two days; top-level `Inbox` with one. */
async function seeded() {
  const store = await Store.boot(null)
  store.dispatch({ type: 'createChild', parentId: null, title: 'Admin Work' })
  const head = store.focus!.id
  store.dispatch({ type: 'createChild', parentId: head, title: 'Renew the parking permit' })
  const task = store.focus!.id
  store.dispatch({ type: 'createSibling', afterId: head, title: 'Inbox' })
  const inbox = store.focus!.id
  store.setFocus(null)
  pullNotes(store, task, [
    { id: NEW, at: '[2026-11-23 Mon 14:02]', text: 'Form needs the *old* plate.' },
    { id: OLD, at: '[2026-11-21 Sat 09:10]', text: 'Called the permit office.' },
  ])
  pullNotes(store, inbox, [{ id: TOP, at: '[2026-11-23 Mon 09:30]', text: 'Sorted.' }])
  return { store, head, task, inbox }
}

function renderLog(store: Store) {
  return render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={['/log']}>
        <Routes>
          <Route path="/log" element={<LogPage />} />
          <Route path="*" element={null} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
}

const itemOf = (container: HTMLElement, entryId: string) =>
  container.querySelector<HTMLElement>(`.agenda-row[data-entry-id="${entryId}"]`)!

describe('LogPage', () => {
  it('shows the Views nav with Log after Open, marked current', async () => {
    const { store } = await seeded()
    renderLog(store)
    const nav = screen.getByRole('navigation', { name: 'Views' })
    expect(within(nav).getAllByRole('link').map((a) => a.textContent || a.getAttribute('aria-label'))).toEqual(['Agenda', 'Open', 'Log', 'Outline', 'Keys', 'Settings'])
    expect(within(nav).getByRole('link', { name: 'Log' })).toHaveAttribute('aria-current', 'page')
  })

  it('renders day headings newest first, each item with time, title, head and text', async () => {
    const { store, task } = await seeded()
    const { container } = renderLog(store)
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings).toEqual(['Mon 23 Nov', 'Sat 21 Nov'])

    const monday = screen.getByRole('heading', { level: 2, name: 'Mon 23 Nov' }).closest('section')!
    const order = [...monday.querySelectorAll<HTMLElement>('.agenda-row')].map((li) => li.dataset.entryId)
    expect(order).toEqual([NEW, TOP])

    const item = itemOf(container, NEW)
    expect(item).toHaveAttribute('data-node-id', task)
    expect(item.querySelector('time')).toHaveTextContent('14:02')
    expect(item.querySelector('.agenda-title')).toHaveTextContent('Renew the parking permit')
    expect(item.querySelector('.agenda-note')).toHaveTextContent('Admin Work')
    const text = item.querySelector('.log-item-text')!
    expect(text).toHaveTextContent('Form needs the *old* plate.')
    expect(text.querySelector('.md-bold')).toHaveTextContent('old')

    // A top-level node has no head to show.
    expect(itemOf(container, TOP).querySelector('.agenda-note')).toBeNull()
  })

  it('says so when there are no notes', async () => {
    const store = await Store.boot(null)
    renderLog(store)
    expect(screen.getByText('No notes.')).toBeInTheDocument()
  })

  it('follows the tree: a note added elsewhere appears', async () => {
    const { store, inbox } = await seeded()
    const { container } = renderLog(store)
    act(() => pullNotes(store, inbox, [{ id: '01K00000000000000000000009', at: '[2026-11-24 Tue 08:00]', text: 'Later.' }]))
    expect(screen.getAllByRole('heading', { level: 2 })[0]).toHaveTextContent('Tue 24 Nov')
    expect(itemOf(container, '01K00000000000000000000009')).not.toBeNull()
  })

  it('tapping the title opens the row in the outline with its drawer open and the note focused', async () => {
    const { store, head, task } = await seeded()
    const { container } = renderLog(store)
    fireEvent.click(itemOf(container, NEW).querySelector('.agenda-title')!)
    expect(screen.getByTestId('location')).toHaveTextContent(`/n/${head}`)
    expect(store.openDrawers.has(task)).toBe(true)
    expect(store.focus).toEqual({ kind: 'note', id: task, entryId: NEW })
  })

  it("tapping a top-level node's title opens it in the whole outline", async () => {
    const { store, inbox } = await seeded()
    const { container } = renderLog(store)
    fireEvent.click(itemOf(container, TOP).querySelector('.agenda-title')!)
    expect(screen.getByTestId('location')).toHaveTextContent('/outline')
    expect(store.openDrawers.has(inbox)).toBe(true)
    expect(store.focus).toEqual({ kind: 'note', id: inbox, entryId: TOP })
  })

  it('in the app, the tapped note takes the caret in its open drawer', async () => {
    const { store, task } = await seeded()
    render(
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={['/log']}>
          <App />
        </MemoryRouter>
      </StoreContext.Provider>,
    )
    const item = document.querySelector<HTMLElement>(`.agenda-row[data-entry-id="${NEW}"]`)!
    await act(async () => {
      fireEvent.click(item.querySelector('.agenda-title')!)
    })
    const row = document.querySelector<HTMLElement>(`.row[data-node-id="${task}"]`)!
    expect(row).not.toBeNull()
    const entries = [...row.querySelectorAll<HTMLElement>('.log-entry')]
    expect(entries).toHaveLength(2)
    const focused = entries.find((e) => e.contains(document.activeElement))
    expect(focused?.querySelector('.log-text')).toHaveTextContent('Form needs the *old* plate.')
  })
})
