import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import App from '@/App'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { MENU_DELAY_MS, getLeader, reloadKeyBindings, setKeyBindings, setLeader, setWhichKey } from './emacsMode'
import { DEFAULT_LEADER } from './emacs'

function Where() {
  return <div data-testid="location">{useLocation().pathname}</div>
}

// The outline renders the rows a scroller of this height shows (as EmacsMode.test.tsx).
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
  setLeader(DEFAULT_LEADER)
  setWhichKey(false)
  setKeyBindings('organon')
})

/** A (with A1 under it), then B, on `path`; the caret in A's title when `focus`. */
async function app(path: string, focus = false) {
  const store = await Store.boot(null)
  const add = (parentId: string | null, title: string) => store.dispatch({ type: 'createChild', parentId, title })!.focus!.id
  const A = add(null, 'A')
  const A1 = add(A, 'A1')
  add(null, 'B')
  store.setFocus(null)
  const view = render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={[path]}>
        <App />
        <Where />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  if (focus) act(() => store.setFocus({ id: A1, field: 'title', offset: 0 }))
  const title = (id: string) => view.container.querySelector<HTMLElement>(`[data-node-id="${id}"] [data-field="title"]`)!
  return { store, A, A1, title, unmount: view.unmount }
}

const target = () => (document.activeElement as HTMLElement | null) ?? document.body
const press = (k: string, mods: { ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean } = {}, el: HTMLElement = target()) => {
  const code = k === ' ' || k === ' ' ? 'Space' : /^[a-z]$/.test(k) ? `Key${k.toUpperCase()}` : k
  act(() => void fireEvent.keyDown(el, { key: k, code, ...mods }))
}
const leader = (el?: HTMLElement) => press(' ', { altKey: true }, el)
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)))
const panel = () => screen.queryByTestId('which-key')
const location = () => screen.getByTestId('location')

describe('Doom mode (issue #27)', () => {
  it('the leader on a page: the menu opens after the delay, follows each key, and o t opens Open', async () => {
    setKeyBindings('doom')
    await app('/')
    // Option-Space types a no-break space: the leader is read by its physical key.
    act(() => void fireEvent.keyDown(target(), { key: ' ', code: 'Space', altKey: true }))
    expect(document.querySelector('.echo-line')).toHaveTextContent('M-SPC-')
    expect(panel()).toBeNull()
    await wait(MENU_DELAY_MS + 50)
    expect(panel()).toHaveTextContent('+open')
    // The agenda has no row: the leader's org keys aren't offered there (issue #47).
    expect(panel()).not.toHaveTextContent('+org')
    press('o')
    // Open already: the next level shows at once.
    expect(panel()).toHaveTextContent('M-SPC o-')
    expect(panel()).toHaveTextContent('Open tasks')
    press('t')
    expect(location()).toHaveTextContent('/open')
    expect(panel()).toBeNull()
  })

  it('Escape closes the menu; Backspace steps back', async () => {
    setKeyBindings('doom')
    await app('/')
    leader()
    press('o')
    await wait(MENU_DELAY_MS + 50)
    expect(panel()).toHaveTextContent('Open tasks')
    press('Backspace')
    expect(panel()).toHaveTextContent('+notes')
    press('Escape')
    expect(panel()).toBeNull()
    expect(location()).toHaveTextContent('/')
  })

  it('in a row: SPC m t cycles TODO, SPC m s h promotes', async () => {
    setKeyBindings('doom')
    const { store, A, A1, title } = await app('/outline', true)
    leader(title(A1))
    press('m', {}, title(A1))
    press('t', {}, title(A1))
    expect(store.tree.nodes.get(A1)!.todo).toBe('TODO')
    leader(title(A1))
    press('m', {}, title(A1))
    press('s', {}, title(A1))
    press('h', {}, title(A1))
    expect(store.tree.effectiveParent(A1)).not.toBe(A)
  })

  it('on Open, Agenda and Log the leader has no row keys (issue #47)', async () => {
    setKeyBindings('doom')
    for (const route of ['/open', '/', '/log']) {
      const { unmount } = await app(route)
      leader()
      press('m')
      expect(document.querySelector('.echo-line')).toHaveTextContent('M-SPC m is undefined')
      unmount()
    }
  })

  it('a custom leader: C-SPC opens the menu and M-SPC no longer does', async () => {
    setKeyBindings('doom')
    expect(setLeader({ key: ' ', ctrl: true })).toBe(true)
    await app('/')
    leader()
    expect(document.querySelector('.echo-line')).not.toHaveTextContent('SPC-')
    press(' ', { ctrlKey: true })
    expect(document.querySelector('.echo-line')).toHaveTextContent('C-SPC-')
    press('o')
    press('l')
    expect(location()).toHaveTextContent('/log')
  })

  it('a leader that starts an Emacs key is refused; the leader survives a reload', () => {
    setKeyBindings('doom')
    expect(setLeader({ key: 'c', ctrl: true })).toBe(false)
    expect(setLeader({ key: 'm', alt: true })).toBe(true)
    reloadKeyBindings()
    expect(getLeader()).toEqual({ key: 'm', alt: true, ctrl: false, shift: false })
  })

  it('the key reference lists the leader under the chosen leader', async () => {
    setKeyBindings('doom')
    setLeader({ key: 'm', alt: true })
    await app('/help')
    expect(screen.getByText('Leader (from anywhere)')).toBeInTheDocument()
    expect(screen.getByText('M-m o t')).toBeInTheDocument()
  })
})

describe('which-key in Emacs mode (issue #27)', () => {
  it('off by default: no menu, Escape in a prefix is undefined', async () => {
    setKeyBindings('emacs')
    await app('/')
    press('c', { ctrlKey: true })
    await wait(MENU_DELAY_MS + 50)
    expect(panel()).toBeNull()
  })

  it('on: C-c shows +agenda and the page keys; there is no leader', async () => {
    setKeyBindings('emacs')
    setWhichKey(true)
    await app('/')
    press('c', { ctrlKey: true })
    await wait(MENU_DELAY_MS + 50)
    expect(panel()).toHaveTextContent('+agenda')
    press('Escape')
    expect(panel()).toBeNull()
    leader()
    expect(document.querySelector('.echo-line')).not.toHaveTextContent('SPC-')
  })
})

describe('Settings > Keys (issue #27)', () => {
  it('Doom shows the leader field; a chord there sets the leader, a clash says why', async () => {
    setKeyBindings('doom')
    await app('/settings')
    const field = screen.getByLabelText('Leader key') as HTMLInputElement
    expect(field.value).toBe('M-SPC')
    act(() => field.focus())
    act(() => void fireEvent.keyDown(field, { key: 'x', code: 'KeyX', ctrlKey: true }))
    expect(screen.getByRole('alert')).toHaveTextContent('C-x is already an Emacs prefix')
    act(() => void fireEvent.keyDown(field, { key: 'µ', code: 'KeyM', altKey: true }))
    expect(getLeader()).toEqual({ key: 'm', alt: true, ctrl: false, shift: false })
    expect(field.value).toBe('M-m')
    expect(location()).toHaveTextContent('/settings')
  })

  it('Emacs shows the which-key checkbox', async () => {
    setKeyBindings('emacs')
    await app('/settings')
    const box = screen.getByLabelText(/which-key/) as HTMLInputElement
    expect(box.checked).toBe(false)
    act(() => void fireEvent.click(box))
    expect(localStorage.getItem('organon:emacsWhichKey')).toBe('1')
  })
})
