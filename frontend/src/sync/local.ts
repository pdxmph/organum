import type { Store } from '@/store/store'
import { recordLocalEdit, startLocalClock } from '@/store/backend'

/**
 * The browser-only backend's stand-in for the sync loop: there is no server to drain the outbox, so
 * a second after the last local edit every op in it is marked synced (as the Mac's org-file sync
 * does after a write), and the edit is noted for the export reminder.
 */
export function startLocal(store: Store, { debounceMs = 1000 } = {}): () => void {
  startLocalClock()
  let seen = store.localOpCount
  let timer: ReturnType<typeof setTimeout> | null = null
  const drain = async () => {
    timer = null
    const db = store.database
    if (!db) return
    await store.flush()
    // The outbox reads 500 at a time.
    for (let ops = await db.outbox(); ops.length > 0; ops = await db.outbox()) {
      await db.markSynced(ops.map((o) => o.op_id))
    }
  }
  const unsubscribe = store.subscribe(() => {
    if (store.localOpCount === seen) return
    seen = store.localOpCount
    recordLocalEdit()
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void drain().catch(() => {}), debounceMs)
  })
  return () => {
    unsubscribe()
    if (timer) clearTimeout(timer)
  }
}
