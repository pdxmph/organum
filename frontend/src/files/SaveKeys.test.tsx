import 'fake-indexeddb/auto'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { orgExport } from '@/model/orgExport'
import { setCurrentBackend } from '@/store/backend'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { SaveKeys, isSaveKey, requestSave } from './SaveKeys'

async function setup() {
  const store = await Store.boot(null)
  store.dispatch({ type: 'createChild', parentId: null, title: 'Existing' })
  render(
    <StoreContext.Provider value={store}>
      <SaveKeys />
    </StoreContext.Provider>,
  )
  return store
}

const cmdS = (shift = false) => fireEvent.keyDown(window, { key: shift ? 'S' : 's', code: 'KeyS', metaKey: true, shiftKey: shift })

describe('SaveKeys (issue #31)', () => {
  let blobs: Blob[]
  let names: string[]
  beforeEach(() => {
    blobs = []
    names = []
    localStorage.removeItem('organon:snapshotNoticeOff')
    URL.createObjectURL = vi.fn((b: Blob) => {
      blobs.push(b)
      return 'blob:x'
    }) as typeof URL.createObjectURL
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download)
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    setCurrentBackend('icloud')
  })

  it('Cmd+S on the local backend saves at once (a download, with no picker)', async () => {
    setCurrentBackend('local')
    const store = await setup()
    await act(async () => void cmdS())
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(names).toEqual([expect.stringMatching(/^organon-\d{4}-\d{2}-\d{2}\.org$/)]))
    expect(await blobs[0].text()).toBe(orgExport(store.tree))
  })

  it('on the iCloud backend the first save says it is a snapshot; Cancel saves nothing', async () => {
    setCurrentBackend('icloud')
    await setup()
    await act(async () => void cmdS())
    expect(screen.getByRole('dialog', { name: 'Save a snapshot' })).toBeTruthy()
    expect(screen.getByText(/The iCloud copy is the live one/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(names).toEqual([])
  })

  it("Save in the notice saves; with Don't show this again, the next save goes straight through", async () => {
    setCurrentBackend('icloud')
    await setup()
    await act(async () => void cmdS(true))
    expect(screen.getByRole('dialog', { name: 'Save As a snapshot' })).toBeTruthy()
    fireEvent.click(screen.getByLabelText("Don't show this again"))
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Save As…' })))
    await waitFor(() => expect(names).toHaveLength(1))
    await act(async () => void cmdS())
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(names).toHaveLength(2))
  })

  it('Escape closes the notice', async () => {
    setCurrentBackend('icloud')
    await setup()
    await act(async () => void cmdS())
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it("Settings' buttons save through the same path", async () => {
    setCurrentBackend('local')
    await setup()
    await act(async () => void requestSave(false))
    await waitFor(() => expect(names).toHaveLength(1))
  })

  it('only Cmd+S and Cmd+Shift+S are the save keys', () => {
    const k = (o: Partial<KeyboardEvent>) => ({ metaKey: false, ctrlKey: false, altKey: false, code: 'KeyS', key: 's', ...o })
    expect(isSaveKey(k({ metaKey: true }))).toBe(true)
    expect(isSaveKey(k({ metaKey: true, key: 'S' }))).toBe(true)
    expect(isSaveKey(k({ ctrlKey: true }))).toBe(false)
    expect(isSaveKey(k({ metaKey: true, altKey: true }))).toBe(false)
    expect(isSaveKey(k({ metaKey: true, code: 'KeyD', key: 'd' }))).toBe(false)
  })
})
