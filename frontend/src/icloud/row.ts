// A row as a CloudKit `Node` record carries it, shared with the Apple apps (organon-apple
// OrganonCore/Sync/Cloud/CloudRow.swift): `row` is the node in the Worker's snapshot form (its
// fields side by side with `field_ts`, each field's winning stamp) and `v` the format.
import { NODE_FIELDS, newNode, type Node, type NodeField, type Stamp, type StoredNode } from '@/model/types'

export const RECORD_TYPE = 'Node'
export const ZONE = 'Outline'
/** The format this build writes and reads. A record with a higher `v` is kept raw. */
export const ROW_VERSION = 1
/** CloudKit's limit is 1 MB a record; a row over this isn't sent. */
export const MAX_ROW_BYTES = 900_000

const FIELDS = new Set<string>(NODE_FIELDS)
const KNOWN_KEYS = new Set<string>([...NODE_FIELDS, 'id', 'field_ts', 'updated_seq'])

/** The `row` string for a node; null when it would be over MAX_ROW_BYTES. */
export function encodeRow({ _ts, ...node }: StoredNode): string | null {
  const row = JSON.stringify({ ...node, field_ts: _ts ?? {} })
  return new TextEncoder().encode(row).length > MAX_ROW_BYTES ? null : row
}

export type DecodedRow = { stored: StoredNode; complete: boolean }

const isStamp = (s: unknown): s is Stamp =>
  typeof s === 'object' && s !== null && typeof (s as Stamp).ts === 'number' && typeof (s as Stamp).op_id === 'string'

/**
 * What a received record holds: the row, and whether this build read all of it (a field it
 * doesn't know, from a newer build, makes it incomplete; the known fields still merge). Null when
 * it can't be read at all: a higher `v`, or not a row.
 */
export function decodeRow(row: unknown, v: unknown): DecodedRow | null {
  if (typeof row !== 'string' || (typeof v === 'number' && v > ROW_VERSION)) return null
  let o: unknown
  try {
    o = JSON.parse(row)
  } catch {
    return null
  }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return null
  const obj = o as Record<string, unknown>
  if (typeof obj.id !== 'string') return null
  let complete = Object.keys(obj).every((k) => KNOWN_KEYS.has(k))
  const ts: Record<string, Stamp> = {}
  const raw = obj.field_ts
  if (raw !== undefined) {
    if (typeof raw !== 'object' || raw === null) return null
    for (const [k, s] of Object.entries(raw as Record<string, unknown>)) {
      if (!FIELDS.has(k)) complete = false
      else if (!isStamp(s)) return null
      else if (k in obj) ts[k as NodeField] = s
    }
  }
  const fields: Partial<Node> & { id: string } = { id: obj.id }
  for (const f of NODE_FIELDS) if (f in obj) (fields as Record<string, unknown>)[f] = obj[f]
  return { stored: { ...newNode(fields), _ts: ts }, complete }
}
