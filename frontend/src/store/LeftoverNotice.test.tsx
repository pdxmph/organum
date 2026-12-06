import 'fake-indexeddb/auto'
import { deleteDB } from 'idb'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openDb } from '@/store/db'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import * as save from '@/files/save'
import { SERVER_DATABASE } from './backend'
import { LeftoverNotice } from './LeftoverNotice'

afterEach(async () => {
  vi.restoreAllMocks()
  localStorage.clear()
  await deleteDB(SERVER_DATABASE)
  await deleteDB('organon-local')
})

async function serverOutline(titles: string[]) {
  const old = await Store.boot(await openDb(SERVER_DATABASE))
  for (const title of titles) old.dispatch({ type: 'createChild', parentId: null, title })
  await old.flush()
}

async function show() {
  const store = await Store.boot(await openDb('organon-local'))
  render(
    <StoreContext.Provider value={store}>
      <LeftoverNotice backend="local" />
    </StoreContext.Provider>,
  )
  return store
}

describe('the leftover server outline notice', () => {
  it('shows nothing without a leftover outline', async () => {
    await show()
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('counts the rows and brings them in', async () => {
    await serverOutline(['Work', 'Home'])
    const store = await show()
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('the outline from the Organon server (2 rows)')
    fireEvent.click(screen.getByRole('button', { name: 'Bring it in' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['Work', 'Home'])
  })

  it('saves the server outline alone as a .org file', async () => {
    await serverOutline(['Work'])
    const download = vi.spyOn(save, 'downloadText').mockImplementation(() => {})
    await show()
    fireEvent.click(await screen.findByRole('button', { name: 'Save .org' }))
    await waitFor(() => expect(download).toHaveBeenCalled())
    expect(download.mock.calls[0][0]).toContain('* Work')
    expect(download.mock.calls[0][1]).toMatch(/^Organon server outline \d{4}-\d{2}-\d{2}\.org$/)
  })

  it('Dismiss hides it for good', async () => {
    await serverOutline(['Work'])
    await show()
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(localStorage.getItem('organon:serverLeftover')).toBe('dismissed')
  })
})
