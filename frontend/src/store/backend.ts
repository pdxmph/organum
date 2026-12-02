import { HAS_SERVER } from '@/server/flag'

/**
 * Where the outline lives (standalone mode, issue #3; the Mac's Backend): `server` syncs with an
 * Organon Worker, `local` keeps it in this browser only, with org import and export to get it in
 * and out, and `icloud` syncs with the Apple apps through the person's own iCloud (CloudKit JS,
 * organon-apple#76). Each has its own IndexedDB database, so switching can never push one into the other.
 */
export type Backend = 'server' | 'local' | 'icloud'

const KEY = 'organon:backend'

/**
 * The standalone build (`npm run build:standalone`): local only, no server, nothing of Mike's.
 * A build without the server backend (the public organum repo, issue #12) is always standalone.
 */
export const STANDALONE = import.meta.env.VITE_STANDALONE === '1' || !HAS_SERVER

/**
 * The backend this device uses: iCloud when it was chosen, in either build (it needs no server);
 * otherwise the standalone build is local, and the hosted one is what was chosen, else the server.
 */
export function resolveBackend(stored: string | null, standalone = STANDALONE): Backend {
  if (stored === 'icloud') return 'icloud'
  if (standalone) return 'local'
  return stored === 'local' ? 'local' : 'server'
}

export function readBackend(): Backend {
  try {
    return resolveBackend(localStorage.getItem(KEY))
  } catch {
    return resolveBackend(null)
  }
}

/** Chooses the backend for the next launch (the app reloads to switch). */
export function chooseBackend(b: Backend) {
  try {
    if (b === (STANDALONE ? 'local' : 'server')) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, b)
  } catch {
    // No storage: nothing to switch.
  }
}

let current: Backend = 'server'
/** The backend this launch runs on (main.tsx sets it before the first render). */
export const currentBackend = () => current
export const setCurrentBackend = (b: Backend) => void (current = b)

/** The IndexedDB database a backend keeps its outline in. */
export const databaseName = (b: Backend) => (b === 'local' ? 'organon-local' : b === 'icloud' ? 'organon-icloud' : 'organon')

// --- The export reminder (local only) -----------------------------------------------------------

const EXPORTED = 'organon:lastExport'
const EDITED = 'organon:lastLocalEdit'
const SINCE = 'organon:localSince'
export const REMIND_AFTER_MS = 7 * 24 * 60 * 60 * 1000

const num = (k: string) => {
  try {
    const v = Number(localStorage.getItem(k))
    return Number.isFinite(v) && v > 0 ? v : null
  } catch {
    return null
  }
}
const put = (k: string, v: number) => {
  try {
    localStorage.setItem(k, String(v))
  } catch {
    // No storage: no reminder.
  }
}

/** Called on boot in local mode: the reminder counts from the first local launch until the first export. */
export function startLocalClock(now = Date.now()) {
  if (num(SINCE) === null) put(SINCE, now)
}

export const recordExport = (now = Date.now()) => put(EXPORTED, now)
export const recordLocalEdit = (now = Date.now()) => put(EDITED, now)

/**
 * Whether to remind: there are edits since the last export (or since the first launch, before
 * any export) and that export is more than a week old.
 */
export function exportOverdue(now = Date.now()): boolean {
  const edited = num(EDITED)
  if (edited === null) return false
  const since = num(EXPORTED) ?? num(SINCE) ?? edited
  return edited > since && now - since > REMIND_AFTER_MS
}
