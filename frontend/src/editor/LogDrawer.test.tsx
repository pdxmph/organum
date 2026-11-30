import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import App from '@/App'
import { liveLog } from '@/model/log'
import type { Op } from '@/model/types'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { setCaretOffset } from './caret'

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
async function setup({ notes = false, density = 'full' as 'calm' | 'full' } = {}) {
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
      <MemoryRouter initialEntries={['/outline']}>
        <App />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  return { store, A, B, ...view }
}

const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!
const titleOf = (id: string) => rowOf(id).querySelector<HTMLElement>('[data-field="title"]')!
const drawerLine = (id: string) => rowOf(id).querySelector<HTMLButtonElement>('.log-line')
const entries = (id: string) => [...rowOf(id).querySelectorAll<HTMLElement>('.log-entry')]
const entryText = (entry: HTMLElement) => entry.querySelector<HTMLElement>('.log-text')!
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

describe('LogDrawer', () => {
  it('shows Log · n folded: the entries are not in the DOM', async () => {
    const { A, B } = await setup({ notes: true })
    const line = drawerLine(A)!
    expect(line.textContent).toBe('▸Log · 2')
    expect(line.getAttribute('aria-expanded')).toBe('false')
    expect(entries(A)).toHaveLength(0)
    // A row without notes has no drawer.
    expect(drawerLine(B)).toBeNull()
  })

  it('opens on a click: entries oldest first, stamp as text, then the text with markup', async () => {
    const { A } = await setup({ notes: true })
    fireEvent.click(drawerLine(A)!)
    expect(drawerLine(A)!.getAttribute('aria-expanded')).toBe('true')
    expect(drawerLine(A)!.textContent).toBe('▾Log · 2')
    const [first, second] = entries(A)
    expect(first.querySelector('.log-stamp')!.textContent).toBe('[2026-11-21 Sat 09:10]')
    expect(first.textContent).toContain('Called the *permit* office.')
    expect(first.querySelector('.md-bold')).not.toBeNull()
    expect(second.querySelector('.log-stamp')!.textContent).toBe('[2026-11-23 Mon 14:02]')
    // The stamp is outside the editable text.
    expect(entryText(second).textContent).not.toContain('2026')
    fireEvent.click(drawerLine(A)!)
    expect(entries(A)).toHaveLength(0)
  })

  it('Opt+J on a title adds an entry, opens the drawer and puts the caret in it', async () => {
    const { store, A } = await setup({ notes: true })
    const keydown = addNoteByKey(store, A)
    expect(keydown).toBe(false) // preventDefault: the browser's new window must not open
    expect(live(store, A)).toHaveLength(3)
    expect(drawerLine(A)!.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement?.closest('.log-entry')).not.toBeNull()
    expect(entries(A)).toHaveLength(3)
    const added = live(store, A).find((e) => e.text === '')!
    expect(store.focus).toEqual({ kind: 'note', id: A, entryId: added.id })
    expect(document.activeElement?.closest('[data-entry-id]')?.getAttribute('data-entry-id')).toBe(added.id)
  })

  it('Opt+Shift+J on the title opens and closes the drawer', async () => {
    const { store, A } = await setup({ notes: true })
    act(() => store.setFocus({ id: A, field: 'title', offset: 0 }))
    const chord = { key: 'J', code: 'KeyJ', altKey: true, shiftKey: true }
    expect(fireEvent.keyDown(titleOf(A), chord)).toBe(false)
    expect(drawerLine(A)!.getAttribute('aria-expanded')).toBe('true')
    expect(entries(A)).toHaveLength(2)
    fireEvent.keyDown(titleOf(A), chord)
    expect(drawerLine(A)!.getAttribute('aria-expanded')).toBe('false')
    expect(entries(A)).toHaveLength(0)
  })

  it('Opt+Shift+J from a note settles it and puts the caret on the title', async () => {
    const { store, A } = await setup()
    addNoteByKey(store, A)
    type(document.activeElement as HTMLElement, 'kept')
    fireEvent.keyDown(document.activeElement!, { key: 'J', code: 'KeyJ', altKey: true, shiftKey: true })
    expect(live(store, A).map((e) => e.text)).toEqual(['kept'])
    expect(store.openDrawers.has(A)).toBe(false)
    expect(store.focus).toEqual({ id: A, field: 'title', offset: 1 })
  })

  it('Ctrl+Opt+J from a title opens the panel on the row', async () => {
    const { store, A } = await setup({ notes: true })
    act(() => store.setFocus({ id: A, field: 'title', offset: 0 }))
    expect(fireEvent.keyDown(titleOf(A), { key: 'j', code: 'KeyJ', ctrlKey: true, altKey: true })).toBe(false)
    expect(store.notesPanel).toBe(A)
    expect(store.openDrawers.has(A)).toBe(false)
  })

  it('Ctrl+Opt+J from a drawer note opens the panel', async () => {
    const { store, A } = await setup({ notes: true })
    fireEvent.click(drawerLine(A)!)
    act(() => store.setFocus({ kind: 'note', id: A, entryId: '01K00000000000000000000001' }))
    fireEvent.keyDown(document.activeElement!, { key: 'j', code: 'KeyJ', ctrlKey: true, altKey: true })
    expect(store.notesPanel).toBe(A)
    expect(store.focus).toEqual({ kind: 'note', id: A, entryId: '01K00000000000000000000001' })
    expect(document.activeElement).toBe(
      document.querySelector('.notes-panel [data-entry-id="01K00000000000000000000001"] [data-field="note"]'),
    )
  })

  it("Ctrl+Opt+J from a drawer note on another row re-points the panel, the caret in that note inside it", async () => {
    const { store, A, B } = await setup({ notes: true })
    act(() =>
      store.applyRemote([
        {
          op_id: '01JZZZZZZZZZZZZZZZZZZZZZZY',
          device_id: 'other',
          node_id: B,
          kind: 'set',
          field: 'log',
          value: [{ id: '01K00000000000000000000009', at: '[2026-11-24 Tue 10:00]', text: 'B note.', deleted: false }],
          ts: 2,
        },
      ]),
    )
    act(() => store.openNotesPanel(A))
    act(() => store.toggleDrawer(B))
    act(() => store.setFocus({ kind: 'note', id: B, entryId: '01K00000000000000000000009' }))
    const inDrawer = document.querySelector<HTMLElement>('.outline [data-entry-id="01K00000000000000000000009"] [data-field="note"]')
    expect(document.activeElement).toBe(inDrawer)
    fireEvent.keyDown(inDrawer!, { key: 'j', code: 'KeyJ', ctrlKey: true, altKey: true })
    expect(store.notesPanel).toBe(B)
    expect(store.focus).toEqual({ kind: 'note', id: B, entryId: '01K00000000000000000000009' })
    expect(document.activeElement).toBe(
      document.querySelector('.notes-panel [data-entry-id="01K00000000000000000000009"] [data-field="note"]'),
    )
  })

  it('writes the text on blur', async () => {
    const { store, A } = await setup()
    addNoteByKey(store, A)
    const text = document.activeElement as HTMLElement
    type(text, 'Asked Cody.')
    expect(live(store, A)[0].text).toBe('')
    act(() => titleOf(A).focus())
    expect(live(store, A).map((e) => e.text)).toEqual(['Asked Cody.'])
  })

  it('an entry left empty goes on blur: tombstoned, and undo does not bring it back', async () => {
    const { store, A } = await setup()
    addNoteByKey(store, A)
    act(() => titleOf(A).focus())
    expect(live(store, A)).toHaveLength(0)
    const log = store.tree.nodes.get(A)!.log
    expect(log).toHaveLength(1)
    expect(log[0].deleted).toBe(true)
    act(() => void store.undo())
    expect(live(store, A)).toHaveLength(0)
  })

  it('Backspace in an empty entry deletes it', async () => {
    const { store, A } = await setup()
    addNoteByKey(store, A)
    fireEvent.keyDown(document.activeElement!, { key: 'Backspace' })
    expect(live(store, A)).toHaveLength(0)
    expect(document.activeElement).toBe(titleOf(A))
  })

  it('Backspace in a note emptied of its text deletes it, and one undo brings it back', async () => {
    const { store, A } = await setup({ notes: true })
    fireEvent.click(drawerLine(A)!)
    // A press on a note's rendered text puts the caret in it.
    fireEvent.mouseDown(entryText(entries(A)[1]))
    const text = document.activeElement as HTMLElement
    expect(text).toBe(entryText(entries(A)[1]))
    expect(text.dataset.field).toBe('note')
    type(text, '')
    fireEvent.keyDown(text, { key: 'Backspace' })
    expect(live(store, A).map((e) => e.text)).toEqual(['Called the *permit* office.'])
    act(() => void store.undo())
    expect(live(store, A).map((e) => e.text)).toEqual(['Called the *permit* office.', 'Form needs the old plate.'])
  })

  it('Enter puts a line break in the note, not a new note', async () => {
    const { store, A } = await setup()
    addNoteByKey(store, A)
    const text = document.activeElement as HTMLElement
    type(text, 'ab')
    setCaretOffset(text, 2)
    fireEvent.keyDown(text, { key: 'Enter' })
    expect(entries(A)).toHaveLength(1)
    act(() => titleOf(A).focus())
    expect(live(store, A).map((e) => e.text)).toEqual(['ab\n'])
  })

  it('× deletes the note; one undo brings it back', async () => {
    const { store, A } = await setup({ notes: true })
    fireEvent.click(drawerLine(A)!)
    fireEvent.click(within(entries(A)[0]).getByRole('button', { name: 'Delete note' }))
    expect(live(store, A).map((e) => e.text)).toEqual(['Form needs the old plate.'])
    expect(drawerLine(A)!.textContent).toBe('▾Log · 1')
    act(() => void store.undo())
    expect(live(store, A)).toHaveLength(2)
  })

  it('Opt+Z in a note takes back what was typed', async () => {
    const { store, A } = await setup({ notes: true })
    fireEvent.click(drawerLine(A)!)
    fireEvent.mouseDown(entryText(entries(A)[0]))
    const text = document.activeElement as HTMLElement
    type(text, 'Called twice.')
    expect(fireEvent.keyDown(text, { altKey: true, code: 'KeyZ', key: 'Ω' })).toBe(false)
    expect(live(store, A)[0].text).toBe('Called the *permit* office.')
    expect(text.textContent).toBe('Called the *permit* office.')
  })

  it('Cmd+Z in a note takes back what was typed, in the store and in the field', async () => {
    const { store, A } = await setup({ notes: true })
    fireEvent.click(drawerLine(A)!)
    fireEvent.mouseDown(entryText(entries(A)[0]))
    const text = document.activeElement as HTMLElement
    type(text, 'Called twice.')
    expect(fireEvent.keyDown(text, { key: 'z', metaKey: true })).toBe(false)
    expect(live(store, A)[0].text).toBe('Called the *permit* office.')
    expect(text.textContent).toBe('Called the *permit* office.')
    act(() => titleOf(A).focus())
    expect(live(store, A)[0].text).toBe('Called the *permit* office.')
  })

  it('the window losing focus keeps the typed text in the field and writes it', async () => {
    const { store, A } = await setup()
    addNoteByKey(store, A)
    const text = document.activeElement as HTMLElement
    type(text, 'abc')
    // A window blur: the field gets blur but stays the active element.
    fireEvent.blur(text)
    expect(document.activeElement).toBe(text)
    expect(text.textContent).toBe('abc')
    expect(live(store, A).map((e) => e.text)).toEqual(['abc'])
    act(() => titleOf(A).focus())
    expect(live(store, A).map((e) => e.text)).toEqual(['abc'])
  })

  it('× on the focused note keeps what was typed: one undo brings it back with its text', async () => {
    const { store, A } = await setup()
    addNoteByKey(store, A)
    type(document.activeElement as HTMLElement, 'typed')
    fireEvent.click(within(entries(A)[0]).getByRole('button', { name: 'Delete note' }))
    expect(live(store, A)).toHaveLength(0)
    act(() => void store.undo())
    expect(live(store, A).map((e) => e.text)).toEqual(['typed'])
  })

  it('undo back onto a note whose drawer was closed opens it and puts the caret in the note', async () => {
    const { store, A } = await setup({ notes: true })
    fireEvent.click(drawerLine(A)!)
    fireEvent.mouseDown(entryText(entries(A)[0]))
    const id = live(store, A)[0].id
    type(document.activeElement as HTMLElement, 'Edited.')
    // The caret leaves the rows (the note is written with the caret still on it), then the drawer closes.
    act(() => (document.activeElement as HTMLElement).blur())
    expect(live(store, A)[0].text).toBe('Edited.')
    act(() => store.setFocus(null))
    fireEvent.click(drawerLine(A)!)
    expect(entries(A)).toHaveLength(0)
    act(() => void store.undo())
    expect(live(store, A)[0].text).toBe('Called the *permit* office.')
    expect(drawerLine(A)!.getAttribute('aria-expanded')).toBe('true')
    expect(store.focus).toMatchObject({ kind: 'note', id: A, entryId: id })
    expect(document.activeElement).toBe(entryText(entries(A)[0]))
  })

  it('Escape puts the caret in the title', async () => {
    const { store, A } = await setup()
    addNoteByKey(store, A)
    type(document.activeElement as HTMLElement, 'kept')
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(document.activeElement).toBe(titleOf(A))
    expect(store.focus).toMatchObject({ id: A, field: 'title' })
    expect(live(store, A).map((e) => e.text)).toEqual(['kept'])
  })

  it('Up and Down move between entries, then out to the title above and the next row below', async () => {
    const { store, A, B } = await setup({ notes: true })
    fireEvent.click(drawerLine(A)!)
    act(() => store.setFocus({ id: A, field: 'title', offset: 0 }))
    fireEvent.keyDown(titleOf(A), { key: 'ArrowDown' })
    expect(document.activeElement).toBe(entryText(entries(A)[0]))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(entryText(entries(A)[1]))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(titleOf(B))
    fireEvent.keyDown(titleOf(B), { key: 'ArrowUp' })
    expect(document.activeElement).toBe(entryText(entries(A)[1]))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(entryText(entries(A)[0]))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(titleOf(A))
  })

  it('an empty entry still focused when the drawer unmounts is removed (Review Focus 4)', async () => {
    const { store, A, unmount } = await setup()
    addNoteByKey(store, A)
    expect(live(store, A)).toHaveLength(1)
    unmount()
    expect(live(store, A)).toHaveLength(0)
  })

  it('a typed entry still focused when the drawer unmounts keeps its text', async () => {
    const { store, A, unmount } = await setup()
    addNoteByKey(store, A)
    type(document.activeElement as HTMLElement, 'half a thought')
    unmount()
    expect(live(store, A).map((e) => e.text)).toEqual(['half a thought'])
  })

  it('Calm hides the drawer line while the row is unfocused and the drawer closed', async () => {
    const { store, A } = await setup({ notes: true, density: 'calm' })
    // Unfocused (the outline puts a caret on arrival, issue #8).
    act(() => store.setFocus(null))
    expect(drawerLine(A)).toBeNull()
    act(() => store.setFocus({ id: A, field: 'title', offset: 0 }))
    expect(drawerLine(A)!.textContent).toBe('▸Log · 2')
    fireEvent.click(drawerLine(A)!)
    act(() => store.setFocus(null))
    expect(drawerLine(A)!.textContent).toBe('▾Log · 2')
  })

  it('Full shows the drawer line unfocused', async () => {
    const { A } = await setup({ notes: true, density: 'full' })
    expect(drawerLine(A)).not.toBeNull()
    expect(screen.getByRole('button', { name: /Log · 2/ })).toBe(drawerLine(A))
  })
})
