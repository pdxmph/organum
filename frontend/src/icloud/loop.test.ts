import 'fake-indexeddb/auto'
import { deleteDB } from 'idb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openDb, type Db } from '@/store/db'
import { Store } from '@/store/store'
import { newNode } from '@/model/types'
import { FakeCloud } from './fakeCloud'
import { startICloudLoop, type ICloudLoop } from './loop'
import { bringAlong, chooseImport } from './import'
import { META } from './sync'
import type { CloudAuth } from './client'

const names: string[] = []
let loop: ICloudLoop | null = null
afterEach(async () => {
  loop?.stop()
  loop = null
  chooseImport(null)
  for (const n of names.splice(0)) await deleteDB(n)
})

async function boot(name = 'organon-icloud'): Promise<{ store: Store; db: Db }> {
  names.push(name)
  const db = (await openDb(name))!
  return { store: await Store.boot(db), db }
}

function fakeAuth(signedIn: boolean) {
  let signOut: () => void = () => {}
  const auth: CloudAuth & { signedIn: boolean; signOut: () => void } = {
    signedIn,
    start: async () => auth.signedIn,
    signIn: async () => {
      auth.signedIn = true
    },
    whenSignedOut: () => new Promise<void>((r) => (signOut = r)),
    signOut: () => {
      auth.signedIn = false
      signOut()
    },
  }
  return auth
}

describe('the iCloud loop', () => {
  it('syncs at once when signed in, and an edit is sent a second later', async () => {
    const { store } = await boot()
    const cloud = new FakeCloud()
    loop = startICloudLoop(store, cloud, fakeAuth(true), { debounceMs: 10 })
    await loop.syncNow()
    expect(store.sync).toBe('synced')
    store.dispatch({ type: 'createChild', parentId: null, title: 'typed' })
    await vi.waitFor(() => expect(cloud.records.size).toBe(1))
  })

  it('signed out, it says so and waits; signing in syncs and clears it', async () => {
    const { store } = await boot()
    const cloud = new FakeCloud()
    const auth = fakeAuth(false)
    loop = startICloudLoop(store, cloud, auth, { debounceMs: 10 })
    await loop.syncNow()
    expect(store.auth).toBe('signed_out')
    expect(store.sync).toBe('signed_out')
    await auth.signIn(document.createElement('span'))
    await loop.syncNow()
    expect(store.auth).toBe('ok')
    expect(store.sync).toBe('synced')
  })

  it('fetches when the window comes back into focus', async () => {
    const { store } = await boot()
    const cloud = new FakeCloud()
    loop = startICloudLoop(store, cloud, fakeAuth(true), { intervalMs: 60_000 })
    await loop.syncNow()
    cloud.put({ recordName: 'p', recordType: 'Node', fields: { row: { value: JSON.stringify({ ...newNode({ id: 'p', title: 'from the phone', rank: 'm' }), field_ts: { title: { ts: 9, op_id: 'p' }, parent_id: { ts: 9, op_id: 'p' }, rank: { ts: 9, op_id: 'p' } } }) }, v: { value: 1 } } })
    window.dispatchEvent(new Event('focus'))
    await vi.waitFor(() => expect(store.tree.nodes.get('p')?.title).toBe('from the phone'))
  })

  it('a sign-out elsewhere stops syncing', async () => {
    const { store } = await boot()
    const auth = fakeAuth(true)
    loop = startICloudLoop(store, new FakeCloud(), auth)
    await loop.syncNow()
    auth.signOut()
    await vi.waitFor(() => expect(store.auth).toBe('signed_out'))
  })
})

describe('bringing an outline along', () => {
  const seed = async (name: string, ids: string[]) => {
    const { store } = await boot(name)
    store.mergeSnapshot(ids.map((id) => ({ ...newNode({ id, title: id, rank: 'm' }), _ts: { title: { ts: 5, op_id: `o${id}` }, parent_id: { ts: 5, op_id: `o${id}` }, rank: { ts: 5, op_id: `o${id}` } } })))
    await store.flushPersisted()
  }

  it('merges the old outline into an empty store and queues every row, once', async () => {
    await seed('organon-local', ['a', 'b'])
    const { store, db } = await boot()
    chooseImport('local')
    await bringAlong(store)
    expect(store.tree.nodes.get('a')?.title).toBe('a')
    expect(JSON.parse((await db.getMeta(META.pending))!).sort()).toEqual(['a', 'b'])
    expect(localStorage.getItem('organon:icloudImportFrom')).toBeNull()
  })

  it('meets rows iCloud already has by id, without duplicating them', async () => {
    await seed('organon-local', ['a'])
    const { store } = await boot()
    const cloud = new FakeCloud()
    // The phone brought the same row along already.
    cloud.put({ recordName: 'a', recordType: 'Node', fields: { row: { value: JSON.stringify({ ...newNode({ id: 'a', title: 'a, newer', rank: 'm' }), field_ts: { title: { ts: 9, op_id: 'p' }, parent_id: { ts: 5, op_id: 'oa' }, rank: { ts: 5, op_id: 'oa' } } }) }, v: { value: 1 } } })
    chooseImport('local')
    loop = startICloudLoop(store, cloud, fakeAuth(true), { beforeFirst: () => bringAlong(store) })
    await loop.syncNow()
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['a, newer'])
    expect(cloud.records.size).toBe(1)
  })
})
