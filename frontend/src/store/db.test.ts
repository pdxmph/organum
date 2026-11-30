import 'fake-indexeddb/auto'
import { deleteDB, openDB } from 'idb'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newNode, type Node, type Op, type StoredNode } from '../model/types'
import { openDb } from './db'

const real = globalThis.indexedDB

afterEach(async () => {
  vi.unstubAllGlobals()
  await deleteDB('organon')
})

const op = (op_id: string, ts: number, node_id = 'n1'): Op => ({
  op_id,
  device_id: 'd1',
  node_id,
  kind: 'set',
  field: 'title',
  value: 'x',
  ts,
})

describe('openDb', () => {
  it('round-trips nodes and ops, ops sorted by ts', async () => {
    const db = await openDb()
    expect(db).not.toBeNull()
    const nodes = [newNode({ id: 'a', title: 'A' }), newNode({ id: 'b', title: 'B' })]
    await db!.putBatch([op('o2', 20), op('o1', 10)], nodes)
    const all = await db!.loadAll()
    expect(all.nodes.map((n) => n.id).sort()).toEqual(['a', 'b'])
    expect(all.nodes.find((n) => n.id === 'a')).toEqual(nodes[0])
    expect(all.ops.map((o) => o.op_id)).toEqual(['o1', 'o2'])
    expect(all.meta).toEqual({})
  })

  it('putBatch with a duplicate op_id does not throw and keeps one', async () => {
    const db = (await openDb())!
    await db.putBatch([op('o1', 10)], [])
    await expect(db.putBatch([op('o1', 10)], [])).resolves.toBeUndefined()
    expect((await db.loadAll()).ops).toHaveLength(1)
  })

  it('setMeta/getMeta round-trip and appear in loadAll', async () => {
    const db = (await openDb())!
    expect(await db.getMeta('device_id')).toBeUndefined()
    await db.setMeta('device_id', 'abc')
    expect(await db.getMeta('device_id')).toBe('abc')
    expect((await db.loadAll()).meta).toEqual({ device_id: 'abc' })
  })

  it('putBatch writes ops and nodes together', async () => {
    const db = (await openDb())!
    await db.putBatch([op('o1', 10)], [newNode({ id: 'n1', title: 'x' })])
    const all = await db.loadAll()
    expect(all.ops.map((o) => o.op_id)).toEqual(['o1'])
    expect(all.nodes.map((n) => n.id)).toEqual(['n1'])
  })

  it('putBatch is one transaction: a bad node leaves no op behind', async () => {
    const db = (await openDb())!
    const bad = { ...newNode({ id: 'n1' }), id: undefined } as unknown as Node
    await expect(db.putBatch([op('o1', 10)], [bad])).rejects.toThrow()
    const all = await db.loadAll()
    expect(all.ops).toEqual([])
    expect(all.nodes).toEqual([])
  })

  it('loadNodesAndMeta returns nodes and meta without the op log', async () => {
    const db = (await openDb())!
    await db.putBatch([op('o1', 10)], [newNode({ id: 'n1' })])
    await db.setMeta('device_id', 'abc')
    const loaded = await db.loadNodesAndMeta()
    expect(loaded).toEqual({ nodes: [newNode({ id: 'n1' })], meta: { device_id: 'abc' } })
    expect(loaded).not.toHaveProperty('ops')
  })

  it('returns null when reading indexedDB throws', async () => {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      get() {
        throw new Error('SecurityError')
      },
    })
    try {
      expect(await openDb()).toBeNull()
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', { configurable: true, writable: true, value: real })
    }
  })

  it('returns null when indexedDB is undefined', async () => {
    vi.stubGlobal('indexedDB', undefined)
    expect(await openDb()).toBeNull()
  })

  it('returns null when opening throws', async () => {
    vi.stubGlobal('indexedDB', {
      open: () => {
        throw new Error('denied')
      },
    })
    expect(await openDb()).toBeNull()
  })
})

/** Builds a version 1 database the way M1 did, with one node and two ops in it. */
async function seedV1() {
  const v1 = await openDB('organon', 1, {
    upgrade(d) {
      d.createObjectStore('nodes', { keyPath: 'id' })
      d.createObjectStore('ops', { keyPath: 'op_id' }).createIndex('ts', 'ts')
      d.createObjectStore('meta', { keyPath: 'key' })
    },
  })
  await v1.put('nodes', newNode({ id: 'n1', title: 'kept' }))
  await v1.put('ops', op('o2', 20))
  await v1.put('ops', op('o1', 10))
  await v1.put('meta', { key: 'device_id', value: 'dev' })
  v1.close()
}

describe('version 2', () => {
  it('upgrades a v1 db: nodes and meta kept, every op marked local and unsynced', async () => {
    await seedV1()
    const db = (await openDb())!
    const all = await db.loadAll()
    expect(all.nodes).toEqual([newNode({ id: 'n1', title: 'kept' })])
    expect(all.meta).toEqual({ device_id: 'dev', log_reload: '1' })
    expect(all.ops.map((o) => [o.op_id, o.origin, o.synced])).toEqual([
      ['o1', 'local', 0],
      ['o2', 'local', 0],
    ])
    expect((await db.outbox()).map((o) => o.op_id)).toEqual(['o1', 'o2'])
  })

  it('outbox is local unsynced ops in op_id order, without the bookkeeping fields, up to limit', async () => {
    const db = (await openDb())!
    await db.putBatch([op('o3', 1), op('o1', 30)], [])
    await db.putRemote([op('r1', 5)], [])
    await db.putBatch([op('o2', 20), op('o4', 2)], [])
    await db.markSynced(['o4'])
    expect((await db.outbox()).map((o) => o.op_id)).toEqual(['o1', 'o2', 'o3'])
    expect(await db.outbox(2)).toEqual([op('o1', 30), op('o2', 20)])
  })

  it('markSynced marks ops synced, rewrites restamped ts, and returns the restamped ops', async () => {
    const db = (await openDb())!
    await db.putBatch([op('o1', 10), op('o2', 9_999_999)], [])
    const restamped = await db.markSynced(['o1', 'o2'], { o2: 500 })
    expect(restamped).toEqual([op('o2', 500)])
    expect(await db.outbox()).toEqual([])
    const all = await db.loadAll()
    expect(all.ops.map((o) => [o.op_id, o.ts, o.synced])).toEqual([
      ['o1', 10, 1],
      ['o2', 500, 1],
    ])
  })

  it('markSynced ignores ids it does not have', async () => {
    const db = (await openDb())!
    await expect(db.markSynced(['nope'], { nope: 1 })).resolves.toEqual([])
    expect((await db.loadAll()).ops).toEqual([])
  })

  it('putRemote stores ops as remote and synced with their nodes, ignoring an op_id it already has', async () => {
    const db = (await openDb())!
    await db.putBatch([op('o1', 10)], [])
    const node: StoredNode = { ...newNode({ id: 'n1', title: 'r' }), _ts: { title: { ts: 11, op_id: 'r1' } } }
    await db.putRemote([op('r1', 11), op('o1', 10)], [node])
    const all = await db.loadAll()
    expect(all.ops.map((o) => [o.op_id, o.origin, o.synced])).toEqual([
      ['o1', 'local', 0],
      ['r1', 'remote', 1],
    ])
    expect(all.nodes).toEqual([node])
    expect((await db.outbox()).map((o) => o.op_id)).toEqual(['o1'])
  })

  it('opIds lists every op id, local and remote', async () => {
    const db = (await openDb())!
    await db.putBatch([op('o1', 10)], [])
    await db.putRemote([op('r1', 11)], [])
    expect((await db.opIds()).sort()).toEqual(['o1', 'r1'])
  })

  it('holds ops out of the outbox, releases them in a later putBatch, and purges ops and nodes', async () => {
    const db = (await openDb())!
    await db.putBatch([op('h1', 1, 's1'), op('h2', 1, 's2')], [newNode({ id: 's1' }), newNode({ id: 's2' })], { held: true })
    expect(await db.outbox()).toEqual([])
    expect((await db.heldOps()).map((o) => o.op_id)).toEqual(['h1', 'h2'])
    await db.putBatch([op('o3', 2, 's1')], [], { release: ['h1', 'missing'] })
    expect((await db.outbox()).map((o) => o.op_id)).toEqual(['h1', 'o3'])
    expect((await db.heldOps()).map((o) => o.op_id)).toEqual(['h2'])
    await db.purge(['s2'], ['h2'])
    const all = await db.loadAll()
    expect(all.ops.map((o) => o.op_id).sort()).toEqual(['h1', 'o3'])
    expect(all.nodes.map((n) => n.id)).toEqual(['s1'])
  })

  it('round-trips nodes with their _ts stamps', async () => {
    const db = (await openDb())!
    const node: StoredNode = { ...newNode({ id: 'n1' }), _ts: { title: { ts: 3, op_id: 'x' } } }
    await db.putBatch([], [node])
    expect((await db.loadNodesAndMeta()).nodes).toEqual([node])
  })
})

/** Builds a version 2 database as the build before notes left it, with one node in it. */
async function seedV2() {
  const v2 = await openDB('organon', 2, {
    upgrade(d) {
      d.createObjectStore('nodes', { keyPath: 'id' })
      const ops = d.createObjectStore('ops', { keyPath: 'op_id' })
      ops.createIndex('ts', 'ts')
      ops.createIndex('by_sync', ['origin', 'synced'])
      d.createObjectStore('meta', { keyPath: 'key' })
    },
  })
  await v2.put('nodes', newNode({ id: 'n1', title: 'kept' }))
  await v2.put('meta', { key: 'device_id', value: 'dev' })
  await v2.put('meta', { key: 'cursor', value: '7' })
  v2.close()
}

describe('version 3', () => {
  it('upgrading a v2 db sets the log_reload flag and keeps nodes and meta', async () => {
    await seedV2()
    const all = await (await openDb())!.loadAll()
    expect(all.nodes).toEqual([newNode({ id: 'n1', title: 'kept' })])
    expect(all.meta).toEqual({ device_id: 'dev', cursor: '7', log_reload: '1' })
  })

  it('a new database has nothing to reload: no flag', async () => {
    const db = (await openDb())!
    expect(await db.getMeta('log_reload')).toBeUndefined()
  })

  it('deleteMeta removes a meta row', async () => {
    const db = (await openDb())!
    await db.setMeta('log_reload', '1')
    await db.deleteMeta('log_reload')
    expect(await db.getMeta('log_reload')).toBeUndefined()
  })
})
