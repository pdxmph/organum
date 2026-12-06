import { openDB } from 'idb'
import { useSyncExternalStore } from 'react'
import { today } from '@/model/orgDate'
import { currentBackend, recordExport, type Backend } from '@/store/backend'

/**
 * Save and Save As (issue #31): the whole outline as one .org file. Where the browser has the File
 * System Access API (Chrome, Edge), Save As picks a file and Save writes that file again with no
 * dialog, across reloads (the handle is kept in IndexedDB, one per backend). Safari has no such
 * API, so there each save downloads a new copy.
 */

/** The bits of FileSystemFileHandle this uses (lib.dom has no picker types in every TS version). */
export type FileHandle = {
  name: string
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>
  queryPermission?(opts: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission?(opts: { mode: 'readwrite' }): Promise<PermissionState>
}

type Picker = (opts: {
  suggestedName: string
  types: { description: string; accept: Record<string, string[]> }[]
}) => Promise<FileHandle>

export type SaveResult =
  | { kind: 'saved'; name: string }
  | { kind: 'downloaded'; name: string }
  | { kind: 'cancelled' }
  | { kind: 'failed'; message: string }

/** Where the chosen file's handle is kept between launches. */
export type HandleStore = {
  get(backend: Backend): Promise<FileHandle | undefined>
  put(backend: Backend, handle: FileHandle): Promise<void>
  delete(backend: Backend): Promise<void>
}

/**
 * The handle store: its own small database, so the outline's schema never changes for it, read
 * through memory (this launch's choice wins even where the handle can't be stored).
 */
export function idbHandleStore(): HandleStore {
  const db = () =>
    openDB('organon-files', 1, {
      upgrade(d) {
        d.createObjectStore('handles')
      },
    })
  const mem = new Map<Backend, FileHandle | null>()
  return {
    async get(b) {
      if (mem.has(b)) return mem.get(b) ?? undefined
      const h = await (await db()).get('handles', b)
      mem.set(b, h ?? null)
      return h
    },
    async put(b, h) {
      mem.set(b, h)
      await (await db()).put('handles', h, b)
    },
    async delete(b) {
      mem.set(b, null)
      await (await db()).delete('handles', b)
    },
  }
}

export type SaveDeps = {
  backend: Backend
  handles: HandleStore
  /** showSaveFilePicker, or null where the browser has none (Safari). */
  picker: Picker | null
  /** Hands the text to the browser as a download. */
  download: (text: string, name: string) => void
  /** Called after any save that reached a file (a download too): counts as an export. */
  onSaved: () => void
}

const browserPicker = (): Picker | null => {
  const w = globalThis as unknown as { showSaveFilePicker?: Picker }
  return typeof w.showSaveFilePicker === 'function' ? w.showSaveFilePicker.bind(globalThis) : null
}

/** Whether this browser can write to the same file again (else each save is a download). */
export const canKeepFile = () => browserPicker() !== null

export function downloadText(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  // Not at once: Safari (the iOS home-screen app above all) can drop a download whose URL is already gone.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** The name a first save suggests. */
export const suggestedName = (date = today()) => `organon-${date}.org`

const ORG_TYPES = [{ description: 'Org file', accept: { 'text/plain': ['.org'] } }]

async function write(handle: FileHandle, text: string) {
  const w = await handle.createWritable()
  await w.write(text)
  await w.close()
}

/** May we write to the handle? Asks the browser again when it wants to (after a reload, say). */
async function writable(handle: FileHandle): Promise<boolean> {
  if (!handle.queryPermission) return true
  const now = await handle.queryPermission({ mode: 'readwrite' })
  if (now === 'granted') return true
  if (now === 'denied' || !handle.requestPermission) return false
  return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted'
}

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * Saves `text`. Save (`as` false) writes the file chosen before when there is one and the browser
 * still lets it; otherwise, and always for Save As, it asks where, and remembers the answer.
 * Without a picker, both download a new copy.
 */
export async function save(text: string, as: boolean, deps: SaveDeps): Promise<SaveResult> {
  try {
    // Before any await: Safari lets a download through only while the key press or click is current.
    if (!deps.picker) {
      const name = suggestedName()
      deps.download(text, name)
      deps.onSaved()
      return { kind: 'downloaded', name }
    }
    let handle = await deps.handles.get(deps.backend).catch(() => undefined)
    if (!as && handle && (await writable(handle))) {
      await write(handle, text)
      deps.onSaved()
      return { kind: 'saved', name: handle.name }
    }
    try {
      handle = await deps.picker({ suggestedName: handle?.name ?? suggestedName(), types: ORG_TYPES })
    } catch (e) {
      if (isAbort(e)) return { kind: 'cancelled' }
      throw e
    }
    await write(handle, text)
    await deps.handles.put(deps.backend, handle).catch(() => {})
    setSavedFile(handle.name)
    deps.onSaved()
    return { kind: 'saved', name: handle.name }
  } catch (e) {
    return { kind: 'failed', message: message(e) }
  }
}

// --- The app's instance --------------------------------------------------------------------------

let handles: HandleStore | null = null
const appHandles = () => (handles ??= idbHandleStore())

export const appDeps = (): SaveDeps => ({
  backend: currentBackend(),
  handles: appHandles(),
  picker: browserPicker(),
  download: downloadText,
  onSaved: () => recordExport(),
})

// --- The file Save writes to, for Settings > Data ----------------------------------------------

let savedFile: string | null = null
let loaded = false
const listeners = new Set<() => void>()
function setSavedFile(name: string | null) {
  savedFile = name
  for (const l of listeners) l()
}

/** The name of the file Save writes to on this backend, or null (none chosen, or no picker). */
export function useSavedFile(): string | null {
  if (!loaded && canKeepFile()) {
    loaded = true
    appHandles()
      .get(currentBackend())
      .then((h) => h && setSavedFile(h.name))
      .catch(() => {})
  }
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => savedFile,
  )
}

/** Forgets the file: the next Save asks where again. */
export async function forgetSavedFile() {
  await appHandles()
    .delete(currentBackend())
    .catch(() => {})
  setSavedFile(null)
}

// --- The snapshot notice (iCloud) ----------------------------------------------------------------

const NOTICE_KEY = 'organon:snapshotNoticeOff'

export function snapshotNoticeOff(): boolean {
  try {
    return localStorage.getItem(NOTICE_KEY) === '1'
  } catch {
    return false
  }
}

export function turnSnapshotNoticeOff() {
  try {
    localStorage.setItem(NOTICE_KEY, '1')
  } catch {
    // No storage: it shows again next time.
  }
}

/** Whether a save first shows the notice: on iCloud, where the synced copy is the live one, until it is turned off. */
export const needsSnapshotNotice = (backend: Backend = currentBackend()) => backend === 'icloud' && !snapshotNoticeOff()

/** What the echo line says after a save. */
export function resultText(r: SaveResult, backend: Backend = currentBackend()): string | null {
  switch (r.kind) {
    case 'saved':
      return backend !== 'local' ? `Saved a snapshot to ${r.name}` : `Saved to ${r.name}`
    case 'downloaded':
      return backend !== 'local' ? `Downloaded a snapshot, ${r.name}` : `Downloaded ${r.name}`
    case 'cancelled':
      return null
    case 'failed':
      return `Couldn't save: ${r.message}`
  }
}
