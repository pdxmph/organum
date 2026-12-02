import 'fake-indexeddb/auto'
import { deleteDB } from 'idb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openDb, type Db } from '@/store/db'
import { Store } from '@/store/store'
import { newNode, type StoredNode } from '@/model/types'
import { FakeCloud } from './fakeCloud'
import { META, SAVE_BATCH, pull, push, queueSaves, syncOnce } from './sync'
import { MAX_ROW_BYTES, RECORD_TYPE, encodeRow } from './row'

const names: string[] = []
afterEach(async () => {
  vi.restoreAllMocks()
  for (const n of names.splice(0)) await deleteDB(n)
})

async function boot(name = 'organon-icloud'): Promise<{ store: Store; db: Db }> {
  names.push(name)
  const db = (await openDb(name))!
  return { store: await Store.boot(db), db }
}

async function addRoot(store: Store, title: string): Promise<string> {
  store.dispatch({ type: 'createChild', parentId: null, title })
  await store.flush()
  return store.tree.children(null).find((n) => n.title === title)!.id
}

const row = (id: string, title: string, ts: number, extra: Partial<StoredNode> = {}): StoredNode => ({
  ...newNode({ id, title, rank: 'm', created_at: ts, updated_at: ts, ...extra }),
  _ts: { parent_id: { ts, op_id: `c${id}` }, rank: { ts, op_id: `c${id}` }, title: { ts, op_id: `t${id}${ts}` } },
})

const record = (n: StoredNode, v = 1) => ({ recordName: n.id, recordType: RECORD_TYPE, fields: { row: { value: encodeRow(n) }, v: { value: v } } })

const meta = async (db: Db, key: string) => JSON.parse((await db.getMeta(key)) ?? 'null')
const title = (store: Store, id: string) => store.tree.nodes.get(id)?.title

describe('iCloud pull', () => {
  it('merges every page, keeps each change tag, and saves the token after', async () => {
    const { store, db } = await boot()
    const cloud = new FakeCloud()
    cloud.pageSize = 2
    const tagA = cloud.put(record(row('a', 'A', 10)))
    cloud.put(record(row('b', 'B', 11)))
    cloud.put(record(row('c', 'C', 12)))
    await pull(store, cloud)
    expect(['a', 'b', 'c'].map((id) => title(store, id))).toEqual(['A', 'B', 'C'])
    expect((await meta(db, META.tags)).a).toBe(tagA)
    expect(await db.getMeta(META.token)).toBe('3')
    // Nothing new: nothing changes.
    await pull(store, cloud)
    expect(await db.getMeta(META.token)).toBe('3')
  })

  it('starts over when the token has expired', async () => {
    const { store, db } = await boot()
    const cloud = new FakeCloud()
    cloud.put(record(row('a', 'A', 10)))
    await pull(store, cloud)
    cloud.put(record(row('b', 'B', 11)))
    cloud.oldestToken = 5
    await pull(store, cloud)
    expect(title(store, 'b')).toBe('B')
    expect(await db.getMeta(META.token)).toBe('2')
  })

  it('has nothing to pull before the zone exists', async () => {
    const { store, db } = await boot()
    await pull(store, new FakeCloud({ zone: false }))
    expect(await db.getMeta(META.token)).toBeUndefined()
  })

  it('keeps a record from a newer format raw, and merges nothing from it', async () => {
    const { store, db } = await boot()
    const cloud = new FakeCloud()
    cloud.put(record(row('z', 'Z', 10), 2))
    await pull(store, cloud)
    expect(title(store, 'z')).toBeUndefined()
    expect((await meta(db, META.skipped)).z.v).toBe(2)
  })

  it('a newer local field survives a pull of an older one', async () => {
    const { store } = await boot()
    const cloud = new FakeCloud()
    const id = await addRoot(store, 'mine, newer')
    cloud.put(record({ ...store.tree.stored(id)!, title: 'old', _ts: { ...store.tree.stored(id)!._ts, title: { ts: 1, op_id: 'x' } } }))
    await pull(store, cloud)
    expect(title(store, id)).toBe('mine, newer')
  })
})

describe('iCloud push', () => {
  it('saves outbox nodes and marks only their ops synced', async () => {
    const { store, db } = await boot()
    const cloud = new FakeCloud()
    const id = await addRoot(store, 'hello')
    await push(store, cloud)
    expect(JSON.parse(cloud.records.get(id)!.fields.row!.value as string).title).toBe('hello')
    expect(cloud.records.get(id)!.fields.v!.value).toBe(1)
    expect(await db.outbox()).toHaveLength(0)
    expect((await meta(db, META.tags))[id]).toBe(cloud.records.get(id)!.recordChangeTag)
  })

  it('leaves an edit made during the save in the outbox', async () => {
    const { store, db } = await boot()
    const cloud = new FakeCloud()
    const id = await addRoot(store, 'first')
    const save = cloud.save.bind(cloud)
    vi.spyOn(cloud, 'save').mockImplementationOnce(async (records) => {
      store.dispatch({ type: 'setTitle', id, title: 'second' })
      await store.flush()
      return save(records)
    })
    await push(store, cloud)
    const left = await db.outbox()
    expect(left.length).toBeGreaterThan(0)
    expect(left.every((op) => op.node_id === id)).toBe(true)
  })

  it('sends queued ids that have no op, in batches', async () => {
    const { store, db } = await boot()
    const cloud = new FakeCloud()
    const rows = Array.from({ length: SAVE_BATCH + 5 }, (_, i) => row(`n${String(i).padStart(3, '0')}`, `r${i}`, 10 + i))
    store.mergeSnapshot(rows)
    await store.flushPersisted()
    await queueSaves(db, rows.map((r) => r.id))
    await push(store, cloud)
    expect(cloud.records.size).toBe(SAVE_BATCH + 5)
    expect(cloud.saves).toHaveLength(2)
    expect(await meta(db, META.pending)).toEqual([])
  })

  it('makes the zone on the first save', async () => {
    const { store } = await boot()
    const cloud = new FakeCloud({ zone: false })
    const id = await addRoot(store, 'first device')
    await push(store, cloud)
    expect(cloud.zone).toBe(true)
    expect(cloud.records.has(id)).toBe(true)
  })

  it('on a conflict, a newer server field wins and a newer local field is sent on top', async () => {
    const { store, db } = await boot()
    const cloud = new FakeCloud()
    const id = await addRoot(store, 'local title')
    const mine = store.tree.stored(id)!
    // Another device saved this node first: an older title, a newer body.
    cloud.put(
      record({
        ...mine,
        title: 'server title',
        body: 'server body',
        _ts: { ...mine._ts, title: { ts: 1, op_id: 'old' }, body: { ts: Date.now() + 60_000, op_id: 'new' } },
      }),
    )
    await push(store, cloud)
    const saved = JSON.parse(cloud.records.get(id)!.fields.row!.value as string)
    expect(saved.title).toBe('local title')
    expect(saved.body).toBe('server body')
    expect(store.tree.nodes.get(id)!.body).toBe('server body')
    expect(await db.outbox()).toHaveLength(0)
  })

  it('sends a record the server lost as a new one', async () => {
    const { store, db } = await boot()
    const cloud = new FakeCloud()
    const id = await addRoot(store, 'x')
    await db.setMeta(META.tags, JSON.stringify({ [id]: 'gone' }))
    await push(store, cloud)
    expect(cloud.records.has(id)).toBe(true)
  })

  it('does not send a row over the size limit, and does not block the rest', async () => {
    const { store, db } = await boot()
    const cloud = new FakeCloud()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const big = await addRoot(store, 'big')
    store.mergeSnapshot([{ ...store.tree.stored(big)!, body: 'x'.repeat(MAX_ROW_BYTES), _ts: { ...store.tree.stored(big)!._ts, body: { ts: Date.now() + 1000, op_id: 'zz' } } }])
    const small = await addRoot(store, 'small')
    await push(store, cloud)
    expect(cloud.records.has(big)).toBe(false)
    expect(cloud.records.has(small)).toBe(true)
    expect(await db.outbox()).toHaveLength(0)
  })
})

describe('two browsers through one iCloud', () => {
  it('converge, edits to different fields of one row both surviving', async () => {
    const a = await boot('icloud-a')
    const b = await boot('icloud-b')
    const cloud = new FakeCloud()
    const id = await addRoot(a.store, 'shared')
    await syncOnce(a.store, cloud)
    await syncOnce(b.store, cloud)
    expect(title(b.store, id)).toBe('shared')

    a.store.dispatch({ type: 'setTitle', id, title: 'from a' })
    await a.store.flush()
    b.store.dispatch({ type: 'setBody', id, body: 'from b' })
    await b.store.flush()
    await syncOnce(a.store, cloud)
    await syncOnce(b.store, cloud) // conflicts on a's save, merges, sends on top
    await syncOnce(a.store, cloud)

    for (const s of [a.store, b.store]) {
      expect(s.tree.nodes.get(id)!.title).toBe('from a')
      expect(s.tree.nodes.get(id)!.body).toBe('from b')
    }
  })
})
