import { openDB, type IDBPDatabase, type IDBPTransaction } from 'idb'
import type { Node, Op, StoredNode } from '../model/types'

/** Where an op came from: typed here, or pulled from the server. */
export type Origin = 'local' | 'remote'

/**
 * An op as the `ops` store holds it. `synced` is a number so it can be
 * indexed: 0 waits in the outbox, 1 is on the server (or pulled from it),
 * 2 is held: a scaffold row's create, kept out of the outbox until a local
 * op uses the row (or purged with it).
 */
export type OpRecord = Op & { origin: Origin; synced: 0 | 1 | 2 }

export type PutOptions = {
  /** Store these ops held (synced 2), out of the outbox. */
  held?: boolean
  /** op_ids of held ops to release into the outbox (synced 0) in the same transaction. */
  release?: string[]
}

export type Db = {
  /** Everything, ops sorted by ts. Boot does not need the op log; tests and sync do. */
  loadAll(): Promise<{ nodes: StoredNode[]; ops: OpRecord[]; meta: Record<string, string> }>
  /** What boot needs: the nodes (with their stamps) and the meta rows, without reading the op log. */
  loadNodesAndMeta(): Promise<{ nodes: StoredNode[]; meta: Record<string, string> }>
  /** The id of every op in the log, local and remote; keys only. */
  opIds(): Promise<string[]>
  /**
   * Local ops and the nodes they touch, in one transaction over both stores:
   * all of it lands, or none. Ops are stored unsynced, so they join the
   * outbox, unless `held`; `release` moves held ops into the outbox in the
   * same transaction.
   */
  putBatch(ops: Op[], nodes: Array<StoredNode | Node>, opts?: PutOptions): Promise<void>
  /** Held ops (scaffold creates), in op_id order. */
  heldOps(): Promise<Op[]>
  /** Deletes node rows and ops outright, in one transaction (an unused scaffold leaving no trace). */
  purge(nodeIds: string[], opIds: string[]): Promise<void>
  /**
   * Pulled ops and the nodes they changed, in one transaction. Ops are stored
   * as remote and synced; an op_id already in the log is left as it is (an
   * echo of our own op stays local).
   */
  putRemote(ops: Op[], nodes: StoredNode[]): Promise<void>
  /** Local ops not yet accepted by the server, in op_id order, at most `limit`. */
  outbox(limit?: number): Promise<Op[]>
  /**
   * Marks ops synced in one transaction. `restamps` holds the ts the server
   * stored for ops it clamped; those ops get the new ts and are returned
   * (with it) so the caller can re-stamp the tree.
   */
  markSynced(opIds: string[], restamps?: Record<string, number>): Promise<Op[]>
  setMeta(key: string, value: string): Promise<void>
  getMeta(key: string): Promise<string | undefined>
  deleteMeta(key: string): Promise<void>
}

const VERSION = 3

/** The op without the store's bookkeeping fields. */
function bare(record: OpRecord): Op {
  const { origin: _origin, synced: _synced, ...op } = record
  return op
}

/**
 * Runs body inside a readwrite transaction and resolves when it commits.
 * Every request settles (an abort rejects them all); each is observed as it
 * is made. A request that throws synchronously (a bad key) does not abort
 * on its own, so it aborts the transaction: nothing may land.
 */
async function inTx<T>(
  db: IDBPDatabase,
  stores: string[],
  body: (tx: IDBPTransaction<unknown, string[], 'readwrite'>, track: <P>(p: Promise<P>) => Promise<P>) => Promise<T>,
): Promise<T> {
  const tx = db.transaction(stores, 'readwrite')
  const pending: Promise<unknown>[] = []
  const track = <P>(p: Promise<P>): Promise<P> => {
    p.catch(() => {})
    pending.push(p)
    return p
  }
  track(tx.done)
  try {
    const out = await body(tx, track)
    await Promise.all(pending)
    return out
  } catch (err) {
    try {
      tx.abort()
    } catch {
      // Already finished or aborted.
    }
    throw err
  }
}

/**
 * Opens the local database (`organon`, or `organon-local` for the browser-only backend), or returns
 * null when storage is unavailable so the app can still start.
 */
export async function openDb(name = 'organon'): Promise<Db | null> {
  try {
    // Inside the try: in some private modes merely reading the global throws.
    if (globalThis.indexedDB === undefined) return null
    let db: IDBPDatabase | undefined
    db = await openDB(name, VERSION, {
      upgrade(d, oldVersion, _newVersion, tx) {
        if (oldVersion < 1) {
          d.createObjectStore('nodes', { keyPath: 'id' })
          d.createObjectStore('ops', { keyPath: 'op_id' }).createIndex('ts', 'ts')
          d.createObjectStore('meta', { keyPath: 'key' })
        }
        if (oldVersion < 2) {
          const ops = tx.objectStore('ops')
          // Entries with equal keys are ordered by primary key, so this index yields op_id order.
          ops.createIndex('by_sync', ['origin', 'synced'])
          // Every M1 op was typed here and never sent. The upgrade transaction
          // stays open while these requests run; openDB resolves after it commits.
          void (async () => {
            for (let c = await ops.openCursor(); c; c = await c.continue()) {
              await c.update({ ...c.value, origin: 'local', synced: 0 })
            }
          })()
        }
        if (oldVersion >= 1 && oldVersion < 3) {
          // Builds before notes kept a `set log` op's array whole, so a node
          // may hold a partial log. The sync client reloads every log from a
          // snapshot once (meta `log_reload`) before it applies anything
          // pulled. A new database has nothing stale: no flag.
          void tx.objectStore('meta').put({ key: 'log_reload', value: '1' })
        }
      },
      // Let another tab's upgrade (or a delete) proceed instead of hanging on this connection.
      blocking() {
        db?.close()
      },
    })
    const loadMeta = async () => {
      const meta: Record<string, string> = {}
      for (const row of await db.getAll('meta')) meta[row.key] = row.value
      return meta
    }
    return {
      async loadAll() {
        const [nodes, ops, meta] = await Promise.all([db.getAll('nodes'), db.getAllFromIndex('ops', 'ts'), loadMeta()])
        return { nodes, ops, meta }
      },
      async loadNodesAndMeta() {
        const [nodes, meta] = await Promise.all([db.getAll('nodes'), loadMeta()])
        return { nodes, meta }
      },
      async opIds() {
        return (await db.getAllKeys('ops')) as string[]
      },
      async putBatch(ops, nodes, { held = false, release = [] } = {}) {
        await inTx(db, ['ops', 'nodes'], async (tx, track) => {
          const opStore = tx.objectStore('ops')
          const nodeStore = tx.objectStore('nodes')
          const releasing = await Promise.all(release.map((id) => track(opStore.get(id) as Promise<OpRecord | undefined>)))
          // Requests in one transaction run in the order they are made: ops first.
          for (const r of releasing) if (r?.synced === 2) track(opStore.put({ ...r, synced: 0 } satisfies OpRecord))
          for (const o of ops) track(opStore.put({ ...o, origin: 'local', synced: held ? 2 : 0 } satisfies OpRecord))
          for (const n of nodes) track(nodeStore.put(n))
        })
      },
      async heldOps() {
        const records: OpRecord[] = await db.getAllFromIndex('ops', 'by_sync', IDBKeyRange.only(['local', 2]))
        return records.map(bare)
      },
      async purge(nodeIds, opIds) {
        await inTx(db, ['ops', 'nodes'], async (tx, track) => {
          for (const id of opIds) track(tx.objectStore('ops').delete(id))
          for (const id of nodeIds) track(tx.objectStore('nodes').delete(id))
        })
      },
      async putRemote(ops, nodes) {
        await inTx(db, ['ops', 'nodes'], async (tx, track) => {
          const opStore = tx.objectStore('ops')
          const nodeStore = tx.objectStore('nodes')
          const have = await Promise.all(ops.map((o) => track(opStore.getKey(o.op_id))))
          ops.forEach((o, i) => {
            if (have[i] === undefined) track(opStore.put({ ...o, origin: 'remote', synced: 1 } satisfies OpRecord))
          })
          for (const n of nodes) track(nodeStore.put(n))
        })
      },
      async outbox(limit = 500) {
        const records: OpRecord[] = await db.getAllFromIndex('ops', 'by_sync', IDBKeyRange.only(['local', 0]), limit)
        return records.map(bare)
      },
      async markSynced(opIds, restamps = {}) {
        return inTx(db, ['ops'], async (tx, track) => {
          const store = tx.objectStore('ops')
          const records = await Promise.all(opIds.map((id) => track(store.get(id) as Promise<OpRecord | undefined>)))
          const restamped: Op[] = []
          for (const r of records) {
            if (!r) continue
            const ts = restamps[r.op_id]
            const next: OpRecord = { ...r, synced: 1, ...(ts !== undefined && { ts }) }
            if (ts !== undefined && ts !== r.ts) restamped.push(bare(next))
            track(store.put(next))
          }
          return restamped
        })
      },
      async setMeta(key, value) {
        await db.put('meta', { key, value })
      },
      async getMeta(key) {
        return (await db.get('meta', key))?.value
      },
      async deleteMeta(key) {
        await db.delete('meta', key)
      },
    }
  } catch {
    return null
  }
}
