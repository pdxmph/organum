import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import App from '@/App'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { reloadKeyBindings } from '@/editor/emacsMode'
import { reloadStartView } from '@/startView'
import { isOnboarded } from './onboarded'
import { SAMPLE_TITLE } from './sample'

async function renderWelcome() {
  const store = await Store.boot(null)
  render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={['/welcome']}>
        <App />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  return store
}

const next = () => act(() => void fireEvent.click(screen.getByRole('button', { name: 'Next' })))
const pick = (name: RegExp) => act(() => void fireEvent.click(screen.getByRole('radio', { name })))

afterEach(() => {
  localStorage.clear()
  act(() => {
    reloadKeyBindings()
    reloadStartView()
  })
})

describe('Welcome (issue #10)', () => {
  it('sets each choice as it goes, adds the sample and opens it', async () => {
    const store = await renderWelcome()
    expect(screen.getByRole('heading', { name: 'Welcome to Organon' })).toBeInTheDocument()
    next()
    pick(/^Full/)
    expect(document.documentElement.dataset.density).toBe('full')
    next()
    pick(/^Emacs/)
    expect(localStorage.getItem('organon:keys')).toBe('emacs')
    expect(screen.getByRole('link', { name: 'orgreps.puddingtime.net' })).toHaveAttribute('href', 'https://orgreps.puddingtime.net')
    next()
    pick(/^Outline/)
    expect(localStorage.getItem('organon:start-view')).toBe('outline')
    next() // writing
    expect(screen.getByRole('heading', { name: 'Writing mode' })).toBeInTheDocument()
    next() // install (jsdom is not installed)
    expect(screen.getByRole('heading', { name: 'Install it' })).toBeInTheDocument()
    next()
    expect(screen.getByRole('radio', { name: /^Yes/ })).toBeChecked()
    next()
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Start' })))
    expect(isOnboarded()).toBe(true)
    const tour = store.tree.children(null).find((n) => n.title === SAMPLE_TITLE)
    expect(tour).toBeDefined()
    expect(store.zoomId).toBe(tour!.id)
  })

  it('Skip (or Escape) marks it done and adds nothing', async () => {
    const store = await renderWelcome()
    act(() => void fireEvent.keyDown(window, { key: 'Escape' }))
    expect(isOnboarded()).toBe(true)
    expect(store.tree.children(null)).toHaveLength(0)
    expect(document.querySelector('main.agenda')).not.toBeNull()
  })

  it('Settings > Welcome runs it again', async () => {
    const store = await Store.boot(null)
    render(
      <StoreContext.Provider value={store}>
        <MemoryRouter initialEntries={['/settings']}>
          <App />
        </MemoryRouter>
      </StoreContext.Provider>,
    )
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Run the welcome again' })))
    expect(screen.getByRole('heading', { name: 'Welcome to Organon' })).toBeInTheDocument()
  })
})
