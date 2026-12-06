// Bringing an outline along (spec, "Bringing an outline along"): switching to iCloud from Settings
// with "Merge this outline into iCloud" records the backend it came from; the first iCloud run,
// signed in and before its first pull, merges that backend's database into the iCloud store and
// queues every row to save. Same-id rows meet under last-writer-wins, so a server outline the
// phone already brought along isn't duplicated. The old database is left as it was.
import { openDb, type Db } from '@/store/db'
import type { Store } from '@/store/store'
import { SERVER_DATABASE, databaseName, type Backend } from '@/store/backend'
import { queueSaves } from './sync'

const KEY = 'organon:icloudImportFrom'

/** Settings records the choice before the reload into iCloud. */
export function chooseImport(from: Backend | null) {
  try {
    if (from) localStorage.setItem(KEY, from)
    else localStorage.removeItem(KEY)
  } catch {
    // No storage: nothing to bring along.
  }
}

/** The database to bring along: the browser-only one, or the retired server's when that was recorded before it went (issue #74). */
function importFrom(): string | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'local' ? databaseName('local') : v === 'server' ? SERVER_DATABASE : null
  } catch {
    return null
  }
}

/** Merges the recorded backend's outline into the store, once. */
export async function bringAlong(store: Store, open: (name: string) => Promise<Db | null> = openDb): Promise<void> {
  const from = importFrom()
  const db = store.database
  if (!from || !db) return
  const other = await open(from)
  if (other) {
    const { nodes } = await other.loadNodesAndMeta()
    if (nodes.length > 0) {
      store.mergeSnapshot(nodes)
      if (!(await store.flushPersisted())) throw new Error('local storage unavailable')
      await queueSaves(db, nodes.map((n) => n.id))
    }
  }
  chooseImport(null)
}
