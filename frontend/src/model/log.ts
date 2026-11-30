import { wins, type Node, type Stamp } from './types'

/** One note in a node's log. A deleted entry is a tombstone: it stays so the deletion syncs. */
export type LogEntry = {
  /** ULID, made when the note is added. */
  id: string
  /** Org inactive stamp, local time: "[2026-11-23 Mon 14:02]". */
  at: string
  text: string
  deleted: boolean
}

/** An entry as stored (and in a snapshot): with the stamp of the write that last set it. */
export type StoredLogEntry = LogEntry & Stamp

function hasStamp(e: LogEntry | StoredLogEntry): e is StoredLogEntry {
  return typeof (e as StoredLogEntry).ts === 'number' && typeof (e as StoredLogEntry).op_id === 'string'
}

function compareEntries(a: LogEntry, b: LogEntry): number {
  if (a.at !== b.at) return a.at < b.at ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * Merges incoming entries into a log by entry id. An incoming entry replaces
 * the stored one of the same id when its stamp beats it (later ts; equal ts,
 * greater op_id), and is added when there is none; entries not mentioned are
 * untouched. An incoming entry without a stamp takes `stamp`; one with a
 * stamp keeps its own, which only a snapshot `load` may rely on: entries from
 * an op go through `wireEntries` first, so they always take the op's stamp
 * (which clampTs and restamp govern). The result is ordered by
 * `at`, then `id`. `changed` is false, and `log` is `existing`, when nothing
 * differs.
 */
export function mergeLog(
  existing: StoredLogEntry[],
  incoming: LogEntry[] | StoredLogEntry[],
  stamp: Stamp,
): { log: StoredLogEntry[]; changed: boolean } {
  if (!Array.isArray(incoming)) return { log: existing, changed: false }
  const byId = new Map(existing.map((e) => [e.id, e]))
  let changed = false
  for (const e of incoming) {
    const s: Stamp = hasStamp(e) ? { ts: e.ts, op_id: e.op_id } : stamp
    const current = byId.get(e.id)
    if (current && !wins(s, current)) continue
    byId.set(e.id, { id: e.id, at: e.at, text: e.text, deleted: e.deleted, ts: s.ts, op_id: s.op_id })
    changed = true
  }
  if (!changed) return { log: existing, changed: false }
  return { log: [...byId.values()].sort(compareEntries), changed: true }
}

/**
 * An op's entries as the wire carries them: any `ts`/`op_id` on the op value
 * is dropped, so applying the op gives every entry the op's own stamp. A
 * value that is not an array yields no entries.
 */
export function wireEntries(value: unknown): LogEntry[] {
  if (!Array.isArray(value)) return []
  return value.map((e: LogEntry) => ({ id: e.id, at: e.at, text: e.text, deleted: e.deleted }))
}

/** The node's notes that show: non-deleted entries, in order. */
export function liveLog(node: Node): StoredLogEntry[] {
  return node.log.filter((e) => !e.deleted)
}

/**
 * Gives every entry last set by op `op_id` the stamp ts `ts` (the server
 * clamped the op's ts). Returns `log` itself when nothing changes.
 */
export function restampLog(log: StoredLogEntry[], op_id: string, ts: number): StoredLogEntry[] {
  let changed = false
  const out = log.map((e) => {
    if (e.op_id !== op_id || e.ts === ts) return e
    changed = true
    return { ...e, ts }
  })
  return changed ? out : log
}
