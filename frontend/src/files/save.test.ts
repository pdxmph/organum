import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import type { Backend } from '@/store/backend'
import {
  idbHandleStore,
  needsSnapshotNotice,
  resultText,
  save,
  suggestedName,
  turnSnapshotNoticeOff,
  type FileHandle,
  type HandleStore,
  type SaveDeps,
} from './save'

function fakeHandle(name: string, perm: PermissionState = 'granted', ask: PermissionState = 'granted') {
  const written: string[] = []
  const handle: FileHandle = {
    name,
    async createWritable() {
      let buf = ''
      return {
        write: async (d: string) => void (buf += d),
        close: async () => void written.push(buf),
      }
    },
    queryPermission: vi.fn(async () => perm),
    requestPermission: vi.fn(async () => ask),
  }
  return { handle, written }
}

function memStore(initial?: FileHandle): HandleStore & { map: Map<Backend, FileHandle> } {
  const map = new Map<Backend, FileHandle>()
  if (initial) map.set('server', initial)
  return {
    map,
    get: async (b) => map.get(b),
    put: async (b, h) => void map.set(b, h),
    delete: async (b) => void map.delete(b),
  }
}

function deps(over: Partial<SaveDeps> = {}): SaveDeps {
  return {
    backend: 'server',
    handles: memStore(),
    picker: null,
    download: vi.fn(),
    onSaved: vi.fn(),
    ...over,
  }
}

describe('save', () => {
  it('without a picker, Save and Save As download a new dated copy', async () => {
    const d = deps()
    expect(await save('* A\n', false, d)).toEqual({ kind: 'downloaded', name: suggestedName() })
    expect(await save('* A\n', true, d)).toEqual({ kind: 'downloaded', name: suggestedName() })
    expect(d.download).toHaveBeenCalledTimes(2)
    expect(d.download).toHaveBeenCalledWith('* A\n', suggestedName())
    expect(d.onSaved).toHaveBeenCalledTimes(2)
  })

  it('the first Save asks where, writes there and remembers the file', async () => {
    const { handle, written } = fakeHandle('mine.org')
    const handles = memStore()
    const picker = vi.fn(async () => handle)
    const d = deps({ handles, picker })
    expect(await save('* A\n', false, d)).toEqual({ kind: 'saved', name: 'mine.org' })
    expect(picker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: suggestedName() }))
    expect(written).toEqual(['* A\n'])
    expect(handles.map.get('server')).toBe(handle)
    expect(d.onSaved).toHaveBeenCalledOnce()
  })

  it('a later Save writes the same file with no dialog', async () => {
    const { handle, written } = fakeHandle('mine.org')
    const picker = vi.fn()
    const d = deps({ handles: memStore(handle), picker })
    expect(await save('* B\n', false, d)).toEqual({ kind: 'saved', name: 'mine.org' })
    expect(picker).not.toHaveBeenCalled()
    expect(written).toEqual(['* B\n'])
  })

  it('Save As always asks, suggesting the current name, and the new file replaces it', async () => {
    const old = fakeHandle('mine.org')
    const next = fakeHandle('other.org')
    const handles = memStore(old.handle)
    const picker = vi.fn(async () => next.handle)
    expect(await save('* C\n', true, deps({ handles, picker }))).toEqual({ kind: 'saved', name: 'other.org' })
    expect(picker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: 'mine.org' }))
    expect(old.written).toEqual([])
    expect(next.written).toEqual(['* C\n'])
    expect(handles.map.get('server')).toBe(next.handle)
  })

  it('asks the browser again for permission, and falls back to Save As when refused', async () => {
    const asked = fakeHandle('mine.org', 'prompt', 'granted')
    expect(await save('x', false, deps({ handles: memStore(asked.handle), picker: vi.fn() }))).toEqual({ kind: 'saved', name: 'mine.org' })
    expect(asked.handle.requestPermission).toHaveBeenCalled()

    const refused = fakeHandle('mine.org', 'prompt', 'denied')
    const fresh = fakeHandle('again.org')
    const picker = vi.fn(async () => fresh.handle)
    expect(await save('x', false, deps({ handles: memStore(refused.handle), picker }))).toEqual({ kind: 'saved', name: 'again.org' })
    expect(refused.written).toEqual([])
  })

  it('cancelling the dialog saves nothing and counts as no export', async () => {
    const d = deps({ picker: vi.fn(async () => Promise.reject(new DOMException('no', 'AbortError'))) })
    expect(await save('x', true, d)).toEqual({ kind: 'cancelled' })
    expect(d.onSaved).not.toHaveBeenCalled()
  })

  it('a write that fails says why', async () => {
    const handle: FileHandle = { name: 'f.org', createWritable: async () => Promise.reject(new Error('disk full')) }
    const d = deps({ handles: memStore(handle), picker: vi.fn() })
    expect(await save('x', false, d)).toEqual({ kind: 'failed', message: 'disk full' })
    expect(d.onSaved).not.toHaveBeenCalled()
  })

  it('keeps one file per backend', async () => {
    const { handle } = fakeHandle('server.org')
    const handles = memStore(handle)
    const picker = vi.fn(async () => fakeHandle('local.org').handle)
    expect(await save('x', false, deps({ backend: 'local', handles, picker }))).toEqual({ kind: 'saved', name: 'local.org' })
    expect(handles.map.get('server')).toBe(handle)
  })
})

describe('idbHandleStore', () => {
  it('stores, reads and forgets a handle per backend', async () => {
    const s = idbHandleStore()
    const h = { name: 'a.org' } as unknown as FileHandle
    await s.put('local', h)
    expect((await s.get('local'))?.name).toBe('a.org')
    expect(await s.get('server')).toBeUndefined()
    await s.delete('local')
    expect(await s.get('local')).toBeUndefined()
  })
})

describe('the snapshot notice and the echo line', () => {
  it('shows on the server backend until turned off, never on local', () => {
    localStorage.removeItem('organon:snapshotNoticeOff')
    expect(needsSnapshotNotice('local')).toBe(false)
    expect(needsSnapshotNotice('server')).toBe(true)
    turnSnapshotNoticeOff()
    expect(needsSnapshotNotice('server')).toBe(false)
    localStorage.removeItem('organon:snapshotNoticeOff')
  })

  it('says snapshot on the server backend', () => {
    expect(resultText({ kind: 'saved', name: 'a.org' }, 'server')).toBe('Saved a snapshot to a.org')
    expect(resultText({ kind: 'saved', name: 'a.org' }, 'local')).toBe('Saved to a.org')
    expect(resultText({ kind: 'downloaded', name: 'b.org' }, 'local')).toBe('Downloaded b.org')
    expect(resultText({ kind: 'cancelled' }, 'local')).toBeNull()
    expect(resultText({ kind: 'failed', message: 'nope' }, 'local')).toBe("Couldn't save: nope")
  })
})
