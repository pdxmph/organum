// One iCloud sync run: pull the zone's changes, then push this device's (spec:
// docs/superpowers/specs/2026-12-02-pwa-icloud-sync-design.md). Every row merges under per-field
// last-writer-wins (Store.mergeSnapshot), so this device, the Mac and the phone converge whatever
// order their saves land in.
import type { Db } from '@/store/db'
import type { Store } from '@/store/store'
import type { StoredNode } from '@/model/types'
import { CONFLICT_CODES, ZoneMissing, TokenExpired, type CloudClient, type CloudRecord } from './client'
import { RECORD_TYPE, ROW_VERSION, decodeRow, encodeRow } from './row'

export const META = {
  /** The zone's sync token: changes after it are still to pull. */
  token: 'ck_token',
  /** JSON map, node id to the change tag of the last copy seen; a save carries it. */
  tags: 'ck_tags',
  /** JSON array of node ids to save that have no op in the outbox (a conflict, an outline brought along). */
  pending: 'ck_pending',
  /** JSON map, record name to a record this build couldn't read all of, kept for a later build. */
  skipped: 'ck_skipped',
} as const

/** Records in one save; CloudKit Web Services takes 200 operations a request. */
export const SAVE_BATCH = 200
/** Push rounds in one run: a conflict is merged, then sent again in the next round. */
export const PUSH_ROUNDS = 3

/** IndexedDB is unavailable or a write failed. */
export class StorageFailed extends Error {
  constructor() {
    super('local storage unavailable')
    this.name = 'StorageFailed'
  }
}

function dbOf(store: Store): Db {
  const db = store.database
  if (!db) throw new StorageFailed()
  return db
}

async function persisted(store: Store) {
  if (!(await store.flushPersisted())) throw new StorageFailed()
}

async function readJson<T>(db: Db, key: string, fallback: T): Promise<T> {
  try {
    const raw = await db.getMeta(key)
    return raw === undefined ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

const writeJson = (db: Db, key: string, value: unknown) => db.setMeta(key, JSON.stringify(value))

/** Adds node ids to the ones to save without an op (every node, for an outline brought along). */
export async function queueSaves(db: Db, ids: Iterable<string>): Promise<void> {
  const pending = new Set(await readJson<string[]>(db, META.pending, []))
  for (const id of ids) pending.add(id)
  await writeJson(db, META.pending, [...pending])
}

type Skipped = Record<string, { row: unknown; v: unknown }>

/**
 * Reads records into the tree: rows merge in one mergeSnapshot, every tag is remembered, and a
 * record this build can't read all of is kept raw. Returns nothing; the caller persists.
 */
function absorb(store: Store, records: CloudRecord[], tags: Record<string, string>, skipped: Skipped) {
  const rows: StoredNode[] = []
  for (const r of records) {
    if (r.recordType !== RECORD_TYPE || r.deleted) continue
    if (r.recordChangeTag) tags[r.recordName] = r.recordChangeTag
    const row = r.fields.row?.value
    const v = r.fields.v?.value
    const read = decodeRow(row, v)
    if (!read || !read.complete) skipped[r.recordName] = { row, v }
    else delete skipped[r.recordName]
    if (read) rows.push(read.stored)
  }
  if (rows.length > 0) store.mergeSnapshot(rows)
}

/**
 * Fetches the zone's changes after meta `ck_token`, page by page, and merges them. The token
 * moves only after a page's rows are written, so a page is never skipped. No zone yet: nothing to
 * pull (the first push makes it). An expired token: from the start.
 */
export async function pull(store: Store, cloud: CloudClient): Promise<void> {
  const db = dbOf(store)
  let token = (await db.getMeta(META.token)) ?? null
  const tags = await readJson<Record<string, string>>(db, META.tags, {})
  const skipped = await readJson<Skipped>(db, META.skipped, {})
  for (;;) {
    let page
    try {
      page = await cloud.fetchChanges(token)
    } catch (err) {
      if (err instanceof TokenExpired && token !== null) {
        token = null
        continue
      }
      if (err instanceof ZoneMissing) return
      throw err
    }
    absorb(store, page.records, tags, skipped)
    await persisted(store)
    await writeJson(db, META.tags, tags)
    await writeJson(db, META.skipped, skipped)
    token = page.syncToken
    await db.setMeta(META.token, token)
    if (!page.moreComing) return
  }
}

/** IndexedDB's largest count: every op in the outbox. */
const OUTBOX_ALL = 2 ** 32 - 1

/**
 * Saves every node with an op in the outbox, or queued in `ck_pending`, built from the tree as it
 * is now. A saved node's noted ops are marked synced; an edit made while the save was in flight
 * stays in the outbox for the next run. A conflict merges the server's copy and goes again in
 * the next round, on top of it.
 */
export async function push(store: Store, cloud: CloudClient): Promise<void> {
  await persisted(store)
  for (let round = 0; round < PUSH_ROUNDS; round++) {
    const db = dbOf(store)
    const opsByNode = new Map<string, string[]>()
    for (const op of await db.outbox(OUTBOX_ALL)) {
      const list = opsByNode.get(op.node_id) ?? []
      list.push(op.op_id)
      opsByNode.set(op.node_id, list)
    }
    const pending = new Set(await readJson<string[]>(db, META.pending, []))
    const ids = [...new Set([...opsByNode.keys(), ...pending])]
    if (ids.length === 0) return
    const tags = await readJson<Record<string, string>>(db, META.tags, {})
    let again = false
    for (let i = 0; i < ids.length; i += SAVE_BATCH) {
      const records: CloudRecord[] = []
      const done: string[] = []
      for (const id of ids.slice(i, i + SAVE_BATCH)) {
        const node = store.tree.stored(id)
        const row = node && encodeRow(node)
        if (!row) {
          // Gone from the tree (purged), or too big for a record: never blocks the ops behind it.
          if (node) console.warn(`organon icloud: ${id} is over the record size limit; not sent`)
          pending.delete(id)
          done.push(...(opsByNode.get(id) ?? []))
          continue
        }
        records.push({
          recordName: id,
          recordType: RECORD_TYPE,
          ...(tags[id] ? { recordChangeTag: tags[id] } : {}),
          fields: { row: { value: row }, v: { value: ROW_VERSION } },
        })
      }
      const results = records.length > 0 ? await cloud.save(records) : []
      const conflicts: string[] = []
      let zoneMissing = false
      for (const r of results) {
        if (!r.error) {
          if (r.recordChangeTag) tags[r.recordName] = r.recordChangeTag
          pending.delete(r.recordName)
          done.push(...(opsByNode.get(r.recordName) ?? []))
        } else if (CONFLICT_CODES.has(r.error)) {
          conflicts.push(r.recordName)
          pending.add(r.recordName)
        } else if (r.error === 'NOT_FOUND') {
          delete tags[r.recordName]
          pending.add(r.recordName)
          again = true
        } else if (r.error === 'ZONE_NOT_FOUND') {
          zoneMissing = true
          pending.add(r.recordName)
        } else {
          console.warn(`organon icloud: saving ${r.recordName} failed (${r.error}); retrying next run`)
        }
      }
      if (zoneMissing) {
        await cloud.createZone()
        again = true
      }
      if (conflicts.length > 0) {
        const server = await cloud.lookup(conflicts)
        const found = new Set(server.map((r) => r.recordName))
        for (const name of conflicts) if (!found.has(name)) delete tags[name]
        const skipped = await readJson<Skipped>(db, META.skipped, {})
        absorb(store, server, tags, skipped)
        await persisted(store)
        await writeJson(db, META.skipped, skipped)
        again = true
      }
      if (done.length > 0) await db.markSynced(done)
      await writeJson(db, META.tags, tags)
      await writeJson(db, META.pending, [...pending])
    }
    if (!again) return
  }
}

/** One run: pull first, so the push carries the latest change tags, then push. */
export async function syncOnce(store: Store, cloud: CloudClient): Promise<void> {
  await pull(store, cloud)
  await push(store, cloud)
}
