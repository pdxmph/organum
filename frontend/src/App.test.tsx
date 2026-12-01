import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import App from '@/App'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'

async function renderApp(path = '/') {
  const store = await Store.boot(null)
  const flush = vi.spyOn(store, 'flush')
  render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  return flush
}

describe('App', () => {
  it('/ renders the agenda', async () => {
    await renderApp('/')
    expect(document.querySelector('main.agenda')).not.toBeNull()
    expect(screen.getByRole('heading', { level: 2, name: /^Today/ })).toBeInTheDocument()
    expect(document.querySelector('.outline')).toBeNull()
  })

  it('/open renders the Open view', async () => {
    await renderApp('/open')
    expect(screen.getByText('No open tasks.')).toBeInTheDocument()
  })

  it('/outline renders the root outline, with the Views nav above it', async () => {
    await renderApp('/outline')
    expect(document.querySelector('.outline')).not.toBeNull()
    expect(document.querySelector('main.agenda')).toBeNull()
    const nav = screen.getByRole('navigation', { name: 'Views' })
    expect(within(nav).getByRole('link', { name: 'Outline' })).toHaveAttribute('aria-current', 'page')
  })

  it('Opt+A / P / L switch views, Opt+H opens the key panel over the view, Escape closes it', async () => {
    await renderApp('/outline')
    const press = (code: string, key: string, mods: Partial<KeyboardEventInit> = {}) =>
      act(() => void fireEvent.keyDown(window, { key, code, altKey: true, ...mods }))
    press('KeyP', 'π')
    expect(screen.getByText('No open tasks.')).toBeInTheDocument()
    press('KeyA', 'å')
    expect(screen.getByRole('heading', { level: 2, name: /^Today/ })).toBeInTheDocument()
    press('KeyL', '¬')
    expect(document.querySelector('.outline')).not.toBeNull()
    // Brackets step through the views in nav order, wrapping.
    press('BracketRight', '’', { shiftKey: true })
    expect(screen.getByRole('heading', { level: 2, name: /^Today/ })).toBeInTheDocument()
    press('BracketLeft', '”', { shiftKey: true })
    expect(document.querySelector('.outline')).not.toBeNull()
    press('BracketLeft', '”', { shiftKey: true })
    expect(screen.getByText('No notes.')).toBeInTheDocument()
    press('BracketLeft', '”', { shiftKey: true })
    expect(screen.getByText('No open tasks.')).toBeInTheDocument()
    press('KeyL', '¬')
    press('KeyH', '˙')
    expect(screen.getByRole('heading', { level: 1, name: 'Keys' })).toBeInTheDocument()
    expect(document.querySelector('aside.help--panel')).not.toBeNull()
    // The view stays under it.
    expect(document.querySelector('.outline')).not.toBeNull()
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }))
    expect(screen.queryByRole('heading', { level: 1, name: 'Keys' })).toBeNull()
    expect(document.querySelector('.outline')).not.toBeNull()
  })

  it('the key panel lists the notes chords', async () => {
    await renderApp('/outline')
    act(() => void fireEvent.keyDown(window, { key: '˙', code: 'KeyH', altKey: true }))
    expect(screen.getByText('Opt+Shift+J')).toBeInTheDocument()
    expect(screen.getByText('Ctrl+Opt+J')).toBeInTheDocument()
  })

  it('off the Mac the key panel says Alt, and says what that key is (issue #33)', async () => {
    Object.defineProperty(navigator, 'platform', { configurable: true, value: 'Win32' })
    try {
      await renderApp('/outline')
      act(() => void fireEvent.keyDown(window, { key: 'h', code: 'KeyH', altKey: true }))
      expect(screen.getByText('Ctrl+Alt+J')).toBeInTheDocument()
      expect(screen.queryByText('Ctrl+Opt+J')).not.toBeInTheDocument()
      expect(screen.getByText(/^Alt is the key Mac keyboards call Option/)).toBeInTheDocument()
      // Searching by the Mac's word still finds it.
      fireEvent.change(screen.getByRole('searchbox', { name: 'Find a key or command' }), { target: { value: 'opt j' } })
      expect(screen.getByText('Ctrl+Alt+J')).toBeInTheDocument()
    } finally {
      Object.defineProperty(navigator, 'platform', { configurable: true, value: 'MacIntel' })
    }
  })

  it('the key panel leaves Escape to a field being typed in, and to a row that handled it', async () => {
    await renderApp('/outline')
    act(() => void fireEvent.keyDown(window, { key: '˙', code: 'KeyH', altKey: true }))
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    act(() => void fireEvent.keyDown(input, { key: 'Escape' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Keys' })).toBeInTheDocument()
    input.remove()
    const handled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    handled.preventDefault()
    act(() => void window.dispatchEvent(handled))
    expect(screen.getByRole('heading', { level: 1, name: 'Keys' })).toBeInTheDocument()
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }))
    expect(screen.queryByRole('heading', { level: 1, name: 'Keys' })).toBeNull()
  })

  it('Opt+H toggles the key panel; Cmd+Shift+H does nothing', async () => {
    await renderApp('/outline')
    act(() => void fireEvent.keyDown(window, { key: '˙', code: 'KeyH', altKey: true }))
    expect(screen.getByRole('heading', { level: 1, name: 'Keys' })).toBeInTheDocument()
    act(() => void fireEvent.keyDown(window, { key: 'h', code: 'KeyH', metaKey: true, shiftKey: true }))
    expect(screen.getByRole('heading', { level: 1, name: 'Keys' })).toBeInTheDocument()
    act(() => void fireEvent.keyDown(window, { key: '˙', code: 'KeyH', altKey: true }))
    expect(screen.queryByRole('heading', { level: 1, name: 'Keys' })).toBeNull()
    expect(document.querySelector('.outline')).not.toBeNull()
  })

  it('under the key panel, Opt+M and Opt+A still work and the panel stays across views', async () => {
    localStorage.removeItem('organon:density')
    await renderApp('/outline')
    act(() => void fireEvent.keyDown(window, { key: '˙', code: 'KeyH', altKey: true }))
    expect(screen.getByRole('heading', { level: 1, name: 'Keys' })).toBeInTheDocument()
    expect(document.documentElement.dataset.density).toBe('calm')
    act(() => void fireEvent.keyDown(window, { key: 'µ', code: 'KeyM', altKey: true }))
    expect(document.documentElement.dataset.density).toBe('full')
    act(() => void fireEvent.keyDown(window, { key: 'å', code: 'KeyA', altKey: true }))
    expect(screen.getByRole('heading', { level: 1, name: 'Keys' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: /^Today/ })).toBeInTheDocument()
    localStorage.removeItem('organon:density')
  })

  describe('the key panel search (issue #24)', () => {
    const openPanel = () => act(() => void fireEvent.keyDown(window, { key: '˙', code: 'KeyH', altKey: true }))
    const search = () => screen.getByRole('searchbox', { name: 'Find a key or command' }) as HTMLInputElement

    it('Opt+H opens the panel with the caret in an empty search', async () => {
      await renderApp('/outline')
      openPanel()
      expect(document.activeElement).toBe(search())
      fireEvent.change(search(), { target: { value: 'teleport' } })
      openPanel()
      openPanel()
      expect(search().value).toBe('')
    })

    it('typing filters the tables; nothing found says so', async () => {
      await renderApp('/outline')
      openPanel()
      fireEvent.change(search(), { target: { value: 'option teleport' } })
      expect(screen.getByText('Opt+Shift+K')).toBeInTheDocument()
      expect(screen.queryByText('Opt+T')).toBeNull()
      expect(screen.queryByRole('heading', { level: 2, name: 'Mouse' })).toBeNull()
      fireEvent.change(search(), { target: { value: 'zzzz' } })
      expect(screen.getByText('No keys match')).toBeInTheDocument()
    })

    it('Escape clears the search, then closes the panel and gives focus back', async () => {
      await renderApp('/outline')
      const before = document.createElement('button')
      document.body.appendChild(before)
      before.focus()
      openPanel()
      fireEvent.change(search(), { target: { value: 'fold' } })
      act(() => void fireEvent.keyDown(search(), { key: 'Escape' }))
      expect(search().value).toBe('')
      expect(screen.getByRole('heading', { level: 1, name: 'Keys' })).toBeInTheDocument()
      act(() => void fireEvent.keyDown(search(), { key: 'Escape' }))
      expect(screen.queryByRole('heading', { level: 1, name: 'Keys' })).toBeNull()
      expect(document.activeElement).toBe(before)
      before.remove()
    })

    it('Opt+H from the search closes the panel', async () => {
      await renderApp('/outline')
      openPanel()
      act(() => void fireEvent.keyDown(search(), { key: '˙', code: 'KeyH', altKey: true }))
      expect(screen.queryByRole('heading', { level: 1, name: 'Keys' })).toBeNull()
    })

    it('on the /help page Escape in the search clears it first, then leaves once', async () => {
      await renderApp('/help')
      expect(document.activeElement).toBe(search())
      fireEvent.change(search(), { target: { value: 'fold' } })
      act(() => void fireEvent.keyDown(search(), { key: 'Escape' }))
      expect(screen.getByRole('heading', { level: 1, name: 'Keys' })).toBeInTheDocument()
      act(() => void fireEvent.keyDown(search(), { key: 'Escape' }))
      expect(screen.queryByRole('heading', { level: 1, name: 'Keys' })).toBeNull()
      expect(screen.getByRole('heading', { level: 2, name: /^Today/ })).toBeInTheDocument()
    })
  })

  it('on the /help page, Opt+H and Escape leave it once, and Opt+H opens no panel there', async () => {
    await renderApp('/help')
    expect(document.querySelector('main.help')).not.toBeNull()
    act(() => void fireEvent.keyDown(window, { key: '˙', code: 'KeyH', altKey: true }))
    expect(screen.queryByRole('heading', { level: 1, name: 'Keys' })).toBeNull()
    expect(document.querySelector('aside.help--panel')).toBeNull()
    expect(screen.getByRole('heading', { level: 2, name: /^Today/ })).toBeInTheDocument()
    cleanup()
    await renderApp('/help')
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }))
    expect(screen.queryByRole('heading', { level: 1, name: 'Keys' })).toBeNull()
    expect(screen.getByRole('heading', { level: 2, name: /^Today/ })).toBeInTheDocument()
  })

  it('Opt+, opens Settings from a view, and Opt+, or Escape there goes back', async () => {
    await renderApp('/outline')
    const comma = () => act(() => void fireEvent.keyDown(window, { key: '≤', code: 'Comma', altKey: true }))
    comma()
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
    comma()
    expect(screen.queryByRole('heading', { level: 1, name: 'Settings' })).toBeNull()
    expect(document.querySelector('.outline')).not.toBeNull()
    comma()
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }))
    expect(screen.queryByRole('heading', { level: 1, name: 'Settings' })).toBeNull()
    expect(document.querySelector('.outline')).not.toBeNull()
  })

  it('the key reference links to Settings, and the panel closes as it goes', async () => {
    await renderApp('/outline')
    act(() => void fireEvent.keyDown(window, { key: '˙', code: 'KeyH', altKey: true }))
    const panel = document.querySelector('aside.help--panel') as HTMLElement
    fireEvent.click(within(panel).getByRole('link', { name: 'Settings' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument()
    expect(document.querySelector('aside.help--panel')).toBeNull()
  })

  it('Settings > Text sets a role\'s font and size on <html>, and Reset clears them', async () => {
    localStorage.removeItem('organon:typography')
    await renderApp('/settings')
    const style = document.documentElement.style
    fireEvent.change(screen.getByRole('combobox', { name: 'Notes font' }), { target: { value: 'serif' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Headings size' }), { target: { value: '24' } })
    expect(style.getPropertyValue('--type-notes-family')).toContain('ui-serif')
    expect(style.getPropertyValue('--type-headings-size')).toBe('24px')
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(style.getPropertyValue('--type-notes-family')).toBe('')
    expect(style.getPropertyValue('--type-headings-size')).toBe('')
    expect(localStorage.getItem('organon:typography')).toBeNull()
  })

  it('Opt+A switches views from a row title, which keeps its text', async () => {
    await renderApp('/outline')
    const input = document.createElement('input')
    input.value = 'kept'
    document.body.appendChild(input)
    input.focus()
    const ev = new KeyboardEvent('keydown', { key: 'å', code: 'KeyA', altKey: true, bubbles: true, cancelable: true })
    act(() => void input.dispatchEvent(ev))
    expect(ev.defaultPrevented).toBe(true)
    expect(screen.getByRole('heading', { level: 2, name: /^Today/ })).toBeInTheDocument()
    expect(input.value).toBe('kept')
    input.remove()
  })

  it('Cmd chords do nothing: the apps bind nothing on Cmd', async () => {
    await renderApp('/outline')
    act(() => void fireEvent.keyDown(window, { key: 'a', metaKey: true, shiftKey: true }))
    act(() => void fireEvent.keyDown(window, { key: '/', metaKey: true }))
    expect(document.querySelector('.outline')).not.toBeNull()
    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull()
  })

  it('Opt+M flips the metadata density and persists it', async () => {
    localStorage.removeItem('organon:density')
    await renderApp('/outline')
    expect(document.documentElement.dataset.density).toBe('calm')
    act(() => void fireEvent.keyDown(window, { key: 'µ', code: 'KeyM', altKey: true }))
    expect(document.documentElement.dataset.density).toBe('full')
    expect(localStorage.getItem('organon:density')).toBe('full')
    localStorage.removeItem('organon:density')
  })

  it('Opt+Shift+H cycles the theme in order, wraps, persists, and types nothing into a row', async () => {
    localStorage.removeItem('organon:theme')
    await renderApp('/outline')
    expect(document.documentElement.dataset.theme).toBeUndefined()
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    const seen: Array<string | undefined> = []
    for (let i = 0; i < 7; i++) {
      const ev = new KeyboardEvent('keydown', { key: '˘', code: 'KeyH', altKey: true, shiftKey: true, bubbles: true, cancelable: true })
      act(() => void input.dispatchEvent(ev))
      expect(ev.defaultPrevented).toBe(true)
      seen.push(document.documentElement.dataset.theme)
    }
    expect(seen).toEqual([
      'monokai-ristretto',
      'things-light',
      'things-dark',
      'things-black',
      'catppuccin-mocha',
      'catppuccin-latte',
      undefined,
    ])
    expect(input.value).toBe('')
    expect(localStorage.getItem('organon:theme')).toBe('paper')
    input.remove()
    localStorage.removeItem('organon:theme')
  })

  it('the settings page has a Theme select that sets the theme', async () => {
    localStorage.removeItem('organon:theme')
    await renderApp('/settings')
    const select = screen.getByRole('combobox', { name: 'Theme' })
    expect([...(select as HTMLSelectElement).options].map((o) => o.text)).toEqual([
      'Paper',
      'Monokai Ristretto',
      'Things Light',
      'Things Dark',
      'Things Black',
      'Catppuccin Mocha',
      'Catppuccin Latte',
    ])
    fireEvent.change(select, { target: { value: 'things-dark' } })
    expect(document.documentElement.dataset.theme).toBe('things-dark')
    expect(localStorage.getItem('organon:theme')).toBe('things-dark')
    expect(screen.getAllByText('Opt+Shift+H').length).toBeGreaterThan(0)
    fireEvent.change(select, { target: { value: 'paper' } })
    expect(document.documentElement.dataset.theme).toBeUndefined()
    localStorage.removeItem('organon:theme')
  })

  it('Opt+Shift+/ opens the search palette and again closes it; the nav button opens it too', async () => {
    await renderApp('/outline')
    act(() => void fireEvent.keyDown(window, { key: '¿', code: 'Slash', altKey: true, shiftKey: true }))
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeInTheDocument()
    act(() => void fireEvent.keyDown(window, { key: '¿', code: 'Slash', altKey: true, shiftKey: true }))
    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeInTheDocument()
  })

  it('Opt+Shift+/ does not open search over the task picker or the teleport palette', async () => {
    const store = await Store.boot(null)
    render(
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={['/outline']}>
          <App />
        </MemoryRouter>
      </StoreContext.Provider>,
    )
    const [row] = store.tree.children(null)
    act(() => store.setFocus({ id: row.id, field: 'title', offset: 0 }))
    for (const open of [() => store.setPicker(row.id), () => store.setTeleport(row.id)]) {
      act(open)
      act(() => void fireEvent.keyDown(window, { key: '¿', code: 'Slash', altKey: true, shiftKey: true }))
      expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull()
    }
    act(() => store.setTeleport(null))
    act(() => void fireEvent.keyDown(window, { key: '¿', code: 'Slash', altKey: true, shiftKey: true }))
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeInTheDocument()
  })

  it('Opt+/ opens Jump only on outline routes and not over the palette/picker/teleport', async () => {
    const store = await Store.boot(null)
    const { unmount } = render(
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>
      </StoreContext.Provider>,
    )
    const optSlash = () => act(() => void fireEvent.keyDown(window, { key: '÷', altKey: true, code: 'Slash' }))
    optSlash()
    expect(screen.queryByRole('dialog', { name: 'Jump' })).toBeNull()
    unmount()
    render(
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={['/outline']}>
          <App />
        </MemoryRouter>
      </StoreContext.Provider>,
    )
    const [row] = store.tree.children(null)
    act(() => store.setFocus({ id: row.id, field: 'title', offset: 0 }))
    for (const open of [() => store.setPicker(row.id), () => store.setTeleport(row.id)]) {
      act(open)
      optSlash()
      expect(screen.queryByRole('dialog', { name: 'Jump' })).toBeNull()
      act(() => {
        store.setPicker(null)
        store.setTeleport(null)
      })
    }
    act(() => void fireEvent.keyDown(window, { key: '¿', code: 'Slash', altKey: true, shiftKey: true }))
    expect(screen.getByRole('dialog', { name: 'Search' })).toBeInTheDocument()
    optSlash()
    expect(screen.queryByRole('dialog', { name: 'Jump' })).toBeNull()
    act(() => void fireEvent.keyDown(window, { key: '¿', code: 'Slash', altKey: true, shiftKey: true }))
    optSlash()
    expect(screen.getByRole('dialog', { name: 'Jump' })).toBeInTheDocument()
  })

  /** The shell over a store holding A with child A1, nothing focused. */
  async function renderFolding(path = '/outline') {
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'A' })
    const A = store.focus!.id
    store.dispatch({ type: 'createChild', parentId: A, title: 'A1' })
    store.setFocus(null)
    render(
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </StoreContext.Provider>,
    )
    // Focus gone from the rows (the outline puts a caret on arrival, issue #8).
    act(() => store.setFocus(null))
    return { store, A }
  }

  const foldKey = (target: Element | Window = window) =>
    act(() => void fireEvent.keyDown(target, { key: '˘', code: 'Period', altKey: true, shiftKey: true }))

  it('Opt+Shift+. toggles fold all with no row focused', async () => {
    const { store, A } = await renderFolding()
    expect(store.focus).toBeNull()
    foldKey()
    expect(store.tree.nodes.get(A)!.collapsed).toBe(true)
    foldKey()
    expect(store.tree.nodes.get(A)!.collapsed).toBe(false)
  })

  it('Opt+Shift+. inside the search palette folds nothing and types nothing', async () => {
    const { store, A } = await renderFolding()
    act(() => void fireEvent.keyDown(window, { key: '¿', code: 'Slash', altKey: true, shiftKey: true }))
    const input = within(screen.getByRole('dialog', { name: 'Search' })).getByRole('searchbox')
    foldKey(input)
    expect(store.tree.nodes.get(A)!.collapsed).toBe(false)
    expect((input as HTMLInputElement).value).toBe('')
  })

  it('Opt+Shift+. folds nothing off the outline, over the picker, or on /help', async () => {
    const off = await renderFolding('/')
    foldKey()
    expect(off.store.tree.nodes.get(off.A)!.collapsed).toBe(false)
    cleanup()
    const help = await renderFolding('/help')
    foldKey()
    expect(help.store.tree.nodes.get(help.A)!.collapsed).toBe(false)
    cleanup()
    const { store, A } = await renderFolding()
    act(() => store.setPicker(A))
    foldKey()
    expect(store.tree.nodes.get(A)!.collapsed).toBe(false)
  })

  describe('the notes panel', () => {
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

    const chord = { key: 'j', code: 'KeyJ', ctrlKey: true, altKey: true }
    const helpShown = () => document.querySelector('aside.help--panel') !== null
    const panelShown = () => document.querySelector('.notes-panel') !== null
    const title = (id: string) =>
      document.querySelector<HTMLElement>(`.outline [data-node-id="${id}"] [data-field="title"]`)!

    it('Opt+H replaces the notes panel with help, and Ctrl+Opt+J replaces help with the panel', async () => {
      const { store, A } = await renderFolding()
      act(() => store.setFocus({ id: A, field: 'title', offset: 0 }))
      act(() => void fireEvent.keyDown(title(A), chord))
      expect(store.notesPanel).toBe(A)
      expect(panelShown()).toBe(true)
      act(() => void fireEvent.keyDown(window, { key: '˙', code: 'KeyH', altKey: true }))
      expect(helpShown()).toBe(true)
      expect(store.notesPanel).toBeNull()
      expect(panelShown()).toBe(false)
      act(() => store.setFocus({ id: A, field: 'title', offset: 0 }))
      act(() => void fireEvent.keyDown(title(A), chord))
      expect(store.notesPanel).toBe(A)
      expect(panelShown()).toBe(true)
      expect(helpShown()).toBe(false)
      // Opt+H again opens help (the shell's state did not go stale).
      act(() => void fireEvent.keyDown(window, { key: '˙', code: 'KeyH', altKey: true }))
      expect(helpShown()).toBe(true)
      expect(panelShown()).toBe(false)
    })

    it('Ctrl+Opt+J with no row focused does nothing', async () => {
      const { store } = await renderFolding()
      expect(store.focus).toBeNull()
      const ev = fireEvent.keyDown(window, chord)
      expect(store.notesPanel).toBeNull()
      expect(store.focus).toBeNull()
      expect(panelShown()).toBe(false)
      expect(helpShown()).toBe(false)
      expect(ev).toBe(true)
    })

    it('Ctrl+Opt+J from outside a row (the close button) closes an open panel', async () => {
      const { store, A } = await renderFolding()
      act(() => store.openNotesPanel(A))
      const close = screen.getByLabelText('Close notes')
      act(() => close.focus())
      act(() => void fireEvent.keyDown(close, chord))
      expect(store.notesPanel).toBeNull()
      expect(store.focus).toEqual({ id: A, field: 'title', offset: 1 })
    })
  })

  it('flushes the store on pagehide', async () => {
    const flush = await renderApp()
    window.dispatchEvent(new Event('pagehide'))
    expect(flush).toHaveBeenCalledTimes(1)
  })

  it('flushes the store when the page becomes hidden, not when it becomes visible', async () => {
    const flush = await renderApp()
    const state = vi.spyOn(document, 'visibilityState', 'get')
    state.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(flush).not.toHaveBeenCalled()
    state.mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(flush).toHaveBeenCalledTimes(1)
    state.mockRestore()
  })
})

describe('the start view (issue #8)', () => {
  it('Settings > Start chooses it', async () => {
    const { readStartView, setStartView } = await import('@/startView')
    await renderApp('/settings')
    fireEvent.change(screen.getByRole('combobox', { name: 'Open on' }), { target: { value: 'log' } })
    expect(readStartView()).toBe('log')
    setStartView('agenda')
  })
})
