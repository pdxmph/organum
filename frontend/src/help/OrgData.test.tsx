import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { orgExport } from '@/model/orgExport'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { OrgData } from './OrgData'

async function setup() {
  const store = await Store.boot(null)
  store.dispatch({ type: 'createChild', parentId: null, title: 'Existing' })
  render(
    <StoreContext.Provider value={store}>
      <OrgData />
    </StoreContext.Provider>,
  )
  return store
}

async function choose(text: string) {
  const input = screen.getByLabelText('Import .org…') as HTMLInputElement
  await act(async () => {
    fireEvent.change(input, { target: { files: [new File([text], 'in.org', { type: 'text/plain' })] } })
  })
}

describe('OrgData', () => {
  let blobs: Blob[]
  beforeEach(() => {
    blobs = []
    URL.createObjectURL = vi.fn((b: Blob) => {
      blobs.push(b)
      return 'blob:x'
    }) as typeof URL.createObjectURL
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(() => vi.restoreAllMocks())

  it('downloads the outline as organon-<date>.org', async () => {
    const store = await setup()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toMatch(/^organon-\d{4}-\d{2}-\d{2}\.org$/)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Export .org' }))
    expect(click).toHaveBeenCalledOnce()
    expect(await blobs[0].text()).toBe(orgExport(store.tree))
  })

  it('imports a file as one undoable edit and says what changed', async () => {
    const store = await setup()
    await choose(orgExport(store.tree) + '* Added\n')
    expect(screen.getByText(/Imported: 1 new, 0 changed/)).toBeTruthy()
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['Existing', 'Added'])
    act(() => {
      store.undo()
    })
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['Existing'])
  })

  it('says so when the file changes nothing', async () => {
    const store = await setup()
    await choose(orgExport(store.tree))
    expect(screen.getByText('Nothing to change.')).toBeTruthy()
  })
})
