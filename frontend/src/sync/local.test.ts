import 'fake-indexeddb/auto'
import { deleteDB } from 'idb'
import { afterEach, describe, expect, it } from 'vitest'
import { openDb } from '@/store/db'
import { Store } from '@/store/store'
import { startLocal } from './local'

const NAME = 'organon-local-test'

describe('startLocal', () => {
  afterEach(async () => {
    await deleteDB(NAME)
    for (const k of ['organon:lastLocalEdit', 'organon:localSince']) localStorage.removeItem(k)
  })

  it('opens its own database and drains the outbox after an edit, noting the edit', async () => {
    const db = (await openDb(NAME))!
    const store = await Store.boot(db)
    const stop = startLocal(store, { debounceMs: 5 })
    store.dispatch({ type: 'createChild', parentId: null, title: 'kept here' })
    await store.flush()
    expect((await db.outbox()).length).toBeGreaterThan(0)
    await new Promise((r) => setTimeout(r, 60))
    expect(await db.outbox()).toEqual([])
    expect(Number(localStorage.getItem('organon:lastLocalEdit'))).toBeGreaterThan(0)
    // The rows stay: only the ops' synced mark changed.
    const { nodes } = await db.loadNodesAndMeta()
    expect(nodes.map((n) => n.title)).toContain('kept here')
    stop()
  })
})
