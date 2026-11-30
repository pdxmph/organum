import type { StoredLogEntry } from './log'

export type Todo = 'TODO' | 'NEXT' | 'WAITING' | 'DONE' | 'CANCELLED'
export type Priority = 'A' | 'B' | 'C'

export type Node = {
  id: string
  parent_id: string | null
  rank: string
  title: string
  body: string
  todo: Todo | null
  priority: Priority | null
  tags: string[]
  scheduled: string | null
  deadline: string | null
  closed: string | null
  collapsed: boolean
  properties: Record<string, string>
  /** Notes, merged by entry id rather than replaced (see log.ts). */
  log: StoredLogEntry[]
  created_at: number
  updated_at: number
  deleted_at: number | null
}

export type NodeField = keyof Omit<Node, 'id'>

/** Every node field but `id`; the object makes the compiler check the list is complete. */
const NODE_FIELD_SET: Record<NodeField, true> = {
  parent_id: true, rank: true, title: true, body: true, todo: true, priority: true, tags: true, scheduled: true,
  deadline: true, closed: true, collapsed: true, properties: true, log: true, created_at: true, updated_at: true, deleted_at: true,
}

/** The node's fields, `id` excepted; the server's FIELDS (src/sync/lww.ts) must match (a parity test checks). */
export const NODE_FIELDS: readonly NodeField[] = Object.keys(NODE_FIELD_SET) as NodeField[]

/** A last-writer-wins stamp: later ts wins; equal ts, greater op_id wins. */
export type Stamp = { ts: number; op_id: string }

/** True when stamp b beats stamp a: later ts, or equal ts and greater op_id. */
export function wins(b: Stamp, a: Stamp | undefined): boolean {
  if (!a) return true
  return b.ts > a.ts || (b.ts === a.ts && b.op_id > a.op_id)
}

/** A node as persisted: its fields plus the winning stamp of each field. */
export type StoredNode = Node & { _ts: Record<string, Stamp> }

export type Op = {
  op_id: string
  device_id: string
  node_id: string
  kind: 'create' | 'set' | 'delete' | 'undelete'
  field?: NodeField
  value?: unknown
  ts: number
}

/** A node with every field not given set to its empty default. */
export function newNode(partial: Partial<Node> & { id: string }): Node {
  return {
    parent_id: null,
    rank: '',
    title: '',
    body: '',
    todo: null,
    priority: null,
    tags: [],
    scheduled: null,
    deadline: null,
    closed: null,
    collapsed: false,
    properties: {},
    log: [],
    created_at: 0,
    updated_at: 0,
    deleted_at: null,
    ...partial,
  }
}

export const TODO_STATES: readonly Todo[] = ['TODO', 'NEXT', 'WAITING', 'DONE', 'CANCELLED']
export const ACTIVE_STATES: readonly Todo[] = ['TODO', 'NEXT', 'WAITING']
export const DONE_STATES: readonly Todo[] = ['DONE', 'CANCELLED']
export const PRIORITIES: readonly Priority[] = ['A', 'B', 'C']

export function isActive(todo: Todo | null): boolean {
  return todo !== null && ACTIVE_STATES.includes(todo)
}

export function isDone(todo: Todo | null): boolean {
  return todo !== null && DONE_STATES.includes(todo)
}
