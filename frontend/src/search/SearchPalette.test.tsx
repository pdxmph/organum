import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { SearchPalette } from './SearchPalette'

function Location() {
  return <span data-testid="location">{useLocation().pathname}</span>
}

async function setup() {
  const store = await Store.boot(null)
  store.dispatch({ type: 'createChild', parentId: null, title: 'Project' })
  const project = store.focus!.id
  store.dispatch({ type: 'createChild', parentId: project, title: 'Call the bank' })
  const task = store.focus!.id
  store.dispatch({ type: 'setBody', id: task, body: 'ask about the card' })
  store.dispatch({ type: 'createChild', parentId: null, title: 'Buy milk' })
  store.setFocus(null)
  const onClose = vi.fn()
  render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={['/']}>
        <SearchPalette onClose={onClose} />
        <Routes>
          <Route path="*" element={<Location />} />
        </Routes>
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  return { store, project, task, onClose }
}

const dialog = () => screen.getByRole('dialog', { name: 'Search' })
const type = (text: string) => fireEvent.change(within(dialog()).getByRole('searchbox'), { target: { value: text } })
const options = () => within(dialog()).queryAllByRole('option')

describe('SearchPalette', () => {
  it('focuses the input, searches headings as you type, and shows the crumb', async () => {
    await setup()
    expect(document.activeElement).toBe(within(dialog()).getByRole('searchbox'))
    expect(options()).toHaveLength(0)
    type('bank')
    expect(options().map((o) => o.querySelector('.search-hit-title')!.textContent)).toEqual(['Call the bank'])
    expect(options()[0].querySelector('.search-hit-crumb')).toHaveTextContent('Project')
    expect(options()[0].querySelectorAll('mark')).toHaveLength(1)
  })

  it('Tab flips to everything: a body hit lists under its heading', async () => {
    await setup()
    type('card')
    expect(screen.getByText('No matches.')).toBeInTheDocument()
    fireEvent.keyDown(within(dialog()).getByRole('searchbox'), { key: 'Tab' })
    expect(within(dialog()).getByRole('radio', { name: 'Everything' })).toHaveAttribute('aria-checked', 'true')
    expect(options()).toHaveLength(1)
    expect(options()[0].querySelector('.search-hit-line')).toHaveTextContent('ask about the card')
  })

  it('arrows move the selection; Enter opens the hit in its parent zoom with the caret on it', async () => {
    const { store, project, task, onClose } = await setup()
    type('l')
    expect(options().length).toBeGreaterThan(1)
    const input = within(dialog()).getByRole('searchbox')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(options()[1]).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(options()[0]).toHaveAttribute('aria-selected', 'true')
    const first = options()[0].querySelector('.search-hit-title')!.textContent
    act(() => void fireEvent.keyDown(input, { key: 'Enter' }))
    expect(onClose).toHaveBeenCalled()
    if (first === 'Call the bank') {
      expect(screen.getByTestId('location')).toHaveTextContent(`/n/${project}`)
      expect(store.focus).toEqual({ id: task, field: 'title', offset: 0 })
    } else {
      expect(screen.getByTestId('location')).toHaveTextContent('/outline')
    }
  })

  it('Escape closes', async () => {
    const { onClose } = await setup()
    fireEvent.keyDown(within(dialog()).getByRole('searchbox'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
