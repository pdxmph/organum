import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import App from '@/App'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import * as actions from './editorActions'
import { LONG_PRESS_MS, MobileToolbar } from './MobileToolbar'

vi.mock('./editorActions', async (importOriginal) => {
  const real = await importOriginal<typeof actions>()
  const spy = <K extends keyof typeof real>(k: K) => vi.fn(real[k])
  return {
    ...real,
    indent: spy('indent'),
    outdent: spy('outdent'),
    moveUp: spy('moveUp'),
    moveDown: spy('moveDown'),
    zoomIn: spy('zoomIn'),
    foldToggle: spy('foldToggle'),
    foldAllToggle: spy('foldAllToggle'),
    undo: spy('undo'),
    done: spy('done'),
    deleteNode: spy('deleteNode'),
    cycleTodo: spy('cycleTodo'),
    chainTodo: spy('chainTodo'),
    openPicker: spy('openPicker'),
    teleport: spy('teleport'),
    addNote: spy('addNote'),
  }
})

/** A matchMedia stand-in whose (pointer: coarse) answer can change. */
function mockPointer(coarse: boolean) {
  const listeners = new Set<() => void>()
  const mql = {
    get matches() {
      return coarse
    },
    media: '(pointer: coarse)',
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  }
  window.matchMedia = vi.fn(() => mql as unknown as MediaQueryList)
  return (next: boolean) => {
    coarse = next
    listeners.forEach((fn) => fn())
  }
}

/** A store holding A (with child A1 when withChild), nothing focused, and the toolbar rendered alone. */
async function setup({ withChild = false } = {}) {
  const store = await Store.boot(null)
  store.dispatch({ type: 'createChild', parentId: null, title: 'A' })
  const id = store.focus!.id
  if (withChild) store.dispatch({ type: 'createChild', parentId: id, title: 'A1' })
  store.setFocus(null)
  render(
    <StoreContext.Provider value={store}>
      <MemoryRouter>
        <MobileToolbar />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  return { store, id }
}

const toolbar = () => screen.queryByRole('toolbar', { name: 'Editing' })
const menu = () => screen.queryByRole('menu', { name: 'More' })

/** Opens More's menu and taps the item with this name. */
function choose(name: string) {
  if (!menu()) fireEvent.click(screen.getByRole('button', { name: 'More' }))
  fireEvent.click(screen.getByRole('menuitem', { name }))
}

const original = window.matchMedia
beforeEach(() => vi.clearAllMocks())
afterEach(() => {
  window.matchMedia = original
})

describe('MobileToolbar', () => {
  it('shows only for a coarse pointer while a row is focused', async () => {
    const setCoarse = mockPointer(true)
    const { store, id } = await setup()
    expect(toolbar()).toBeNull()
    act(() => store.setFocus({ id, field: 'title', offset: 0 }))
    expect(toolbar()).toBeInTheDocument()
    act(() => setCoarse(false))
    expect(toolbar()).toBeNull()
    act(() => setCoarse(true))
    expect(toolbar()).toBeInTheDocument()
    act(() => store.setFocus(null))
    expect(toolbar()).toBeNull()
  })

  it('never shows for a fine pointer', async () => {
    mockPointer(false)
    const { store, id } = await setup()
    act(() => store.setFocus({ id, field: 'title', offset: 0 }))
    expect(toolbar()).toBeNull()
  })

  it.each([
    ['Outdent', 'outdent'],
    ['Indent', 'indent'],
    ['Move up', 'moveUp'],
    ['Move down', 'moveDown'],
    ['Done', 'done'],
    ['TODO', 'cycleTodo'],
  ] as const)('the %s key calls %s with the store and the focus', async (label, action) => {
    mockPointer(true)
    const { store, id } = await setup({ withChild: true })
    const focus = { id, field: 'title' as const, offset: 0 }
    act(() => store.setFocus(focus))
    fireEvent.click(screen.getByRole('button', { name: label }))
    expect(actions[action]).toHaveBeenCalledTimes(1)
    expect(actions[action]).toHaveBeenCalledWith(expect.objectContaining({ store, focus }))
  })

  it.each([
    ['Undo', 'undo'],
    ['Task picker…', 'openPicker'],
    ['Teleport…', 'teleport'],
    ['Add note', 'addNote'],
    ['Fold', 'foldToggle'],
    ['Fold all', 'foldAllToggle'],
    ['Zoom in', 'zoomIn'],
  ] as const)("More's %s calls %s with the store and the focus, and closes the menu", async (name, action) => {
    mockPointer(true)
    const { store, id } = await setup({ withChild: true })
    const focus = { id, field: 'title' as const, offset: 0 }
    act(() => store.setFocus(focus))
    choose(name)
    expect(actions[action]).toHaveBeenCalledTimes(1)
    expect(actions[action]).toHaveBeenCalledWith(expect.objectContaining({ store, focus }))
    expect(menu()).toBeNull()
  })

  it('lists six keys and Done in three groups: level, order, state', async () => {
    mockPointer(true)
    const { store, id } = await setup()
    act(() => store.setFocus({ id, field: 'title', offset: 0 }))
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(['Outdent', 'Indent', 'Move up', 'Move down', 'TODO', 'More', 'Done'])
    const starts = buttons.filter((b) => b.classList.contains('mobile-toolbar__group')).map((b) => b.getAttribute('aria-label'))
    expect(starts).toEqual(['Move up', 'TODO'])
    expect(screen.getByRole('button', { name: 'TODO' })).toHaveTextContent('TODO')
  })

  it('More opens a menu of the rest, in words and in order, and closes again', async () => {
    mockPointer(true)
    const { store, id } = await setup({ withChild: true })
    act(() => store.setFocus({ id, field: 'title', offset: 0 }))
    const more = screen.getByRole('button', { name: 'More' })
    expect(more).toHaveAttribute('aria-haspopup', 'menu')
    expect(more).toHaveAttribute('aria-expanded', 'false')
    expect(menu()).toBeNull()
    fireEvent.click(more)
    expect(more).toHaveAttribute('aria-expanded', 'true')
    const items = screen.getAllByRole('menuitem')
    expect(items.map((i) => i.textContent)).toEqual([
      'Undo',
      'Task picker…',
      'Teleport…',
      'Add note',
      'Fold',
      'Fold all',
      'Zoom in',
      'Delete row and children',
    ])
    const groups = items.filter((i) => i.classList.contains('mobile-toolbar-menu__item--group')).map((i) => i.textContent)
    expect(groups).toEqual(['Task picker…', 'Fold', 'Delete row and children'])
    expect(items.at(-1)).toHaveClass('mobile-toolbar-menu__item--destructive')
    // A second press closes it, and so does a press elsewhere on the page.
    fireEvent.click(more)
    expect(menu()).toBeNull()
    fireEvent.click(more)
    fireEvent.pointerDown(document.body)
    expect(menu()).toBeNull()
    // A key press closes it too.
    fireEvent.click(more)
    fireEvent.click(screen.getByRole('button', { name: 'Indent' }))
    expect(menu()).toBeNull()
  })

  it('More itself runs no action', async () => {
    mockPointer(true)
    const { store, id } = await setup({ withChild: true })
    act(() => store.setFocus({ id, field: 'title', offset: 0 }))
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    for (const fn of Object.values(actions)) if (vi.isMockFunction(fn)) expect(fn).not.toHaveBeenCalled()
  })

  it('Add note adds a note to the row, opens its drawer and puts the caret in it', async () => {
    mockPointer(true)
    const { store, id } = await setup()
    act(() => store.setFocus({ id, field: 'title', offset: 0 }))
    choose('Add note')
    const [entry] = store.tree.nodes.get(id)!.log
    expect(entry).toMatchObject({ text: '', deleted: false })
    expect(store.openDrawers.has(id)).toBe(true)
    expect(store.focus).toEqual({ kind: 'note', id, entryId: entry.id })
  })

  it('TODO cycles the row and Task picker opens the picker on it', async () => {
    mockPointer(true)
    const { store, id } = await setup()
    act(() => store.setFocus({ id, field: 'title', offset: 0 }))
    fireEvent.click(screen.getByRole('button', { name: 'TODO' }))
    expect(store.tree.nodes.get(id)!.todo).toBe('TODO')
    choose('Task picker…')
    expect(store.picker).toBe(id)
  })

  it('Teleport opens the palette on the focused row, even when it is the whole view', async () => {
    mockPointer(true)
    const { store, id } = await setup()
    act(() => store.setFocus({ id, field: 'title', offset: 0 }))
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.getByRole('menuitem', { name: 'Teleport…' })).not.toHaveAttribute('aria-disabled')
    choose('Teleport…')
    expect(store.teleport).toBe(id)
  })

  it('Teleport with the picker open closes the picker: one dialog at a time', async () => {
    mockPointer(true)
    const { store, id } = await setup()
    act(() => store.setFocus({ id, field: 'title', offset: 0 }))
    choose('Task picker…')
    expect(store.picker).toBe(id)
    choose('Teleport…')
    expect(store.picker).toBeNull()
    expect(store.teleport).toBe(id)
  })

  it('holding TODO chains a sibling with the same state instead of cycling', async () => {
    mockPointer(true)
    vi.useFakeTimers()
    try {
      const { store, id } = await setup()
      act(() => store.dispatch({ type: 'setTodo', id, todo: 'TODO' }))
      act(() => store.setFocus({ id, field: 'title', offset: 0 }))
      const button = screen.getByRole('button', { name: 'TODO' })
      fireEvent.pointerDown(button)
      act(() => void vi.advanceTimersByTime(LONG_PRESS_MS))
      fireEvent.pointerUp(button)
      fireEvent.click(button)
      expect(actions.chainTodo).toHaveBeenCalledTimes(1)
      expect(actions.cycleTodo).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('labels Fold by what it will do', async () => {
    mockPointer(true)
    const { store, id } = await setup({ withChild: true })
    act(() => store.setFocus({ id, field: 'title', offset: 0 }))
    choose('Fold')
    expect(store.tree.nodes.get(id)!.collapsed).toBe(true)
    choose('Unfold')
    expect(store.tree.nodes.get(id)!.collapsed).toBe(false)
  })

  it('Fold all folds all, and with nothing open says and does Unfold all; even from a leaf', async () => {
    mockPointer(true)
    const { store, id } = await setup({ withChild: true })
    const [child] = store.tree.children(id)
    act(() => store.setFocus({ id: child.id, field: 'title', offset: 0 }))
    choose('Fold all')
    expect(actions.foldAllToggle).toHaveBeenCalledTimes(1)
    expect(store.tree.nodes.get(id)!.collapsed).toBe(true)
    expect(store.focus).toEqual({ id, field: 'title', offset: 1 })
    choose('Unfold all')
    expect(actions.foldAllToggle).toHaveBeenCalledTimes(2)
    expect(actions.foldToggle).not.toHaveBeenCalled()
    expect(store.tree.nodes.get(id)!.collapsed).toBe(false)
  })

  it('disables Fold on a row without children', async () => {
    mockPointer(true)
    const { store, id } = await setup()
    act(() => store.setFocus({ id, field: 'title', offset: 0 }))
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const fold = screen.getByRole('menuitem', { name: 'Fold' })
    expect(fold).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(fold)
    expect(actions.foldToggle).not.toHaveBeenCalled()
  })

  it('Delete removes the focused row with its children, as one undo step, caret to the row above', async () => {
    mockPointer(true)
    const { store, id } = await setup({ withChild: true })
    let C = ''
    act(() => {
      const A1 = store.tree.children(id)[0].id
      store.dispatch({ type: 'createSibling', afterId: A1, title: 'A2' })
      C = store.dispatch({ type: 'createSibling', afterId: id, title: 'C' })!.focus!.id
      store.setFocus({ id, field: 'title', offset: 1 })
    })
    choose('Delete row and children')
    expect(actions.deleteNode).toHaveBeenCalledWith(expect.objectContaining({ store, focus: { id, field: 'title', offset: 1 } }))
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['C'])
    expect(store.focus).toEqual({ id: C, field: 'title', offset: 0 })
    act(() => {
      store.undo()
    })
    expect(store.tree.visibleRows(null).map((r) => r.node.title)).toEqual(['A', 'A1', 'A2', 'C'])
  })

  it('disables Delete when the row and its children are the whole view', async () => {
    mockPointer(true)
    const { store, id } = await setup({ withChild: true })
    act(() => store.setFocus({ id, field: 'title', offset: 0 }))
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const del = screen.getByRole('menuitem', { name: 'Delete row and children' })
    expect(del).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(del)
    expect(actions.deleteNode).not.toHaveBeenCalled()
    expect(store.tree.nodes.get(id)!.deleted_at).toBeNull()
  })

  it('keeps focus in the row: a press on a button is default-prevented', async () => {
    mockPointer(true)
    const { store, id } = await setup()
    act(() => store.setFocus({ id, field: 'title', offset: 0 }))
    const button = screen.getByRole('button', { name: 'Indent' })
    expect(fireEvent.pointerDown(button)).toBe(false)
    expect(fireEvent.mouseDown(button)).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    const item = screen.getByRole('menuitem', { name: 'Zoom in' })
    expect(fireEvent.pointerDown(item)).toBe(false)
    expect(fireEvent.mouseDown(item)).toBe(false)
  })
})

function LocationProbe() {
  return <div data-testid="location">{useLocation().pathname}</div>
}

describe('MobileToolbar across a zoom', () => {
  // jsdom does no layout: give the scroller a viewport and rows a height so rows render.
  const patched = ['clientHeight', 'offsetHeight'] as const
  const originals = patched.map((key) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, key))
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains('outline-scroll') ? 800 : 0
      },
    })
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 28 })
  })
  afterEach(() => {
    patched.forEach((key, i) => {
      const o = originals[i]
      if (o) Object.defineProperty(HTMLElement.prototype, key, o)
      else Reflect.deleteProperty(HTMLElement.prototype, key)
    })
  })

  it('keeps the outline padded after Zoom in remounts the outline', async () => {
    mockPointer(true)
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'A' })
    const id = store.focus!.id
    store.dispatch({ type: 'createChild', parentId: id, title: 'A1' })
    store.setFocus({ id, field: 'title', offset: 0 })
    // No StrictMode: its re-run of effects after mount would put the variable back and hide the bug.
    render(
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={['/outline']}>
          <App />
          <LocationProbe />
        </MemoryRouter>
      </StoreContext.Provider>,
    )
    const inset = () => document.documentElement.style.getPropertyValue('--mobile-toolbar-inset')
    expect(inset()).toBe('28px')
    fireEvent.click(within(toolbar()!).getByRole('button', { name: 'More' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Zoom in' }))
    expect(screen.getByTestId('location')).toHaveTextContent(`/n/${id}`)
    expect(toolbar()).toBeInTheDocument()
    expect(inset()).toBe('28px')
  })
})
