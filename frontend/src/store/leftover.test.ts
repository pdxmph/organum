import 'fake-indexeddb/auto'
import { deleteDB } from 'idb'
import { afterEach, describe, expect, it } from 'vitest'
import { openDb, type Db } from '@/store/db'
import { Store } from '@/store/store'
import { META } from '@/icloud/sync'
import { SERVER_DATABASE } from './backend'
import { dismissLeftover, importLeftover, leftoverCount } from './leftover'

const names: string[] = []
afterEach(async () => {
  localStorage.clear()
  for (const n of names.splice(0)) await deleteDB(n)
})

async function boot(name: string): Promise<{ store: Store; db: Db }> {
  names.push(name)
  const db = (await openDb(name))!
  return { store: await Store.boot(db), db }
}

/** The old server backend's database, as a device that synced with the Worker left it. */
async function serverOutline(titles: string[]) {
  const { store } = await boot(SERVER_DATABASE)
  for (const title of titles) store.dispatch({ type: 'createChild', parentId: null, title })
  await store.flush()
  store.dispatch({ type: 'deleteNode', id: store.tree.children(null)[0].id })
  await store.flush()
}

const roots = (store: Store) => store.tree.children(null).map((n) => n.title)

describe('a leftover server outline', () => {
  it('counts nothing when the browser never had one', async () => {
    names.push(SERVER_DATABASE)
    expect(await leftoverCount()).toBe(0)
  })

  it('counts the live rows the old server backend left in this browser', async () => {
    await serverOutline(['Gone', 'Work', 'Home'])
    expect(await leftoverCount()).toBe(2)
  })

  it('brings it into the browser-only outline once; a second import adds nothing', async () => {
    await serverOutline(['Gone', 'Work', 'Home'])
    const { store } = await boot('organon-local')
    expect(await importLeftover(store, 'local')).toBe(2)
    expect(roots(store)).toEqual(['Work', 'Home'])
    expect(await leftoverCount()).toBe(0)
    expect(await importLeftover(store, 'local')).toBe(0)
    expect(roots(store)).toEqual(['Work', 'Home'])
  })

  it('on iCloud, queues every row it brought in to save, a deleted one as its tombstone', async () => {
    await serverOutline(['Gone', 'Work'])
    const { store, db } = await boot('organon-icloud')
    await importLeftover(store, 'icloud')
    const pending: string[] = JSON.parse((await db.getMeta(META.pending)) ?? '[]')
    expect(pending).toHaveLength(2)
    expect(pending.sort()).toEqual([...store.tree.nodes.keys()].sort())
  })

  it('dismissed, it stops counting, and the old database is left as it was', async () => {
    await serverOutline(['Gone', 'Work'])
    dismissLeftover()
    expect(await leftoverCount()).toBe(0)
    const old = (await openDb(SERVER_DATABASE))!
    expect((await old.loadNodesAndMeta()).nodes.length).toBe(2)
  })
})
