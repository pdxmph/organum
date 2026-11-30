import { act, cleanup as cleanupView, fireEvent, render, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { liveLog } from '@/model/log'
import type { Op } from '@/model/types'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'

// jsdom does no layout: give the scroll container a viewport and every row a height so rows render.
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
afterEach(() => localStorage.removeItem('organon:density'))

/** Two notes put on node id as a pulled op would, newest given first so the drawer must sort them. */
function pullNotes(store: Store, id: string) {
  const op: Op = {
    op_id: '01JZZZZZZZZZZZZZZZZZZZZZZZ',
    device_id: 'other',
    node_id: id,
    kind: 'set',
    field: 'log',
    value: [
      { id: '01K00000000000000000000002', at: '[2026-11-23 Mon 14:02]', text: 'Form needs the old plate.', deleted: false },
      { id: '01K00000000000000000000001', at: '[2026-11-21 Sat 09:10]', text: 'Called the *permit* office.', deleted: false },
    ],
    ts: 1,
  }
  store.applyRemote([op])
}

/** A (with two notes when notes is set), then B. Density as given. */
async function setup({ notes = false, density = 'full' as 'calm' | 'full', path = '/outline' } = {}) {
  localStorage.setItem('organon:density', density)
  const store = await Store.boot(null)
  store.dispatch({ type: 'createChild', parentId: null, title: 'A' })
  const A = store.focus!.id
  store.dispatch({ type: 'createSibling', afterId: A, title: 'B' })
  const B = store.focus!.id
  store.setFocus(null)
  if (notes) pullNotes(store, A)
  const view = render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  return { store, A, B, ...view }
}

const rowOf = (id: string) => document.querySelector<HTMLElement>(`.outline [data-node-id="${id}"]`)!
const titleOf = (id: string) => rowOf(id).querySelector<HTMLElement>('[data-field="title"]')!
const drawerLine = (id: string) => rowOf(id).querySelector<HTMLButtonElement>('.log-line')
const entries = (id: string) => [...rowOf(id).querySelectorAll<HTMLElement>('.log-entry')]
const live = (store: Store, id: string) => liveLog(store.tree.nodes.get(id)!)

/** Opt+J on the row's title, with the caret there. */
function addNoteByKey(store: Store, id: string) {
  act(() => store.setFocus({ id, field: 'title', offset: 0 }))
  return fireEvent.keyDown(titleOf(id), { altKey: true, code: 'KeyJ', key: '∆' })
}

function type(el: HTMLElement, text: string) {
  el.textContent = text
  fireEvent.input(el)
}

import { getCaretOffset } from './caret'

const panel = () => document.querySelector<HTMLElement>('.notes-panel')!
const chord = { key: 'j', code: 'KeyJ', ctrlKey: true, altKey: true }
const N2 = '01K00000000000000000000002'
const N1 = '01K00000000000000000000001'
const panelNote = (entryId: string) =>
  panel().querySelector<HTMLElement>(`[data-entry-id="${entryId}"] [data-field="note"]`)!
const frame = () => act(() => new Promise((r) => requestAnimationFrame(() => r(null))))
let seq = 0
const remote = (node_id: string, kind: Op['kind'], extra: Partial<Op> = {}): Op => ({
  op_id: `ZZPANEL${String(++seq).padStart(6, '0')}`,
  device_id: 'other',
  node_id,
  kind,
  ts: Date.now() + 1,
  ...extra,
})

/** A with its two notes in the panel, the caret in the newest (by Ctrl+Opt+J from the title). */
async function popped(opts: { drawer?: boolean } = {}) {
  const ctx = await setup({ notes: true })
  if (opts.drawer) act(() => ctx.store.toggleDrawer(ctx.A))
  act(() => ctx.store.setFocus({ id: ctx.A, field: 'title', offset: 0 }))
  fireEvent.keyDown(titleOf(ctx.A), chord)
  expect(document.activeElement).toBe(panelNote(N2))
  return ctx
}

describe('NotesPanel', () => {
  it('shows the title, the count and every note oldest first', async () => {
    const { store, A } = await setup({ notes: true })
    act(() => store.openNotesPanel(A))
    expect(within(panel()).getByRole('heading').textContent).toBe('A')
    expect(within(panel()).getByText('2 notes')).not.toBeNull()
    const stamps = [...panel().querySelectorAll('.log-stamp')].map((e) => e.textContent)
    expect(stamps).toEqual(['[2026-11-21 Sat 09:10]', '[2026-11-23 Mon 14:02]'])
    expect(panel().getAttribute('data-node-id')).toBe(A)
    expect(within(panel()).getByLabelText('Close notes')).not.toBeNull()
  })

  it("a click on the row's drawer line while the panel shows it closes the panel and leaves the drawer closed", async () => {
    const { store, A } = await setup({ notes: true })
    act(() => store.openNotesPanel(A))
    fireEvent.click(drawerLine(A)!)
    expect(store.notesPanel).toBeNull()
    expect(store.openDrawers.has(A)).toBe(false)
  })

  it("a click on the row's drawer line while the panel shows it closes the panel and leaves the drawer open", async () => {
    const { store, A } = await setup({ notes: true })
    act(() => store.toggleDrawer(A))
    act(() => store.openNotesPanel(A))
    fireEvent.click(drawerLine(A)!)
    expect(store.notesPanel).toBeNull()
    expect(store.openDrawers.has(A)).toBe(true)
  })

  it('an untitled row heads the panel "untitled"', async () => {
    const { store, A } = await setup({ notes: true })
    act(() => void store.dispatch({ type: 'setTitle', id: A, title: '' }))
    act(() => store.openNotesPanel(A))
    expect(within(panel()).getByRole('heading').textContent).toBe('untitled')
  })

  it('says "1 note" for one', async () => {
    const { store, A } = await setup({ notes: true })
    act(() => void store.dispatch({ type: 'deleteLogEntry', id: A, entryId: N2 }))
    act(() => store.openNotesPanel(A))
    expect(within(panel()).getByText('1 note')).not.toBeNull()
  })

  it('says "No notes yet. Opt+J adds one." with none', async () => {
    const { store, A } = await setup()
    act(() => store.openNotesPanel(A))
    expect(within(panel()).getByText('No notes yet. Opt+J adds one.')).not.toBeNull()
    expect(panel().querySelectorAll('.log-entry')).toHaveLength(0)
  })

  it("the row's drawer shows only its line while the panel is open", async () => {
    const { store, A } = await setup({ notes: true })
    act(() => store.toggleDrawer(A))
    expect(document.querySelectorAll('.outline [data-entry-id]')).toHaveLength(2)
    act(() => store.openNotesPanel(A))
    expect(document.querySelectorAll('.outline [data-entry-id]')).toHaveLength(0)
    expect(drawerLine(A)!.textContent).toBe('▾Log · 2')
    expect(panel().querySelectorAll('[data-entry-id]')).toHaveLength(2)
    expect(store.openDrawers.has(A)).toBe(true)
  })

  it('Ctrl+Opt+J from the title puts the caret in the newest note inside the panel', async () => {
    const { store, A } = await setup({ notes: true })
    act(() => store.setFocus({ id: A, field: 'title', offset: 0 }))
    fireEvent.keyDown(titleOf(A), chord)
    const active = document.activeElement as HTMLElement
    expect(active.closest('.notes-panel')).not.toBeNull()
    expect(active.matches(`[data-entry-id="${N2}"] [data-field="note"]`)).toBe(true)
    expect(store.focus).toMatchObject({ kind: 'note', id: A, entryId: N2 })
  })

  it('keeps the focus while the caret is in the panel (the outline blur does not clear it)', async () => {
    const { store, A } = await setup({ notes: true })
    act(() => store.setFocus({ id: A, field: 'title', offset: 0 }))
    fireEvent.keyDown(titleOf(A), chord)
    fireEvent.blur(titleOf(A))
    await new Promise((r) => requestAnimationFrame(() => r(null)))
    expect(store.focus).toMatchObject({ kind: 'note', entryId: N2 })
  })

  it('Opt+J with the panel open adds a note to its row and the caret goes to it in the panel', async () => {
    const { store, A } = await setup()
    act(() => store.openNotesPanel(A))
    addNoteByKey(store, A)
    const added = live(store, A)[0]
    expect(panel().querySelectorAll('.log-entry')).toHaveLength(1)
    const active = document.activeElement as HTMLElement
    expect(active.closest('.notes-panel')).not.toBeNull()
    expect(active.closest('[data-entry-id]')?.getAttribute('data-entry-id')).toBe(added.id)
    expect(store.focus).toEqual({ kind: 'note', id: A, entryId: added.id })
    expect(document.querySelectorAll('.outline [data-entry-id]')).toHaveLength(0)
  })

  it('typing in a panel note and clicking the title keeps the text', async () => {
    const { store, A } = await setup()
    act(() => store.openNotesPanel(A))
    addNoteByKey(store, A)
    type(document.activeElement as HTMLElement, 'Kept in the panel.')
    act(() => titleOf(A).focus())
    expect(live(store, A).map((e) => e.text)).toEqual(['Kept in the panel.'])
  })

  it('closing the panel shows the drawer again as openDrawers says', async () => {
    const { store, A } = await setup({ notes: true })
    act(() => store.toggleDrawer(A))
    act(() => store.openNotesPanel(A))
    expect(entries(A)).toHaveLength(0)
    fireEvent.click(within(panel()).getByLabelText('Close notes'))
    expect(store.notesPanel).toBeNull()
    expect(document.querySelector('.notes-panel')).toBeNull()
    expect(entries(A)).toHaveLength(2)
  })

  it('a placed caret offset in a panel note survives the note taking DOM focus', async () => {
    const { store, A } = await setup({ notes: true })
    act(() => store.openNotesPanel(A))
    act(() => store.setFocus({ kind: 'note', id: A, entryId: N2, offset: 3 }))
    expect(store.focus).toEqual({ kind: 'note', id: A, entryId: N2, offset: 3 })
    expect(getCaretOffset(document.activeElement as HTMLElement)).toBe(3)
  })

  it('Up and Down walk the panel notes and stop at the ends', async () => {
    const { store, A } = await popped()
    const up = fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(up).toBe(false) // handled
    expect(document.activeElement).toBe(panelNote(N1))
    expect(store.focus).toMatchObject({ kind: 'note', id: A, entryId: N1 })
    // The first note's Up stays with the browser: no move, not prevented.
    expect(fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })).toBe(true)
    expect(document.activeElement).toBe(panelNote(N1))
    expect(store.focus).toMatchObject({ kind: 'note', id: A, entryId: N1 })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(panelNote(N2))
    // The last note's Down: not to the row below.
    expect(fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })).toBe(true)
    expect(document.activeElement).toBe(panelNote(N2))
    expect(store.focus).toMatchObject({ kind: 'note', id: A, entryId: N2 })
    expect(store.notesPanel).toBe(A)
  })

  it('Escape closes the panel and lands on the title when the drawer is closed', async () => {
    const { store, A } = await popped()
    type(document.activeElement as HTMLElement, 'Edited in the panel.')
    expect(fireEvent.keyDown(document.activeElement!, { key: 'Escape' })).toBe(false)
    expect(store.notesPanel).toBeNull()
    expect(document.querySelector('.notes-panel')).toBeNull()
    expect(document.activeElement).toBe(titleOf(A))
    expect(store.focus).toEqual({ id: A, field: 'title', offset: 1 })
    expect(live(store, A).map((e) => e.text)).toEqual(['Called the *permit* office.', 'Edited in the panel.'])
    expect(store.openDrawers.has(A)).toBe(false)
  })

  it('Escape lands on the same note when the drawer is open', async () => {
    const { store, A } = await popped({ drawer: true })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(store.notesPanel).toBeNull()
    expect(store.focus).toMatchObject({ kind: 'note', id: A, entryId: N1 })
    const active = document.activeElement as HTMLElement
    expect(active.closest('.outline')).not.toBeNull()
    expect(active.closest('[data-entry-id]')?.getAttribute('data-entry-id')).toBe(N1)
    expect(store.openDrawers.has(A)).toBe(true)
  })

  it('Escape from the close button closes the panel, the caret to the end of the title', async () => {
    const { store, A } = await popped({ drawer: true })
    const close = within(panel()).getByLabelText('Close notes')
    act(() => close.focus())
    act(() => void fireEvent.keyDown(close, { key: 'Escape' }))
    expect(store.notesPanel).toBeNull()
    expect(store.focus).toEqual({ id: A, field: 'title', offset: 1 })
    expect(document.activeElement).toBe(titleOf(A))
  })

  it('Backspace in an empty panel note deletes it and goes to the previous note', async () => {
    const { store, A } = await popped()
    type(document.activeElement as HTMLElement, '')
    expect(fireEvent.keyDown(document.activeElement!, { key: 'Backspace' })).toBe(false)
    expect(live(store, A).map((e) => e.id)).toEqual([N1])
    expect(document.activeElement).toBe(panelNote(N1))
    expect(store.focus).toMatchObject({ kind: 'note', id: A, entryId: N1 })
    type(document.activeElement as HTMLElement, '')
    fireEvent.keyDown(document.activeElement!, { key: 'Backspace' })
    expect(live(store, A)).toHaveLength(0)
    expect(store.notesPanel).toBe(A)
    expect(document.activeElement).toBe(titleOf(A))
    expect(store.openDrawers.has(A)).toBe(false)
  })

  it('Opt+J in a panel note adds a note at the end and leaves openDrawers alone', async () => {
    const { store, A } = await popped()
    fireEvent.keyDown(document.activeElement!, { altKey: true, code: 'KeyJ', key: '∆' })
    const notes = live(store, A)
    expect(notes).toHaveLength(3)
    expect(document.activeElement).toBe(panelNote(notes[2].id))
    expect(store.openDrawers.has(A)).toBe(false)
  })

  it('Ctrl+Opt+J from a panel note closes the panel once', async () => {
    const { store, A } = await popped()
    expect(fireEvent.keyDown(document.activeElement!, chord)).toBe(false)
    expect(store.notesPanel).toBeNull()
    await frame()
    expect(store.notesPanel).toBeNull()
    expect(document.querySelector('.notes-panel')).toBeNull()
    expect(document.activeElement).toBe(titleOf(A))
    expect(store.focus).toEqual({ id: A, field: 'title', offset: 1 })
  })

  it('a pulled delete of the panel row closes the panel and the caret is not on it', async () => {
    const { store, A, B } = await popped()
    act(() => store.applyRemote([remote(A, 'delete')]))
    await frame()
    expect(store.notesPanel).toBeNull()
    expect(document.querySelector('.notes-panel')).toBeNull()
    expect(store.focus?.id).not.toBe(A)
    expect(store.focus).toEqual({ id: B, field: 'title', offset: 0 })
    expect(document.activeElement).toBe(titleOf(B))
  })

  it('a panel note deleted by a pulled op moves the caret to the title', async () => {
    const { store, A } = await popped()
    const log = store.tree.nodes.get(A)!.log.map((e) => (e.id === N2 ? { ...e, deleted: true } : e))
    act(() => store.applyRemote([remote(A, 'set', { field: 'log', value: log })]))
    expect(panel().querySelectorAll('.log-entry')).toHaveLength(1)
    expect(store.notesPanel).toBe(A)
    expect(store.focus).toEqual({ id: A, field: 'title', offset: 1 })
    expect(document.activeElement).toBe(titleOf(A))
  })

  it('a fold hiding the row keeps the panel open, the caret in its note', async () => {
    const { store, A } = await setup()
    act(() => void store.dispatch({ type: 'createChild', parentId: A, title: 'C' }))
    const C = store.focus!.id
    act(() => pullNotes(store, C))
    act(() => store.setFocus({ id: C, field: 'title', offset: 0 }))
    fireEvent.keyDown(rowOf(C).querySelector<HTMLElement>('[data-field="title"]')!, chord)
    expect(document.activeElement).toBe(panelNote(N2))
    act(() => store.applyRemote([remote(A, 'set', { field: 'collapsed', value: true })]))
    await frame()
    expect(rowOf(C)).toBeNull()
    expect(store.notesPanel).toBe(C)
    expect(store.focus).toMatchObject({ kind: 'note', id: C, entryId: N2 })
    expect(document.activeElement).toBe(panelNote(N2))
  })

  it('a panel note on a row outside the zoom still takes the caret, and the outline does not scroll', async () => {
    const { store, A, B } = await setup({ notes: true })
    cleanupView()
    const zoomed = render(
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={[`/n/${B}`]}>
          <App />
        </MemoryRouter>
      </StoreContext.Provider>,
    )
    expect(rowOf(A)).toBeNull()
    act(() => store.openNotesPanel(A))
    const scroller = document.querySelector<HTMLElement>('.outline-scroll')!
    const scrollTo = (scroller.scrollTo = vi.fn())
    act(() => store.setFocus({ kind: 'note', id: A, entryId: N1 }))
    await frame()
    expect(document.activeElement).toBe(panelNote(N1))
    expect(store.focus).toMatchObject({ kind: 'note', id: A, entryId: N1 })
    expect(scrollTo).not.toHaveBeenCalled()
    zoomed.unmount()
  })

  it('leaving the outline route closes the panel', async () => {
    const { store } = await popped()
    type(document.activeElement as HTMLElement, 'Kept on the way out.')
    act(() => void fireEvent.keyDown(window, { key: 'å', code: 'KeyA', altKey: true }))
    expect(document.querySelector('.outline')).toBeNull()
    expect(store.notesPanel).toBeNull()
    expect(document.querySelector('.notes-panel')).toBeNull()
  })
})
