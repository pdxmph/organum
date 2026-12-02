import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { setCurrentBackend } from '@/store/backend'
import { Storage } from './Storage'

const reload = vi.fn()
vi.stubGlobal('location', { ...window.location, reload })

afterEach(() => {
  reload.mockClear()
  localStorage.clear()
  setCurrentBackend('server')
})

async function show(rows: number) {
  const store = await Store.boot(null)
  for (let i = 0; i < rows; i++) store.dispatch({ type: 'createChild', parentId: null, title: `r${i}` })
  render(
    <StoreContext.Provider value={store}>
      <Storage />
    </StoreContext.Provider>,
  )
  return store
}

describe('Settings > Storage', () => {
  it('offers iCloud', async () => {
    await show(0)
    expect(screen.getByRole('option', { name: /iCloud/ })).toBeTruthy()
  })

  it('switches an empty outline to iCloud without asking', async () => {
    await show(0)
    fireEvent.change(screen.getByLabelText('Storage'), { target: { value: 'icloud' } })
    expect(localStorage.getItem('organon:backend')).toBe('icloud')
    expect(localStorage.getItem('organon:icloudImportFrom')).toBeNull()
    expect(reload).toHaveBeenCalled()
  })

  it('asks before bringing an outline along, and records the merge', async () => {
    await show(2)
    fireEvent.change(screen.getByLabelText('Storage'), { target: { value: 'icloud' } })
    expect(reload).not.toHaveBeenCalled()
    expect(screen.getByRole('group', { name: 'Bring this outline to iCloud' }).textContent).toContain('2 rows')
    fireEvent.click(screen.getByLabelText(/Save a backup first/)) // off, so no download in the test
    fireEvent.click(screen.getByRole('button', { name: 'Turn on iCloud' }))
    await vi.waitFor(() => expect(reload).toHaveBeenCalled())
    expect(localStorage.getItem('organon:backend')).toBe('icloud')
    expect(localStorage.getItem('organon:icloudImportFrom')).toBe('server')
  })

  it('"Use only what\'s in iCloud" brings nothing along', async () => {
    await show(1)
    fireEvent.change(screen.getByLabelText('Storage'), { target: { value: 'icloud' } })
    fireEvent.click(screen.getByLabelText(/Use only what/))
    fireEvent.click(screen.getByLabelText(/Save a backup first/))
    fireEvent.click(screen.getByRole('button', { name: 'Turn on iCloud' }))
    await vi.waitFor(() => expect(reload).toHaveBeenCalled())
    expect(localStorage.getItem('organon:icloudImportFrom')).toBeNull()
  })
})
