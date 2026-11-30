import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { Focus } from '@/model/commands'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { TeleportPalette } from './TeleportPalette'

/** P (with X and Y), Q, R (with R1). */
async function seeded() {
  const store = await Store.boot(null)
  const add = (parentId: string | null, title: string) => {
    store.dispatch({ type: 'createChild', parentId, title })
    return store.focus!.id
  }
  const P = add(null, 'P')
  const X = add(P, 'X')
  const Y = add(P, 'Y')
  const Q = add(null, 'Q')
  const R = add(null, 'R')
  const R1 = add(R, 'R1')
  store.setFocus(null)
  return { store, ids: { P, X, Y, Q, R, R1 } }
}

/** Where the router is, for the zooming Enter. */
let pathname = ''
function LocationProbe() {
  pathname = useLocation().pathname
  return null
}

function open(store: Store, id: string, focus: Focus | null = { id, field: 'title', offset: 0 }) {
  store.setFocus(focus)
  const onClose = vi.fn()
  render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={['/outline']}>
        <TeleportPalette id={id} onClose={onClose} />
        <LocationProbe />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  return onClose
}

const dialog = () => screen.getByRole('dialog', { name: 'Teleport' })
const input = () => within(dialog()).getByRole('searchbox')
const type = (text: string) => fireEvent.change(input(), { target: { value: text } })
const options = () => within(dialog()).queryAllByRole('option')
const titles = () => options().map((o) => o.querySelector('.teleport-title')!.textContent)
const press = (key: string) => fireEvent.keyDown(input(), { key })

describe('TeleportPalette', () => {
  it('focuses the input; an empty query lists Top level, with no level marker', async () => {
    const { store, ids } = await seeded()
    open(store, ids.X)
    expect(screen.getByPlaceholderText('Teleport to…')).toBe(document.activeElement)
    expect(titles()).toEqual(['Top level'])
    expect(options()[0].querySelector('.teleport-level')).toBeNull()
  })

  it('lists headings with their level in stars and the crumb beneath', async () => {
    const { store, ids } = await seeded()
    open(store, ids.X)
    type('r1')
    expect(titles()).toEqual(['R1'])
    const level = within(options()[0]).getByRole('img', { name: 'level 2' })
    expect(level).toHaveClass('teleport-level')
    expect(level.textContent).toBe('**')
    expect(options()[0].querySelector('.search-hit-crumb')).toHaveTextContent('R')
    expect(options()[0].querySelectorAll('mark').length).toBeGreaterThan(0)
  })

  it('drops the heading the row is already the last child of', async () => {
    const { store, ids } = await seeded()
    open(store, ids.Y)
    type('p')
    expect(titles()).not.toContain('P')
  })

  it('keeps the parent when the row is not its last child', async () => {
    const { store, ids } = await seeded()
    open(store, ids.X)
    type('p')
    expect(titles()).toContain('P')
  })

  it('Enter teleports the row; the caret holds its place, on the row after it', async () => {
    const { store, ids } = await seeded()
    const onClose = open(store, ids.X, { id: ids.X, field: 'title', offset: 1 })
    type('q')
    press('Enter')
    expect(store.tree.effectiveParent(ids.X)).toBe(ids.Q)
    expect(store.focus).toEqual({ id: ids.Y, field: 'title', offset: 0 })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(store.zoomId).toBeNull()
    expect(pathname).toBe('/outline')
  })

  it('Opt+Enter is plain Enter: no zoom', async () => {
    const { store, ids } = await seeded()
    open(store, ids.X)
    type('q')
    fireEvent.keyDown(input(), { key: 'Enter', altKey: true })
    expect(store.tree.effectiveParent(ids.X)).toBe(ids.Q)
    expect(pathname).toBe('/outline')
    expect(store.focus).toEqual({ id: ids.Y, field: 'title', offset: 0 })
  })

  it('arrows move the selection; Enter takes the selected one', async () => {
    const { store, ids } = await seeded()
    open(store, ids.X)
    type('r')
    expect(titles()).toEqual(['R', 'R1'])
    press('ArrowDown')
    expect(options()[1]).toHaveAttribute('aria-selected', 'true')
    press('Enter')
    expect(store.tree.effectiveParent(ids.X)).toBe(ids.R1)
  })

  it('a click teleports to that hit', async () => {
    const { store, ids } = await seeded()
    open(store, ids.X)
    type('q')
    fireEvent.click(options()[0])
    expect(store.tree.effectiveParent(ids.X)).toBe(ids.Q)
  })

  it('a row with children and a sibling after it: the caret goes to that sibling, not its first child', async () => {
    const { store, ids } = await seeded()
    // P (X, Y) is followed by Q; P's children go with it.
    open(store, ids.P)
    type('r1')
    press('Enter')
    expect(store.tree.effectiveParent(ids.P)).toBe(ids.R1)
    expect(store.focus).toEqual({ id: ids.Q, field: 'title', offset: 0 })
  })

  it('the last row in the view: the caret goes to the row before it', async () => {
    const { store, ids } = await seeded()
    open(store, ids.R)
    type('q')
    press('Enter')
    expect(store.tree.effectiveParent(ids.R)).toBe(ids.Q)
    // R's child R1 went with it; Q is the row before R.
    expect(store.focus).toEqual({ id: ids.Q, field: 'title', offset: 0 })
  })

  it('no focus when the move empties the view', async () => {
    const { store, ids } = await seeded()
    store.setZoom(ids.R)
    open(store, ids.R1)
    expect(titles()).toEqual(['Top level'])
    press('Enter')
    expect(store.tree.effectiveParent(ids.R1)).toBeNull()
    expect(store.focus).toBeNull()
    expect(store.zoomId).toBe(ids.R)
  })

  it('Escape closes without a move and puts back the focus it opened with', async () => {
    const { store, ids } = await seeded()
    const focus: Focus = { id: ids.X, field: 'body', offset: 3 }
    const onClose = open(store, ids.X, focus)
    act(() => store.setFocus(null))
    type('q')
    press('Escape')
    expect(store.tree.effectiveParent(ids.X)).toBe(ids.P)
    expect(store.focus).toEqual(focus)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a backdrop click closes like Escape', async () => {
    const { store, ids } = await seeded()
    const focus: Focus = { id: ids.X, field: 'title', offset: 1 }
    const onClose = open(store, ids.X, focus)
    act(() => store.setFocus(null))
    fireEvent.mouseDown(document.querySelector('.search-backdrop')!)
    expect(store.focus).toEqual(focus)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('Enter on a hit deleted meanwhile closes without a move', async () => {
    const { store, ids } = await seeded()
    const onClose = open(store, ids.X)
    type('q')
    const dispatch = vi.spyOn(store, 'dispatch')
    // The delete lands between the render that listed Q and the key.
    act(() => {
      store.applyRemote([{ op_id: 'ZZDEL', device_id: 'other', node_id: ids.Q, kind: 'delete', ts: Date.now() + 10_000 }])
      press('Enter')
    })
    expect(store.tree.effectiveParent(ids.X)).toBe(ids.P)
    expect(dispatch).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
