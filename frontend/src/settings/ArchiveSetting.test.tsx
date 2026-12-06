import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { archiveTarget } from '@/model/archive'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { ArchiveSetting } from './ArchiveSetting'

describe('Settings > Archive', () => {
  it('says the first archive makes a heading, then picks another by search', async () => {
    const store = await Store.boot(null)
    const work = store.dispatch({ type: 'createChild', parentId: null, title: 'Work' })!.focus!.id
    store.dispatch({ type: 'createChild', parentId: work, title: 'Old stuff' })
    render(
      <StoreContext.Provider value={store}>
        <ArchiveSetting />
      </StoreContext.Provider>,
    )
    expect(screen.getByText(/a top-level Archive heading/)).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Archive heading' }), { target: { value: 'old' } })
    fireEvent.click(screen.getByRole('button', { name: /Old stuff/ }))
    expect(archiveTarget(store.tree)!.title).toBe('Old stuff')
    expect(screen.getByTestId('archive-target')).toHaveTextContent('Work / Old stuff')
  })

  it('Keep outline structure is on by default; turning it off is stored on the archive heading', async () => {
    const store = await Store.boot(null)
    render(
      <StoreContext.Provider value={store}>
        <ArchiveSetting />
      </StoreContext.Provider>,
    )
    const box = screen.getByRole('checkbox', { name: /Keep outline structure/ })
    expect(box).toBeChecked()
    fireEvent.click(box)
    expect(archiveTarget(store.tree)!.properties.ORGANON_ARCHIVE_STRUCTURE).toBe('flat')
    expect(screen.getByRole('checkbox', { name: /Keep outline structure/ })).not.toBeChecked()
  })
})
