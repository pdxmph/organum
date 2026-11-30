import 'fake-indexeddb/auto'
import { act, renderHook } from '@testing-library/react'
import { deleteDB } from 'idb'
import { ulid } from 'ulidx'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openDb, type Db } from './db'
import type { Op, StoredNode } from '../model/types'
import { liveLog } from '../model/log'
import { Store } from './store'
import { useStore } from './useStore'

afterEach(async () => {
  vi.useRealTimers()
  await deleteDB('organon')
})

/** Boots a store on a fresh database with one root node, already persisted. */
async function bootWithRoot(): Promise<{ store: Store; db: Db; rootId: string }> {
  const db = (await openDb())!
  const store = await Store.boot(db)
  store.dispatch({ type: 'createChild', parentId: null, title: 'root' })
  const rootId = store.tree.children(null)[0].id
  await store.flush()
  return { store, db, rootId }
}

describe('Store.boot', () => {
  it('boots from an empty db with an empty tree and storage available', async () => {
    const store = await Store.boot((await openDb())!)
    expect(store.tree.nodes.size).toBe(0)
    expect(store.storageUnavailable).toBe(false)
  })

  it('creates a ULID device id once and keeps it across boots', async () => {
    const first = await Store.boot((await openDb())!)
    expect(first.deviceId).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
    const second = await Store.boot((await openDb())!)
    expect(second.deviceId).toBe(first.deviceId)
  })

  it('never generates an op_id below one already in the log, even with the clock behind it', async () => {
    const db = (await openDb())!
    // An op from an earlier session whose clock ran a day ahead of this one.
    const ahead = ulid(Date.now() + 86_400_000)
    await db.putBatch([{ op_id: ahead, device_id: 'D', node_id: 'N', kind: 'create', value: { parent_id: null, rank: 'm' }, ts: 1 }], [])
    const store = await Store.boot(db)
    const result = store.dispatch({ type: 'setTitle', id: 'N', title: 'x' }) ?? store.dispatch({ type: 'createChild', parentId: null })!
    for (const op of result.ops) expect(op.op_id > ahead).toBe(true)
  })

  it('boots with storage when the log holds a key past the ULID time limit, flooring on the newest valid one', async () => {
    const db = (await openDb())!
    const normal = ulid(Date.now() + 86_400_000)
    const op = (op_id: string): Op => ({ op_id, device_id: 'D', node_id: 'N', kind: 'set', field: 'title', value: 'x', ts: 1 })
    await db.putBatch([op('Z'.repeat(26)), op(normal)], [])
    const store = await Store.boot(db)
    expect(store.storageUnavailable).toBe(false)
    const result = store.dispatch({ type: 'createChild', parentId: null })!
    for (const o of result.ops) expect(o.op_id > normal).toBe(true)
  })

  it('boots from a null db with storage unavailable, and dispatch still works', async () => {
    const store = await Store.boot(null)
    expect(store.storageUnavailable).toBe(true)
    expect(store.dispatch({ type: 'createChild', parentId: null, title: 'x' })).not.toBeNull()
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['x'])
    await expect(store.flush()).resolves.toBeUndefined()
  })
})

describe('persistence', () => {
  it('dispatch, flush, reopen reproduces the tree', async () => {
    const { store, rootId } = await bootWithRoot()
    store.dispatch({ type: 'createChild', parentId: rootId, title: 'child' })
    store.dispatch({ type: 'createSibling', afterId: rootId, title: 'second' })
    store.dispatch({ type: 'setBody', id: rootId, body: 'notes' })
    await store.flush()

    const reopened = await Store.boot((await openDb())!)
    expect(reopened.tree.nodes).toEqual(store.tree.nodes)
    expect(reopened.tree.visibleRows(null).map((r) => [r.node.title, r.depth])).toEqual([
      ['root', 0],
      ['child', 1],
      ['second', 0],
    ])
  })

  it('writes each batch of ops with the nodes they touch, in one putBatch', async () => {
    const db = (await openDb())!
    const calls: string[] = []
    const spy: Db = {
      ...db,
      putBatch: async (ops, nodes) => {
        calls.push(`ops:${ops.length} nodes:${nodes.length}`)
        await db.putBatch(ops, nodes)
      },
    }
    const store = await Store.boot(spy)
    store.dispatch({ type: 'createChild', parentId: null, title: 'a' })
    await store.flush()
    expect(calls).toEqual(['ops:1 nodes:1'])
  })

  it('boots from nodes and meta without reading the op log', async () => {
    const db = (await openDb())!
    const loadAll = vi.fn(db.loadAll)
    const first = await Store.boot({ ...db, loadAll })
    first.dispatch({ type: 'createChild', parentId: null, title: 'a' })
    await first.flush()
    const second = await Store.boot({ ...db, loadAll })
    expect(second.tree.children(null).map((n) => n.title)).toEqual(['a'])
    expect(loadAll).not.toHaveBeenCalled()
  })

  it('collapses 50 setTitle keystrokes within 500 ms into one persisted op with the final title', async () => {
    const { store, db, rootId } = await bootWithRoot()
    const before = (await db.loadAll()).ops.length
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const start = Date.now()
    const word = 'abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwx'
    for (let i = 1; i <= 50; i++) {
      store.dispatch({ type: 'setTitle', id: rootId, title: word.slice(0, i) })
      vi.advanceTimersByTime(9)
    }
    expect(Date.now() - start).toBeLessThan(500)
    vi.advanceTimersByTime(500) // the buffer timer fires
    vi.useRealTimers()
    await store.flush()

    const all = await db.loadAll()
    const titleOps = all.ops.slice(before)
    expect(titleOps).toHaveLength(1)
    expect(titleOps[0]).toMatchObject({ kind: 'set', field: 'title', value: word, node_id: rootId })
    expect(titleOps[0].ts).toBe(start + 49 * 9)
    expect(all.nodes.find((n) => n.id === rootId)?.title).toBe(word)
  })

  it('does not write coalesced typing before the buffer flushes', async () => {
    const { store, db, rootId } = await bootWithRoot()
    const before = (await db.loadAll()).ops.length
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    store.dispatch({ type: 'setTitle', id: rootId, title: 'r' })
    vi.advanceTimersByTime(499)
    vi.useRealTimers()
    // Let any IndexedDB write that was started settle, without flushing the buffer.
    await new Promise((r) => setTimeout(r, 20))
    const all = await db.loadAll()
    expect(all.ops).toHaveLength(before)
    expect(all.nodes.find((n) => n.id === rootId)?.title).toBe('root')
  })

  it('keeps separate ops for keystrokes more than 500 ms apart', async () => {
    const { store, db, rootId } = await bootWithRoot()
    const before = (await db.loadAll()).ops.length
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    store.dispatch({ type: 'setTitle', id: rootId, title: 'a' })
    vi.advanceTimersByTime(600)
    store.dispatch({ type: 'setTitle', id: rootId, title: 'ab' })
    vi.useRealTimers()
    await store.flush()
    expect((await db.loadAll()).ops.slice(before).map((o) => o.value)).toEqual(['a', 'ab'])
  })

  it('a different command flushes the typing buffer first, keeping log order', async () => {
    const { store, db, rootId } = await bootWithRoot()
    const before = (await db.loadAll()).ops.length
    store.dispatch({ type: 'setTitle', id: rootId, title: 'ro' })
    store.dispatch({ type: 'setTitle', id: rootId, title: 'roo' })
    store.dispatch({ type: 'setBody', id: rootId, body: 'b' })
    store.dispatch({ type: 'createSibling', afterId: rootId, title: 'n' })
    await store.flush()
    const ops = (await db.loadAll()).ops.slice(before)
    expect(ops.map((o) => [o.kind, o.field ?? null, o.kind === 'set' ? o.value : null])).toEqual([
      ['set', 'title', 'roo'],
      ['set', 'body', 'b'],
      ['create', null, null],
    ])
  })
})

/** Wraps db so its next `failures` putBatch calls reject (as a closed connection would). */
function failing(db: Db, failures: number): Db & { calls: number } {
  const out = {
    ...db,
    calls: 0,
    putBatch: async (ops: Parameters<Db['putBatch']>[0], nodes: Parameters<Db['putBatch']>[1]) => {
      out.calls++
      if (failures > 0) {
        failures--
        throw new DOMException('The database connection is closing.', 'InvalidStateError')
      }
      await db.putBatch(ops, nodes)
    },
  }
  return out
}

describe('write failures', () => {
  it('a rejected write reopens the db once and persists that batch and everything behind it', async () => {
    const db = (await openDb())!
    const broken = failing(db, 1)
    const reopen = vi.fn(async () => openDb())
    const store = await Store.boot(broken, { reopen })
    store.dispatch({ type: 'createChild', parentId: null, title: 'a' })
    store.dispatch({ type: 'createChild', parentId: null, title: 'b' })
    store.dispatch({ type: 'createChild', parentId: null, title: 'c' })
    await store.flush()
    expect(reopen).toHaveBeenCalledTimes(1)
    expect(store.storageUnavailable).toBe(false)
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['a', 'b', 'c'])
    const reloaded = await Store.boot((await openDb())!)
    expect(reloaded.tree.children(null).map((n) => n.title)).toEqual(['a', 'b', 'c'])
    expect((await db.loadAll()).ops).toHaveLength(3)
  })

  it('two consecutive failures flip storageUnavailable, keep the tree, and a later good write drains the backlog', async () => {
    const db = (await openDb())!
    const reopened = failing(db, 1)
    const store = await Store.boot(failing(db, 1), { reopen: async () => reopened })
    const notified = vi.fn()
    store.subscribe(notified)
    store.dispatch({ type: 'createChild', parentId: null, title: 'a' })
    await store.flush()
    expect(store.storageUnavailable).toBe(true)
    expect(notified).toHaveBeenCalled()
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['a'])
    expect((await db.loadAll()).nodes).toEqual([])

    // The reopened connection works again: the next write takes the unsent batch with it.
    store.dispatch({ type: 'createChild', parentId: null, title: 'b' })
    await store.flush()
    expect(store.storageUnavailable).toBe(false)
    const reloaded = await Store.boot((await openDb())!)
    expect(reloaded.tree.children(null).map((n) => n.title)).toEqual(['a', 'b'])
    expect((await db.loadAll()).ops).toHaveLength(2)
  })

  it('a reopen that returns null also marks storage unavailable, losing nothing in the tree', async () => {
    const db = (await openDb())!
    const store = await Store.boot(failing(db, 5), { reopen: async () => null })
    store.dispatch({ type: 'createChild', parentId: null, title: 'a' })
    await store.flush()
    expect(store.storageUnavailable).toBe(true)
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['a'])
  })
})

describe('dispatch', () => {
  it('updates the tree and notifies subscribers synchronously, before any write completes', async () => {
    const db = (await openDb())!
    let writesDone = 0
    const slow: Db = {
      ...db,
      putBatch: async (ops, nodes) => {
        await db.putBatch(ops, nodes)
        writesDone++
      },
    }
    const store = await Store.boot(slow)
    const seen: number[] = []
    const unsubscribe = store.subscribe(() => seen.push(store.tree.nodes.size))
    store.dispatch({ type: 'createChild', parentId: null, title: 'a' })
    expect(seen).toEqual([1])
    expect(writesDone).toBe(0)
    unsubscribe()
    store.dispatch({ type: 'createChild', parentId: null, title: 'b' })
    expect(seen).toEqual([1])
    expect(writesDone).toBe(0)
    await store.flush()
    expect(writesDone).toBe(2)
  })

  it('a throwing subscriber cannot leave the write chain rejected', async () => {
    const db = (await openDb())!
    const store = await Store.boot(failing(db, 2), { reopen: async () => null })
    store.dispatch({ type: 'createChild', parentId: null, title: 'a' })
    // The storage-unavailable notify fires inside the chain; this subscriber throws there.
    store.subscribe(() => {
      throw new Error('subscriber broke')
    })
    await expect(store.flush()).resolves.toBeUndefined()
    expect(store.storageUnavailable).toBe(true)
  })

  it('replaces the tree on change and keeps it on a no-op', async () => {
    const store = await Store.boot(null)
    const t0 = store.tree
    store.dispatch({ type: 'createChild', parentId: null })
    expect(store.tree).not.toBe(t0)
    const t1 = store.tree
    expect(store.dispatch({ type: 'indent', id: t1.children(null)[0].id })).toBeNull()
    expect(store.tree).toBe(t1)
  })

  it('sets focus from the result and passes zoomId to the command', async () => {
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'a' })
    const a = store.tree.children(null)[0].id
    expect(store.focus).toEqual({ id: a, field: 'title', offset: 1 })
    store.dispatch({ type: 'createChild', parentId: a, title: 'b' })
    const b = store.tree.children(a)[0].id
    store.setZoom(a)
    expect(store.zoomId).toBe(a)
    // b is the first row in the zoomed view, so it cannot join with a.
    expect(store.dispatch({ type: 'joinWithPrevious', id: b })).toBeNull()
    store.setZoom(null)
    expect(store.dispatch({ type: 'joinWithPrevious', id: b })).not.toBeNull()
  })

  it('setFocus updates focus and notifies', async () => {
    const store = await Store.boot(null)
    const fn = vi.fn()
    store.subscribe(fn)
    store.setFocus({ id: 'x', field: 'body', offset: 3 })
    expect(store.focus).toEqual({ id: 'x', field: 'body', offset: 3 })
    expect(fn).toHaveBeenCalledTimes(1)
  })
})

describe('undo and redo', () => {
  it('undo of a createSibling removes it and redo restores it, persisted', async () => {
    const { store, db, rootId } = await bootWithRoot()
    store.dispatch({ type: 'createSibling', afterId: rootId, title: 'sib' })
    const sibId = store.tree.children(null)[1].id
    expect(store.undo()).not.toBeNull()
    expect(store.tree.children(null).map((n) => n.id)).toEqual([rootId])
    expect(store.redo()).not.toBeNull()
    expect(store.tree.children(null).map((n) => n.id)).toEqual([rootId, sibId])
    await store.flush()
    const reopened = await Store.boot((await openDb())!)
    expect(reopened.tree.children(null).map((n) => n.title)).toEqual(['root', 'sib'])
    const log = (await db.loadAll()).ops.filter((o) => o.node_id === sibId).map((o) => o.kind)
    expect(log).toEqual(['create', 'delete', 'undelete'])
  })

  it('returns null with nothing to undo or redo', async () => {
    const store = await Store.boot(null)
    expect(store.undo()).toBeNull()
    expect(store.redo()).toBeNull()
  })

  it('re-stamps undo and redo ops so they beat the ops they reverse, even in the same millisecond', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'a' })
    const id = store.tree.children(null)[0].id
    const forward = store.dispatch({ type: 'setTitle', id, title: 'b' })!
    const undone = store.undo()!
    expect(undone.ops).toHaveLength(1)
    expect(undone.ops[0].op_id).not.toBe(forward.inverse[0].op_id)
    expect(undone.ops[0].op_id > forward.ops[0].op_id).toBe(true)
    expect(undone.ops[0].ts).toBe(forward.ops[0].ts)
    expect(store.tree.nodes.get(id)?.title).toBe('a')
    const redone = store.redo()!
    expect(redone.ops[0].op_id > undone.ops[0].op_id).toBe(true)
    expect(store.tree.nodes.get(id)?.title).toBe('b')
  })

  it('undo restores the focus from before the command; redo the focus after', async () => {
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'a' })
    const a = store.tree.children(null)[0].id
    store.setFocus({ id: a, field: 'title', offset: 1 })
    store.dispatch({ type: 'createSibling', afterId: a })
    const sib = store.tree.children(null)[1].id
    store.undo()
    expect(store.focus).toEqual({ id: a, field: 'title', offset: 1 })
    store.redo()
    expect(store.focus).toEqual({ id: sib, field: 'title', offset: 0 })
  })

  it('a new dispatch clears the redo stack', async () => {
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'a' })
    store.undo()
    store.dispatch({ type: 'createChild', parentId: null, title: 'b' })
    expect(store.redo()).toBeNull()
  })
})

describe('undo grouping', () => {
  it('typing on one field within 500 ms is one undo entry, keeping the focus from before', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: '' })
    const id = store.tree.children(null)[0].id
    store.setFocus({ id, field: 'title', offset: 0 })
    for (const title of ['h', 'he', 'hel', 'hell', 'hello']) {
      store.dispatch({ type: 'setTitle', id, title })
      vi.advanceTimersByTime(50)
    }
    store.undo()
    expect(store.tree.nodes.get(id)?.title).toBe('')
    expect(store.focus).toEqual({ id, field: 'title', offset: 0 })
    store.redo()
    expect(store.tree.nodes.get(id)?.title).toBe('hello')
    expect(store.focus).toEqual({ id, field: 'title', offset: 5 })
    store.undo()
    store.undo()
    expect(store.tree.children(null)).toEqual([])
  })

  it('starts a new entry after 500 ms, on another field, or on another node', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: '' })
    const id = store.tree.children(null)[0].id
    store.dispatch({ type: 'setTitle', id, title: 'a' })
    vi.advanceTimersByTime(500)
    store.dispatch({ type: 'setTitle', id, title: 'ab' })
    store.dispatch({ type: 'setBody', id, body: 'x' })
    store.undo()
    expect(store.tree.nodes.get(id)).toMatchObject({ title: 'ab', body: '' })
    store.undo()
    expect(store.tree.nodes.get(id)?.title).toBe('a')
    store.undo()
    expect(store.tree.nodes.get(id)?.title).toBe('')
  })

  it('puts the caret where a text edit began on undo and where it ended on redo', async () => {
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'abef' })
    const id = store.tree.children(null)[0].id
    store.setFocus({ id, field: 'title', offset: 0 }) // stale: focus fired before the caret moved
    store.dispatch({ type: 'setTitle', id, title: 'abcdef' })
    store.undo()
    expect(store.focus).toEqual({ id, field: 'title', offset: 2 })
    store.redo()
    expect(store.focus).toEqual({ id, field: 'title', offset: 4 })
  })

  it('another command between keystrokes ends the group', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: '' })
    const id = store.tree.children(null)[0].id
    store.dispatch({ type: 'setTitle', id, title: 'a' })
    store.dispatch({ type: 'setCollapsed', id, collapsed: true })
    store.dispatch({ type: 'setTitle', id, title: 'ab' })
    store.undo()
    expect(store.tree.nodes.get(id)).toMatchObject({ title: 'a', collapsed: true })
  })

  it('typing right after an undo does not merge into the entry below it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: '' })
    const id = store.tree.children(null)[0].id
    store.dispatch({ type: 'setTitle', id, title: 'a' })
    store.undo()
    store.dispatch({ type: 'setTitle', id, title: 'b' })
    store.undo()
    expect(store.tree.nodes.get(id)?.title).toBe('')
    expect(store.tree.children(null)).toHaveLength(1)
  })
  it('a dispatch without history ends the typing group', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: '' })
    const id = store.tree.children(null)[0].id
    store.dispatch({ type: 'setTitle', id, title: 'a' })
    store.dispatch({ type: 'createChild', parentId: null }, { history: false })
    store.dispatch({ type: 'setTitle', id, title: 'ab' })
    store.undo()
    expect(store.tree.nodes.get(id)?.title).toBe('a')
  })
})

describe('dispatch without history', () => {
  it('applies and persists the command but leaves nothing to undo', async () => {
    const db = (await openDb())!
    const store = await Store.boot(db)
    store.dispatch({ type: 'createChild', parentId: null, title: 'a' })
    store.undo()
    expect(store.dispatch({ type: 'createChild', parentId: null }, { history: false })).not.toBeNull()
    expect(store.tree.children(null)).toHaveLength(1)
    expect(store.undo()).toBeNull()
    expect(store.redo()).not.toBeNull()
    await store.flush()
    const reopened = await Store.boot((await openDb())!)
    expect(reopened.tree.children(null)).toHaveLength(2)
  })
})

describe('held scaffolds', () => {
  /** A store on a fresh database holding one scaffold row at the root, written out. */
  async function bootWithScaffold() {
    const db = (await openDb())!
    const store = await Store.boot(db)
    const id = store.dispatch({ type: 'createChild', parentId: null }, { history: false, held: true })!.focus!.id
    await store.flush()
    return { store, db, id }
  }

  const remoteCreate = (id: string, parent_id: string | null, title: string): Op => ({
    op_id: `R${id}`,
    device_id: 'other',
    node_id: id,
    kind: 'create',
    value: { parent_id, rank: 'm', title },
    ts: Date.now(),
  })

  it('keeps a held create out of the outbox, in IndexedDB and across a reload', async () => {
    const { store, db, id } = await bootWithScaffold()
    expect(store.tree.nodes.get(id)?.deleted_at).toBeNull()
    expect(store.isHeld(id)).toBe(true)
    expect(store.undo()).toBeNull()
    expect(await db.outbox()).toEqual([])
    expect((await db.loadAll()).ops.map((o) => [o.node_id, o.synced])).toEqual([[id, 2]])

    const reloaded = await Store.boot((await openDb())!)
    expect(reloaded.isHeld(id)).toBe(true)
    expect(reloaded.tree.nodes.has(id)).toBe(true)
  })

  it('a setTitle on the scaffold releases its create in the same write, ahead of the set', async () => {
    const { store, db, id } = await bootWithScaffold()
    const calls: number[] = []
    const putBatch = db.putBatch
    db.putBatch = async (ops, nodes, opts) => {
      calls.push(ops.length)
      await putBatch(ops, nodes, opts)
    }
    store.dispatch({ type: 'setTitle', id, title: 'typed' })
    await store.flush()
    expect(store.isHeld(id)).toBe(false)
    expect(calls).toEqual([1])
    expect((await db.outbox()).map((o) => [o.node_id, o.kind])).toEqual([
      [id, 'create'],
      [id, 'set'],
    ])
  })

  it('a createChild under the scaffold releases it', async () => {
    const { store, db, id } = await bootWithScaffold()
    const child = store.dispatch({ type: 'createChild', parentId: id, title: 'kid' })!.focus!.id
    await store.flush()
    expect(store.isHeld(id)).toBe(false)
    expect((await db.outbox()).map((o) => o.node_id)).toEqual([id, child])
  })

  it('an indent under the scaffold releases it', async () => {
    const { store, db, id } = await bootWithScaffold()
    const next = store.dispatch({ type: 'createSibling', afterId: id, title: 'next' })!.focus!.id
    await store.flush()
    expect(store.isHeld(id)).toBe(true)
    store.dispatch({ type: 'indent', id: next })
    await store.flush()
    expect(store.isHeld(id)).toBe(false)
    const out = await db.outbox()
    expect(out[0]).toMatchObject({ node_id: id, kind: 'create' })
    expect(out.some((o) => o.field === 'parent_id' && o.value === id)).toBe(true)
  })

  it('purging removes the row and its op from the tree and IndexedDB, with no op', async () => {
    const { store, db, id } = await bootWithScaffold()
    expect(store.purgeScaffold(id)).toBe(true)
    expect(store.tree.nodes.has(id)).toBe(false)
    expect(store.tree.children(null)).toEqual([])
    await store.flush()
    const all = await db.loadAll()
    expect(all.nodes).toEqual([])
    expect(all.ops).toEqual([])
  })

  it('never purges a released scaffold', async () => {
    const { store, id } = await bootWithScaffold()
    store.dispatch({ type: 'setTitle', id, title: 'x' })
    store.dispatch({ type: 'setTitle', id, title: '' })
    expect(store.purgeScaffold(id)).toBe(false)
    expect(store.tree.nodes.has(id)).toBe(true)
    await store.flush()
  })

  it('a pull that brings other live rows into its view purges an unused scaffold', async () => {
    const { store, db, id } = await bootWithScaffold()
    store.applyRemote([remoteCreate('THEIRS', null, 'theirs')])
    expect(store.tree.nodes.has(id)).toBe(false)
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['theirs'])
    await store.flush()
    expect((await db.loadAll()).nodes.map((n) => n.id)).toEqual(['THEIRS'])
    expect(await db.outbox()).toEqual([])
  })

  it('a snapshot that brings other live rows into its view purges an unused scaffold', async () => {
    const { store, id } = await bootWithScaffold()
    const stamp = { ts: 1, op_id: 'S1' }
    store.mergeSnapshot([{ ...store.tree.stored(id)!, id: 'SNAP', title: 'snap', _ts: { title: stamp, parent_id: stamp, rank: stamp } }])
    expect(store.tree.nodes.has(id)).toBe(false)
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['snap'])
    await store.flush()
  })

  it('a pull into another view leaves the scaffold held', async () => {
    const store = await Store.boot((await openDb())!)
    const leaf = store.dispatch({ type: 'createChild', parentId: null, title: 'leaf' })!.focus!.id
    const id = store.dispatch({ type: 'createChild', parentId: leaf }, { history: false, held: true })!.focus!.id
    store.applyRemote([remoteCreate('THEIRS', null, 'theirs')])
    expect(store.isHeld(id)).toBe(true)
    expect(store.tree.children(leaf).map((n) => n.id)).toEqual([id])
    await store.flush()
  })
})

describe('useStore', () => {
  it('re-renders with the selected value when the store changes', async () => {
    const store = await Store.boot(null)
    const { result } = renderHook(() => useStore(store, (s) => s.tree))
    const before = result.current
    act(() => {
      store.dispatch({ type: 'createChild', parentId: null, title: 'a' })
    })
    expect(result.current).not.toBe(before)
    expect(result.current.children(null).map((n) => n.title)).toEqual(['a'])
  })
})

/** A pulled op from another device. */
function remote(op_id: string, node_id: string, field: 'title' | 'body', value: string, ts: number): Op {
  return { op_id, device_id: 'other', node_id, kind: 'set', field, value, ts }
}

describe('applyRemote', () => {
  it('applies a newer op, notifies once, reports the changed node, and persists it as remote', async () => {
    const { store, db, rootId } = await bootWithRoot()
    const fn = vi.fn()
    store.subscribe(fn)
    const t0 = store.tree
    const op = remote('ZZ1', rootId, 'title', 'from afar', Date.now() + 10_000)
    expect(store.applyRemote([op, remote('ZZ2', rootId, 'body', 'b', Date.now() + 10_000)])).toEqual({
      changed: [rootId],
      applied: 2,
    })
    expect(fn).toHaveBeenCalledTimes(1)
    expect(store.tree).not.toBe(t0)
    expect(store.tree.nodes.get(rootId)).toMatchObject({ title: 'from afar', body: 'b' })
    await store.flush()
    const all = await db.loadAll()
    expect(all.ops.filter((o) => o.origin === 'remote').map((o) => [o.op_id, o.synced])).toEqual([
      ['ZZ1', 1],
      ['ZZ2', 1],
    ])
    expect(all.nodes.find((n) => n.id === rootId)?._ts.title).toEqual({ ts: op.ts, op_id: 'ZZ1' })
    expect((await db.outbox()).every((o) => o.device_id !== 'other')).toBe(true)
  })

  it('an op older than the focused field\'s stamp loses, but is still logged', async () => {
    const { store, db, rootId } = await bootWithRoot()
    store.setFocus({ id: rootId, field: 'title', offset: 0 })
    const typed = store.dispatch({ type: 'setTitle', id: rootId, title: 'mine' })!
    const fn = vi.fn()
    store.subscribe(fn)
    const t0 = store.tree
    expect(store.applyRemote([remote('00STALE', rootId, 'title', 'theirs', typed.ops[0].ts - 1)])).toEqual({
      changed: [],
      applied: 1,
    })
    expect(store.tree.nodes.get(rootId)?.title).toBe('mine')
    expect(store.tree).toBe(t0)
    expect(fn).not.toHaveBeenCalled()
    await store.flush()
    expect((await db.loadAll()).ops.map((o) => o.op_id)).toContain('00STALE')
  })

  it('never pushes undo entries and leaves the typing group intact', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: '' })
    store.dispatch({ type: 'createChild', parentId: null, title: 'other' })
    const [a, b] = store.tree.children(null).map((n) => n.id)
    store.dispatch({ type: 'setTitle', id: a, title: 'h' })
    vi.advanceTimersByTime(50)
    store.applyRemote([remote('ZZ1', b, 'title', 'renamed', Date.now() + 1)])
    vi.advanceTimersByTime(50)
    store.dispatch({ type: 'setTitle', id: a, title: 'he' })
    store.undo()
    expect(store.tree.nodes.get(a)?.title).toBe('')
    expect(store.tree.nodes.get(b)?.title).toBe('renamed')
    store.undo()
    store.undo()
    expect(store.tree.children(null)).toEqual([])
    expect(store.undo()).toBeNull()
  })

  it('typing after a pulled op from a clock running ahead is stamped past it, and undo still wins', async () => {
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'mine' })
    const id = store.tree.children(null)[0].id
    const ahead = Date.now() + 60_000
    store.applyRemote([remote('ZZ1', id, 'title', 'theirs', ahead)])
    const typed = store.dispatch({ type: 'setTitle', id, title: 'mine!' })!
    expect(typed.ops[0].ts).toBe(ahead + 1)
    expect(store.tree.nodes.get(id)?.title).toBe('mine!')
    const undone = store.undo()!
    expect(undone.ops[0].ts).toBeGreaterThan(ahead + 1)
    expect(store.tree.nodes.get(id)?.title).toBe('theirs')
    store.redo()
    expect(store.tree.nodes.get(id)?.title).toBe('mine!')
  })

  it('a join after a pulled title from a clock running ahead keeps the merged title and the joined text', async () => {
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'mine' })
    store.dispatch({ type: 'createChild', parentId: null, title: ' and more' })
    const [a, b] = store.tree.children(null).map((n) => n.id)
    const ahead = Date.now() + 60_000
    store.applyRemote([remote('ZZ1', a, 'title', 'theirs', ahead)])
    const joined = store.dispatch({ type: 'joinWithPrevious', id: b })!
    expect(joined.ops.every((op) => op.ts === ahead + 1)).toBe(true)
    expect(store.tree.nodes.get(a)?.title).toBe('theirs and more')
    expect(store.tree.nodes.get(b)?.deleted_at).not.toBeNull()
  })

  it('a split after a pulled title from a clock running ahead keeps both halves', async () => {
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'x' })
    const a = store.tree.children(null)[0].id
    store.applyRemote([remote('ZZ1', a, 'title', 'headtail', Date.now() + 60_000)])
    store.dispatch({ type: 'splitTitle', id: a, offset: 4 })
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['head', 'tail'])
  })

  it('own ops echoed back from a pull are no-ops, before and after a reload', async () => {
    const { store, db, rootId } = await bootWithRoot()
    const typed = store.dispatch({ type: 'setTitle', id: rootId, title: 'mine' })!
    await store.flush()
    const fn = vi.fn()
    store.subscribe(fn)
    const t0 = store.tree
    expect(store.applyRemote(typed.ops)).toEqual({ changed: [], applied: 0 })
    expect(store.tree).toBe(t0)
    expect(fn).not.toHaveBeenCalled()
    await store.flush()
    expect((await db.loadAll()).ops.find((o) => o.op_id === typed.ops[0].op_id)?.origin).toBe('local')

    const reloaded = await Store.boot((await openDb())!)
    const t1 = reloaded.tree
    expect(reloaded.applyRemote(typed.ops)).toEqual({ changed: [], applied: 0 })
    expect(reloaded.tree).toBe(t1)
  })

  it('writes buffered typing before the remote batch, so no node lands ahead of its op', async () => {
    const { store, db, rootId } = await bootWithRoot()
    store.dispatch({ type: 'setTitle', id: rootId, title: 'typed' })
    store.applyRemote([remote('ZZ1', rootId, 'body', 'b', Date.now() + 10_000)])
    await new Promise((r) => setTimeout(r, 20)) // writes settle; the typing timer has not fired
    const all = await db.loadAll()
    expect(all.nodes.find((n) => n.id === rootId)).toMatchObject({ title: 'typed', body: 'b' })
    expect((await db.outbox()).map((o) => o.value)).toContain('typed')
  })
})

describe('persisted stamps', () => {
  it('stamps survive a reload: an op older than the stored edit still loses', async () => {
    const { store, rootId } = await bootWithRoot()
    const typed = store.dispatch({ type: 'setTitle', id: rootId, title: 'mine' })!
    await store.flush()
    const reloaded = await Store.boot((await openDb())!)
    expect(reloaded.tree.fieldTs.get(rootId)?.title).toEqual({ ts: typed.ops[0].ts, op_id: typed.ops[0].op_id })
    reloaded.applyRemote([remote('00STALE', rootId, 'title', 'theirs', typed.ops[0].ts - 1)])
    expect(reloaded.tree.nodes.get(rootId)?.title).toBe('mine')
  })

  it('restamp lowers a clamped op\'s stamps in memory and on disk', async () => {
    const { store, db, rootId } = await bootWithRoot()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 3_600_000) // a clock an hour fast
    const typed = store.dispatch({ type: 'setTitle', id: rootId, title: 'mine' })!
    vi.useRealTimers()
    await store.flush()
    const clamped = typed.ops[0].ts - 3_000_000
    const restamped = await db.markSynced([typed.ops[0].op_id], { [typed.ops[0].op_id]: clamped })
    store.restamp(restamped)
    expect(store.tree.fieldTs.get(rootId)?.title.ts).toBe(clamped)
    await store.flush()
    const reloaded = await Store.boot((await openDb())!)
    expect(reloaded.tree.fieldTs.get(rootId)?.title.ts).toBe(clamped)
    reloaded.applyRemote([remote('ZZ1', rootId, 'title', 'theirs', clamped + 1)])
    expect(reloaded.tree.nodes.get(rootId)?.title).toBe('theirs')
  })
})

describe('picker', () => {
  it('setPicker notifies only on change', async () => {
    const { store, rootId } = await bootWithRoot()
    const fn = vi.fn()
    store.subscribe(fn)
    store.setPicker(rootId)
    expect(store.picker).toBe(rootId)
    expect(fn).toHaveBeenCalledTimes(1)
    store.setPicker(rootId)
    expect(fn).toHaveBeenCalledTimes(1)
    store.setPicker(null)
    expect(store.picker).toBeNull()
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('setFocus(null) leaves the picker open', async () => {
    const { store, rootId } = await bootWithRoot()
    store.setPicker(rootId)
    store.setFocus(null)
    expect(store.picker).toBe(rootId)
  })

  it('closes when its node is deleted locally', async () => {
    const { store, rootId } = await bootWithRoot()
    store.dispatch({ type: 'createSibling', afterId: rootId, title: 'other' })
    store.setPicker(rootId)
    store.dispatch({ type: 'deleteNode', id: rootId })
    expect(store.picker).toBeNull()
  })

  it('stays open when another node changes', async () => {
    const { store, rootId } = await bootWithRoot()
    store.setPicker(rootId)
    store.dispatch({ type: 'setTitle', id: rootId, title: 'renamed' })
    expect(store.picker).toBe(rootId)
  })

  it('closes when its node is deleted remotely', async () => {
    const { store, rootId } = await bootWithRoot()
    store.setPicker(rootId)
    store.applyRemote([{ op_id: 'ZZDEL', device_id: 'other', node_id: rootId, kind: 'delete', ts: Date.now() + 10_000 }])
    expect(store.picker).toBeNull()
  })
})

describe('log drawers', () => {
  it('open, close and toggle per row, notifying only on change, a new set each time', async () => {
    const { store, rootId } = await bootWithRoot()
    const fn = vi.fn()
    store.subscribe(fn)
    const before = store.openDrawers
    store.openDrawer(rootId)
    expect(store.openDrawers.has(rootId)).toBe(true)
    expect(store.openDrawers).not.toBe(before)
    store.openDrawer(rootId)
    expect(fn).toHaveBeenCalledTimes(1)
    store.toggleDrawer(rootId)
    expect(store.openDrawers.has(rootId)).toBe(false)
    store.closeDrawer(rootId)
    expect(fn).toHaveBeenCalledTimes(2)
    store.toggleDrawer(rootId)
    expect(store.openDrawers.has(rootId)).toBe(true)
  })

  it('a note focus opens its row\'s drawer', async () => {
    const { store, rootId } = await bootWithRoot()
    const entryId = store.addNote(rootId)!
    store.setFocus({ kind: 'note', id: rootId, entryId })
    expect(store.openDrawers.has(rootId)).toBe(true)
  })
})

describe('teleport', () => {
  it('setTeleport notifies only on change', async () => {
    const { store, rootId } = await bootWithRoot()
    const fn = vi.fn()
    store.subscribe(fn)
    store.setTeleport(rootId)
    expect(store.teleport).toBe(rootId)
    expect(fn).toHaveBeenCalledTimes(1)
    store.setTeleport(rootId)
    expect(fn).toHaveBeenCalledTimes(1)
    store.setTeleport(null)
    expect(store.teleport).toBeNull()
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('setFocus(null) leaves the palette open', async () => {
    const { store, rootId } = await bootWithRoot()
    store.setTeleport(rootId)
    store.setFocus(null)
    expect(store.teleport).toBe(rootId)
  })

  it('closes when its row is deleted locally', async () => {
    const { store, rootId } = await bootWithRoot()
    store.dispatch({ type: 'createSibling', afterId: rootId, title: 'other' })
    store.setTeleport(rootId)
    store.dispatch({ type: 'deleteNode', id: rootId })
    expect(store.teleport).toBeNull()
  })

  it('opening it closes the picker, in one notification', async () => {
    const { store, rootId } = await bootWithRoot()
    store.setPicker(rootId)
    const fn = vi.fn()
    store.subscribe(fn)
    store.setTeleport(rootId)
    expect(store.teleport).toBe(rootId)
    expect(store.picker).toBeNull()
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('opening the picker closes it, in one notification', async () => {
    const { store, rootId } = await bootWithRoot()
    store.setTeleport(rootId)
    const fn = vi.fn()
    store.subscribe(fn)
    store.setPicker(rootId)
    expect(store.picker).toBe(rootId)
    expect(store.teleport).toBeNull()
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('closes when its row is deleted remotely', async () => {
    const { store, rootId } = await bootWithRoot()
    store.setTeleport(rootId)
    store.applyRemote([{ op_id: 'ZZDEL', device_id: 'other', node_id: rootId, kind: 'delete', ts: Date.now() + 10_000 }])
    expect(store.teleport).toBeNull()
  })
})

describe('auth and sync state', () => {
  it('start ok and synced; setters change the value and notify only on change', async () => {
    const store = await Store.boot(null)
    expect(store.auth).toBe('ok')
    expect(store.sync).toBe('synced')
    const fn = vi.fn()
    store.subscribe(fn)
    store.setAuth('signed_out')
    store.setAuth('signed_out')
    store.setSync('offline')
    expect(store.auth).toBe('signed_out')
    expect(store.sync).toBe('offline')
    expect(fn).toHaveBeenCalledTimes(2)
  })
})

describe('notes', () => {
  it('addNote adds an empty entry with a fresh ULID as one undo step, and returns its id', async () => {
    const { store, rootId } = await bootWithRoot()
    const entryId = store.addNote(rootId)!
    expect(entryId).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
    expect(liveLog(store.tree.nodes.get(rootId)!).map((e) => [e.id, e.text])).toEqual([[entryId, '']])
    store.undo()
    expect(liveLog(store.tree.nodes.get(rootId)!)).toEqual([])
    store.redo()
    expect(liveLog(store.tree.nodes.get(rootId)!).map((e) => e.id)).toEqual([entryId])
    await store.flush()
  })

  it('addNote returns null for a missing or deleted node', async () => {
    const { store, rootId } = await bootWithRoot()
    expect(store.addNote('nope')).toBeNull()
    store.dispatch({ type: 'deleteNode', id: rootId })
    expect(store.addNote(rootId)).toBeNull()
    await store.flush()
  })

  it('setNoteText and deleteNote are each one undo step', async () => {
    const { store, rootId } = await bootWithRoot()
    const e = store.addNote(rootId)!
    store.setNoteText(rootId, e, 'called the plumber')
    store.deleteNote(rootId, e)
    expect(liveLog(store.tree.nodes.get(rootId)!)).toEqual([])
    store.undo()
    expect(liveLog(store.tree.nodes.get(rootId)!).map((x) => x.text)).toEqual(['called the plumber'])
    store.undo()
    expect(liveLog(store.tree.nodes.get(rootId)!).map((x) => x.text)).toEqual([''])
    await store.flush()
  })

  it('discardNote tombstones an empty entry, syncs it, and takes its add off the undo stack', async () => {
    const { store, db, rootId } = await bootWithRoot()
    const e = store.addNote(rootId)!
    store.discardNote(rootId, e)
    expect(liveLog(store.tree.nodes.get(rootId)!)).toEqual([])
    expect(store.tree.nodes.get(rootId)!.log.map((x) => [x.id, x.deleted])).toEqual([[e, true]])
    await store.flush()
    const logOps = (await db.outbox()).filter((o) => o.node_id === rootId && o.field === 'log')
    expect(logOps.map((o) => (o.value as Array<{ id: string; deleted: boolean }>).map((x) => [x.id, x.deleted]))).toEqual([
      [[e, false]],
      [[e, true]],
    ])
    // The next undo reverses the step before the add: the root's create.
    store.undo()
    expect(store.tree.nodes.get(rootId)!.deleted_at).not.toBeNull()
    expect(store.redo()).not.toBeNull()
    expect(store.redo()).toBeNull()
    await store.flush()
  })

  it('discardNote leaves the undo stack alone when the add is not the top step', async () => {
    const { store, rootId } = await bootWithRoot()
    const e = store.addNote(rootId)!
    store.dispatch({ type: 'setTitle', id: rootId, title: 'renamed' })
    store.discardNote(rootId, e)
    store.undo()
    expect(store.tree.nodes.get(rootId)!.title).toBe('root')
    expect(store.tree.nodes.get(rootId)!.deleted_at).toBeNull()
    await store.flush()
  })
})

describe('reloadLogs', () => {
  it('applies unsent note edits again on top of the snapshot: pending ops and queued writes', async () => {
    const { store, rootId } = await bootWithRoot()
    const a = store.addNote(rootId)! // stays queued: not flushed
    const pending: Op = {
      op_id: 'P1', device_id: store.deviceId, node_id: rootId, kind: 'set', field: 'log', ts: 1,
      value: [{ id: 'B', at: '[2026-11-20 Thu 08:00]', text: 'from the outbox', deleted: false }],
    }
    const { _ts, ...node } = store.tree.stored(rootId)!
    store.reloadLogs([{ ...node, log: [], _ts }], [pending])
    expect(new Set(liveLog(store.tree.nodes.get(rootId)!).map((e) => e.id))).toEqual(new Set([a, 'B']))
    await store.flush()
  })

  it("replaces each local node's log and log stamp with the snapshot's, skips nodes not here, and persists", async () => {
    const { store, db, rootId } = await bootWithRoot()
    // A stray entry the snapshot does not have, already synced (as an older build left it).
    store.addNote(rootId)
    await store.flush()
    await db.markSynced((await db.outbox()).map((o) => o.op_id))
    const snap = (id: string): StoredNode => {
      const { _ts, ...node } = store.tree.stored(rootId)!
      return {
        ...node,
        id,
        title: 'ignored',
        log: [
          { id: 'E2', at: '[2026-11-23 Mon 10:00]', text: 'two', deleted: false, ts: 50, op_id: 'S2' },
          { id: 'E1', at: '[2026-11-22 Sun 09:00]', text: 'one', deleted: false, ts: 40, op_id: 'S1' },
        ],
        _ts: { ..._ts, log: { ts: 50, op_id: 'S2' } },
      }
    }
    const { changed } = store.reloadLogs([snap(rootId), snap('elsewhere')])
    expect(changed).toEqual([rootId])
    const node = store.tree.nodes.get(rootId)!
    expect(node.title).toBe('root')
    expect(node.log.map((e) => [e.id, e.text, e.ts, e.op_id])).toEqual([
      ['E1', 'one', 40, 'S1'],
      ['E2', 'two', 50, 'S2'],
    ])
    expect(store.tree.fieldTs.get(rootId)!.log).toEqual({ ts: 50, op_id: 'S2' })
    expect(store.tree.nodes.has('elsewhere')).toBe(false)
    await store.flush()
    const again = await Store.boot((await openDb())!)
    expect(again.tree.nodes.get(rootId)!.log.map((e) => e.id)).toEqual(['E1', 'E2'])
    expect((await db.loadAll()).nodes.map((n) => n.id)).not.toContain('elsewhere')
  })
})

describe('mergeSnapshot notes', () => {
  // Two notes stamped well before the node's newest log write (ts 100).
  const notes = [
    { id: 'E1', at: '[2026-11-22 Sun 09:00]', text: 'one', deleted: false, ts: 40, op_id: 'S1' },
    { id: 'E2', at: '[2026-11-23 Mon 10:00]', text: 'two', deleted: false, ts: 50, op_id: 'S2' },
  ]
  const newest = { ts: 100, op_id: 'S9' }
  // Another device's edit of E1, stamped between E1's own stamp and the newest.
  const edit: Op = {
    op_id: 'S5', device_id: 'other', node_id: '', kind: 'set', field: 'log', ts: 70,
    value: [{ id: 'E1', at: '[2026-11-22 Sun 09:00]', text: 'edited', deleted: false }],
  }

  it('a node new here keeps each note’s own stamp, so a later edit between them wins', async () => {
    const { store, rootId } = await bootWithRoot()
    const { _ts, ...template } = store.tree.stored(rootId)!
    void _ts
    const early = { ts: 10, op_id: 'S0' }
    const { changed } = store.mergeSnapshot([
      { ...template, id: 'SNAP', title: 'snap', log: notes, _ts: { title: early, parent_id: early, rank: early, log: newest } },
    ])
    expect(changed).toEqual(['SNAP'])
    const node = store.tree.nodes.get('SNAP')!
    expect(node.log.map((e) => [e.id, e.ts, e.op_id])).toEqual([['E1', 40, 'S1'], ['E2', 50, 'S2']])
    expect(store.tree.fieldTs.get('SNAP')!.log).toEqual(newest)
    store.applyRemote([{ ...edit, node_id: 'SNAP' }])
    expect(store.tree.nodes.get('SNAP')!.log.map((e) => [e.id, e.text])).toEqual([['E1', 'edited'], ['E2', 'two']])
    await store.flush()
  })

  it('a node already here merges each note at its own stamp, so a later edit between them wins', async () => {
    const { store, rootId } = await bootWithRoot()
    const { _ts, ...node } = store.tree.stored(rootId)!
    const { changed } = store.mergeSnapshot([{ ...node, log: notes, _ts: { log: newest } }])
    expect(changed).toEqual([rootId])
    expect(store.tree.nodes.get(rootId)!.log.map((e) => [e.id, e.ts, e.op_id])).toEqual([['E1', 40, 'S1'], ['E2', 50, 'S2']])
    // The local create stamped the log field later than the snapshot's newest: it stays.
    expect(store.tree.fieldTs.get(rootId)!.log).toEqual(_ts.log)
    store.applyRemote([{ ...edit, node_id: rootId }])
    expect(store.tree.nodes.get(rootId)!.log.map((e) => [e.id, e.text])).toEqual([['E1', 'edited'], ['E2', 'two']])
    await store.flush()
  })
})

describe('notes panel', () => {
  it('opens and closes the notes panel', async () => {
    const { store, rootId: a } = await bootWithRoot()
    store.openNotesPanel(a)
    expect(store.notesPanel).toBe(a)
    store.closeNotesPanel()
    expect(store.notesPanel).toBeNull()
  })

  it('a note focus on the panel row leaves openDrawers alone', async () => {
    const { store, rootId: a } = await bootWithRoot()
    store.openNotesPanel(a)
    const entryId = store.addNote(a)!
    store.setFocus({ kind: 'note', id: a, entryId })
    expect(store.openDrawers.has(a)).toBe(false)
  })

  it('a note focus on another row still opens its drawer', async () => {
    const { store, rootId: a } = await bootWithRoot()
    store.dispatch({ type: 'createSibling', afterId: a, title: 'b' })
    const b = store.tree.children(null)[1].id
    store.openNotesPanel(a)
    const entryId = store.addNote(b)!
    store.setFocus({ kind: 'note', id: b, entryId })
    expect(store.openDrawers.has(b)).toBe(true)
  })

  it('deleting the panel row closes the panel', async () => {
    const { store, rootId: a } = await bootWithRoot()
    store.openNotesPanel(a)
    store.dispatch({ type: 'deleteNode', id: a })
    expect(store.notesPanel).toBeNull()
  })

  it('a pulled delete of the panel row closes the panel, in one notification', async () => {
    const { store, rootId: a } = await bootWithRoot()
    store.openNotesPanel(a)
    const fn = vi.fn()
    store.subscribe(fn)
    store.applyRemote([remote('ZZ1', a, 'title', 'x', Date.now() + 10_000), { op_id: 'ZZ2', device_id: 'other', node_id: a, kind: 'set', field: 'deleted_at', value: Date.now() + 10_000, ts: Date.now() + 10_000 } as Op])
    expect(store.tree.nodes.get(a)?.deleted_at).not.toBeNull()
    expect(store.notesPanel).toBeNull()
    expect(fn).toHaveBeenCalledTimes(1)
  })
})
