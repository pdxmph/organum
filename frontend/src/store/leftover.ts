// A leftover server outline (issue #74): the Organon server is gone, but a browser that synced with
// it still has its outline in the `organon` IndexedDB database. The app offers it once: bring it into
// the outline this browser uses now (merged by id under last-writer-wins, so a row iCloud already
// has isn't duplicated), save it as a .org file, or dismiss. The old database is never deleted.
import { openDb, type Db } from '@/store/db'
import type { Store } from '@/store/store'
import type { StoredNode } from '@/model/types'
import { queueSaves } from '@/icloud/sync'
import { SERVER_DATABASE, type Backend } from './backend'

const KEY = 'organon:serverLeftover'
type Open = (name: string) => Promise<Db | null>

function settled(): boolean {
  try {
    return localStorage.getItem(KEY) !== null
  } catch {
    return true
  }
}

function settle(how: 'imported' | 'dismissed') {
  try {
    localStorage.setItem(KEY, how)
  } catch {
    // No storage: it is offered again next launch.
  }
}

/** The leftover outline's rows (deleted ones included, so a merge carries the deletes), or none once settled. */
export async function leftoverRows(open: Open = openDb): Promise<StoredNode[]> {
  if (settled()) return []
  try {
    const db = await open(SERVER_DATABASE)
    return db ? (await db.loadNodesAndMeta()).nodes : []
  } catch {
    return []
  }
}

/** The leftover outline's live rows, or 0 once it was brought in or dismissed. */
export async function leftoverCount(open: Open = openDb): Promise<number> {
  return (await leftoverRows(open)).filter((n) => n.deleted_at === null).length
}

/** Merges the leftover outline into the store, once; on iCloud its rows are queued to save. Returns the live rows brought in. */
export async function importLeftover(store: Store, backend: Backend, open: Open = openDb): Promise<number> {
  const nodes = await leftoverRows(open)
  if (nodes.length > 0) {
    store.mergeSnapshot(nodes)
    if (!(await store.flushPersisted())) throw new Error('local storage unavailable')
    if (backend === 'icloud' && store.database) await queueSaves(store.database, nodes.map((n) => n.id))
  }
  if (!settled()) settle('imported')
  return nodes.filter((n) => n.deleted_at === null).length
}

export const dismissLeftover = () => settle('dismissed')
