import { effectiveParent } from './effective'
import { compareRank } from './rank'
import { mergeLog, restampLog, wireEntries, type LogEntry, type StoredLogEntry } from './log'
import { newNode, wins, type Node, type NodeField, type Op, type Stamp, type StoredNode } from './types'

const CREATE_STAMPED: NodeField[] = [
  'parent_id', 'rank', 'title', 'body', 'todo', 'priority', 'tags', 'scheduled',
  'deadline', 'closed', 'collapsed', 'properties', 'log', 'created_at', 'updated_at', 'deleted_at',
]

const ZERO: Stamp = { ts: 0, op_id: '' }

/**
 * The in-memory outline. Nodes are immutable values: every change replaces
 * the node object, so callers may hold on to one safely.
 *
 * Nodes hold exactly what last-writer-wins decided, parent_id included; a
 * parent that is missing, deleted or part of a cycle is repaired at read
 * time through the effective parent (see effective.ts). The tree is then a
 * pure function of the LWW state, whatever order the ops arrived in.
 */
export class Tree {
  nodes = new Map<string, Node>()
  /** Per node, the winning stamp of each field. */
  fieldTs = new Map<string, Record<string, Stamp>>()
  /** Live (non-deleted) child ids per effective parent, kept in compareRank order. */
  childIndex = new Map<string | null, string[]>()
  /** Every node id (deleted ones too) per stored parent_id. */
  storedChildren = new Map<string | null, Set<string>>()
  /** For each live node, the effective parent whose childIndex list holds it. */
  private indexedUnder = new Map<string, string | null>()
  private readonly get = (id: string) => this.nodes.get(id)

  /** Applies one op under last-writer-wins; returns whether state changed. */
  applyOp(op: Op): boolean {
    const stamp: Stamp = { ts: op.ts, op_id: op.op_id }
    if (op.kind === 'create') {
      if (this.nodes.has(op.node_id)) return false
      const value = newNode({ ...(op.value as Node), id: op.node_id })
      // The create's entries take its stamp, as a set log's would.
      const node = { ...value, log: mergeLog([], wireEntries(value.log), stamp).log }
      const stamps: Record<string, Stamp> = {}
      for (const f of CREATE_STAMPED) stamps[f] = stamp
      this.fieldTs.set(op.node_id, stamps)
      this.nodes.set(node.id, node)
      this.storedAdd(node)
      // Nodes that arrived before their parent now have it.
      this.reindex(this.withStoredDescendants(node.id))
      return true
    }
    const node = this.nodes.get(op.node_id)
    if (!node) return false
    let field: NodeField
    let value: unknown
    if (op.kind === 'set') {
      if (!op.field) return false
      field = op.field
      value = op.value
    } else {
      field = 'deleted_at'
      value = op.kind === 'delete' ? op.ts : null
    }
    const stamps = this.fieldTs.get(node.id) ?? {}
    if (field === 'log') {
      // Merged by entry id: the field's stamp is kept current but decides nothing.
      if (wins(stamp, stamps.log)) stamps.log = stamp
      this.fieldTs.set(node.id, stamps)
      const { log, changed } = mergeLog(node.log ?? [], wireEntries(value), stamp)
      if (changed) this.replace(node, { ...node, log })
      return changed
    }
    if (!wins(stamp, stamps[field])) return false
    stamps[field] = stamp
    this.fieldTs.set(node.id, stamps)
    this.replace(node, { ...node, [field]: value })
    return true
  }

  /**
   * Fills the tree from persisted nodes, as they are, without ops. A stored
   * row for a node already here overwrites its other fields and their stamps;
   * only `log` merges. A node's `_ts` stamps are restored when present; any
   * field without one gets a zero stamp ({ts: 0, op_id: ''}), so any later op
   * beats it. `log` is merged by entry id into any node already here (each
   * entry keeps its own stamp; one without a stamp gets the zero stamp), so a
   * snapshot loaded after ops agrees with ops applied after it.
   */
  load(nodes: Array<StoredNode | Node>) {
    for (const stored of nodes) {
      const { _ts, ...loaded } = stored as Partial<StoredNode> & Node
      const stamps: Record<string, Stamp> = {}
      for (const f of CREATE_STAMPED) stamps[f] = _ts?.[f] ?? ZERO
      const before = this.nodes.get(loaded.id)
      const beforeLog = this.fieldTs.get(loaded.id)?.log
      if (beforeLog && !wins(stamps.log, beforeLog)) stamps.log = beforeLog
      const node = { ...loaded, log: mergeLog(before?.log ?? [], loaded.log ?? [], ZERO).log }
      this.fieldTs.set(node.id, stamps)
      this.nodes.set(node.id, node)
      this.storedAdd(node)
    }
    this.reindex(nodes.map((n) => n.id))
  }

  /**
   * Merges stored entries (a server snapshot row's log) into a node's log at
   * each entry's own stamp, as `load` does; one without a stamp gets `stamp`.
   * The `log` field stamp takes `stamp` when it wins, as a set op's would.
   * Unlike `applyOp`, the entries' stamps are not replaced by `stamp`.
   * Returns whether the log changed.
   */
  mergeStoredLog(id: string, entries: Array<LogEntry | StoredLogEntry>, stamp: Stamp): boolean {
    const node = this.nodes.get(id)
    if (!node) return false
    const stamps = this.fieldTs.get(id) ?? {}
    if (wins(stamp, stamps.log)) stamps.log = stamp
    this.fieldTs.set(id, stamps)
    const { log, changed } = mergeLog(node.log ?? [], entries, stamp)
    if (changed) this.replace(node, { ...node, log })
    return changed
  }

  /**
   * Replaces a node's log and its `log` stamp outright, with no merge (the
   * one-time reload from a server snapshot, which erases a partial log an
   * older build saved). Entries keep their own stamps; one without gets
   * `stamp`. The field stamp is kept at least as new as any entry, so an op
   * stamped past it (undo, redo) beats every entry. Returns whether the node
   * is here.
   */
  replaceLog(id: string, entries: Array<LogEntry | StoredLogEntry>, stamp: Stamp): boolean {
    const node = this.nodes.get(id)
    if (!node) return false
    const log = mergeLog([], entries, stamp).log
    let newest = stamp
    for (const e of log) if (wins(e, newest)) newest = { ts: e.ts, op_id: e.op_id }
    this.fieldTs.set(id, { ...this.fieldTs.get(id), log: newest })
    this.replace(node, { ...node, log })
    return true
  }

  /**
   * Gives an op already applied a new ts (the server clamped a far-future
   * one). Every field whose winning stamp is this op takes the new ts; values
   * are untouched, so a later op between the two ts can now win, except a
   * delete's `deleted_at`, which is its ts and so follows it. Returns
   * whether any stamp changed.
   */
  restamp(op: Op): boolean {
    const stamps = this.fieldTs.get(op.node_id)
    if (!stamps) return false
    let changed = false
    for (const [field, stamp] of Object.entries(stamps)) {
      if (stamp.op_id !== op.op_id || stamp.ts === op.ts) continue
      stamps[field] = { ts: op.ts, op_id: op.op_id }
      changed = true
    }
    let node = this.nodes.get(op.node_id)
    // The log entries this op set carry its stamp too.
    if (node?.log) {
      const log = restampLog(node.log, op.op_id, op.ts)
      if (log !== node.log) {
        node = { ...node, log }
        this.nodes.set(node.id, node)
        changed = true
      }
    }
    // A delete's value is its ts, so the clamped ts is the value too.
    if (op.kind === 'delete' && node && stamps.deleted_at?.op_id === op.op_id && node.deleted_at !== op.ts) {
      this.replace(node, { ...node, deleted_at: op.ts })
      changed = true
    }
    return changed
  }

  /**
   * Forgets a node as if it never existed: no op, no tombstone. Only for a
   * row no op elsewhere refers to (an unused scaffold); any stored children
   * are re-derived. Returns whether the node was here.
   */
  remove(id: string): boolean {
    const node = this.nodes.get(id)
    if (!node) return false
    this.indexRemove(id)
    this.storedRemove(node)
    this.nodes.delete(id)
    this.fieldTs.delete(id)
    this.reindex([...(this.storedChildren.get(id) ?? [])])
    return true
  }

  /** One node with its stamps, as persisted; undefined for an unknown id. */
  stored(id: string): StoredNode | undefined {
    const n = this.nodes.get(id)
    return n && { ...n, _ts: { ...this.fieldTs.get(id) } }
  }

  /** Every node, deleted ones included, with its stamps, for persistence. */
  export(): StoredNode[] {
    return [...this.nodes.values()].map((n) => ({ ...n, _ts: { ...this.fieldTs.get(n.id) } }))
  }

  /** Whether the node exists and is shown (not deleted). */
  isLive(id: string): boolean {
    return this.indexedUnder.has(id)
  }

  /** A live node's title, null when it is missing or deleted: the lookup heading links draw by. */
  readonly liveTitle = (id: string): string | null => (this.isLive(id) ? (this.nodes.get(id)?.title ?? null) : null)

  /** The parent the node is shown under (null = root); see effective.ts. */
  effectiveParent(id: string): string | null {
    const indexed = this.indexedUnder.get(id)
    if (indexed !== undefined) return indexed
    return effectiveParent(this.get, id)
  }

  /** Live children of parentId (null = root) by effective parent, in rank order. */
  children(parentId: string | null): Node[] {
    return (this.childIndex.get(parentId) ?? []).map((id) => this.nodes.get(id)!)
  }

  /** The node's effective ancestors from the root down, excluding the node itself. */
  ancestors(id: string): Node[] {
    const out: Node[] = []
    const seen = new Set<string>([id])
    let parentId = this.nodes.has(id) ? this.effectiveParent(id) : null
    while (parentId !== null && !seen.has(parentId)) {
      const parent = this.nodes.get(parentId)
      if (!parent) break
      seen.add(parentId)
      out.push(parent)
      parentId = this.effectiveParent(parentId)
    }
    return out.reverse()
  }

  /**
   * Live rows under zoomId (null = root), depth-first in rank order. The zoomed
   * node itself is not listed; its children are depth 0. Children of a
   * collapsed node are skipped.
   */
  visibleRows(zoomId: string | null): Array<{ node: Node; depth: number }> {
    const out: Array<{ node: Node; depth: number }> = []
    const walk = (parentId: string | null, depth: number) => {
      for (const node of this.children(parentId)) {
        out.push({ node, depth })
        if (!node.collapsed) walk(node.id, depth + 1)
      }
    }
    walk(zoomId, 0)
    return out
  }

  /** The node's id followed by its live descendants (by effective parent), depth-first. */
  subtreeIds(id: string): string[] {
    const out = [id]
    for (const child of this.children(id)) out.push(...this.subtreeIds(child.id))
    return out
  }

  /** An independent copy. Maps, sets and stamp records are copied; nodes are shared (immutable). */
  clone(): Tree {
    const t = new Tree()
    t.nodes = new Map(this.nodes)
    for (const [id, stamps] of this.fieldTs) t.fieldTs.set(id, { ...stamps })
    for (const [parent, ids] of this.childIndex) t.childIndex.set(parent, [...ids])
    for (const [parent, ids] of this.storedChildren) t.storedChildren.set(parent, new Set(ids))
    t.indexedUnder = new Map(this.indexedUnder)
    return t
  }

  private replace(before: Node, after: Node) {
    this.nodes.set(after.id, after)
    if (before.parent_id !== after.parent_id) {
      this.storedRemove(before)
      this.storedAdd(after)
      // The node's chain changed, and with it every chain that passes through it.
      this.reindex(this.withStoredDescendants(after.id))
    } else if ((before.deleted_at === null) !== (after.deleted_at === null)) {
      // Deletion only matters to the node itself and its immediate stored
      // children (effective.ts checks only the immediate parent's deleted_at;
      // cycle detection ignores it). Keeping this narrow keeps a subtree
      // delete linear rather than quadratic.
      this.reindex([after.id, ...(this.storedChildren.get(after.id) ?? [])])
    } else if (before.rank !== after.rank) {
      this.reindex([after.id])
    }
  }

  /** id followed by every node whose stored parent chain passes through it (bounded by a seen-set). */
  private withStoredDescendants(id: string): string[] {
    const out = [id]
    const seen = new Set(out)
    for (let i = 0; i < out.length; i++) {
      for (const child of this.storedChildren.get(out[i]) ?? []) {
        if (seen.has(child)) continue
        seen.add(child)
        out.push(child)
      }
    }
    return out
  }

  /** Re-derives the effective parent and childIndex slot of each id. */
  private reindex(ids: Iterable<string>) {
    for (const id of ids) {
      this.indexRemove(id)
      const node = this.nodes.get(id)
      if (node && node.deleted_at === null) this.indexAdd(node, effectiveParent(this.get, id))
    }
  }

  private storedAdd(node: Node) {
    let ids = this.storedChildren.get(node.parent_id)
    if (!ids) this.storedChildren.set(node.parent_id, (ids = new Set()))
    ids.add(node.id)
  }

  private storedRemove(node: Node) {
    const ids = this.storedChildren.get(node.parent_id)
    if (!ids) return
    ids.delete(node.id)
    if (ids.size === 0) this.storedChildren.delete(node.parent_id)
  }

  private indexAdd(node: Node, parentId: string | null) {
    const ids = this.childIndex.get(parentId) ?? []
    // Binary search for the first sibling that sorts after node.
    let lo = 0
    let hi = ids.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (compareRank(this.nodes.get(ids[mid])!, node) < 0) lo = mid + 1
      else hi = mid
    }
    ids.splice(lo, 0, node.id)
    this.childIndex.set(parentId, ids)
    this.indexedUnder.set(node.id, parentId)
  }

  private indexRemove(id: string) {
    if (!this.indexedUnder.has(id)) return
    const parentId = this.indexedUnder.get(id)!
    this.indexedUnder.delete(id)
    const ids = this.childIndex.get(parentId)
    if (!ids) return
    const i = ids.indexOf(id)
    if (i >= 0) ids.splice(i, 1)
    if (ids.length === 0) this.childIndex.delete(parentId)
  }
}
