import {
  ARCHIVE_TAG, archiveProps, archiveTarget, findMirror, isArchived, isMirror, isTarget, keepsStructure, MIRROR_PROP, mirroredAncestors,
  restoreParent, STRUCTURE_FLAT, STRUCTURE_PROP, TARGET_PROP, TARGET_VALUE, wasArchived, withoutArchiveProps,
} from './archive'
import { liveLog, type LogEntry } from './log'
import { logStamp } from './orgDate'
import { importOrg } from './orgImport'
import { between, first } from './rank'
import type { Tree } from './tree'
import { cycleState, isDone, todoStates, type TodoStates } from './todoStates'
import { newNode, type Node, type NodeField, type Op, type Priority, type Todo } from './types'

/** A user intent. Each one turns into ops plus the ops that undo them. */
export type Command =
  | { type: 'createSibling'; afterId: string; title?: string; todo?: Todo | null }
  | { type: 'createChild'; parentId: string | null; title?: string; first?: boolean; todo?: Todo | null; body?: string }
  | { type: 'splitTitle'; id: string; offset: number }
  | { type: 'joinWithPrevious'; id: string }
  | { type: 'setTitle'; id: string; title: string }
  | { type: 'setBody'; id: string; body: string }
  | { type: 'indent'; id: string }
  | { type: 'outdent'; id: string }
  | { type: 'teleport'; id: string; parentId: string | null }
  | { type: 'moveUp'; id: string; caret?: Caret }
  | { type: 'moveDown'; id: string; caret?: Caret }
  | { type: 'deleteNode'; id: string }
  | { type: 'setCollapsed'; id: string; collapsed: boolean }
  | { type: 'foldAll'; zoomId: string | null }
  | { type: 'unfoldAll'; zoomId: string | null }
  | { type: 'setTodo'; id: string; todo: Todo | null }
  | { type: 'cycleTodo'; id: string }
  | { type: 'addLogEntry'; id: string; entryId: string; text?: string }
  | { type: 'setLogText'; id: string; entryId: string; text: string }
  | { type: 'deleteLogEntry'; id: string; entryId: string }
  /** Archive (issue #38, archive.ts): file the subtree under the archive target, stamped as org stamps it. */
  | { type: 'archiveSubtree'; id: string }
  /** Puts an archived subtree back where it came from, or removes an in-place ARCHIVE tag. */
  | { type: 'unarchive'; id: string }
  /** Dearchives a node that was archived (it has ARCHIVE_TIME), archives any other: the one key. */
  | { type: 'archiveOrRestore'; id: string }
  /** Org's in-place archive: adds (and folds) or removes the ARCHIVE tag. */
  | { type: 'toggleArchiveTag'; id: string }
  /** Makes the node the archive target (tagging it ARCHIVE), taking the property off any other. */
  | { type: 'setArchiveTarget'; id: string }
  /** Issue #84: whether archiving keeps the outline's structure inside the target (made if missing). */
  | { type: 'setArchiveStructure'; keep: boolean }
  /** Reads an org file into the tree (orgImport.ts): one batch of ordinary ops, one undo step. */
  | { type: 'importOrg'; text: string }
  | {
      type: 'setTaskField'
      id: string
      field: 'priority' | 'tags' | 'scheduled' | 'deadline'
      value: Priority | null | string[] | string | null
    }

export type Focus = { id: string; field: 'title' | 'body'; offset: number }

/**
 * Where the caret was in the moved node. A keyed re-render moves the row's
 * DOM, which blurs it, so a move given a caret returns it as the focus.
 */
export type Caret = Omit<Focus, 'id'>

export type Result = { ops: Op[]; inverse: Op[]; focus?: Focus }

export type CommandContext = {
  deviceId: string
  now: () => number
  newId: () => string
  /** The zoomed node (null = whole outline); "previous/next row" means on screen in this view. */
  zoomId: string | null
  /** IANA zone for local clock times such as `closed`; absent = the device's own clock (the app). */
  timeZone?: string
  /** The TODO states (issue #39); absent = the app's current ones (model/todoStates). The MCP passes the user's. */
  states?: TodoStates
}

/**
 * Collects forward ops and their inverses. Inverses are kept in undo order:
 * the inverse of the last forward op runs first.
 */
class Builder {
  ops: Op[] = []
  private undo: Op[] = []
  private readonly tree: Tree
  private readonly ctx: CommandContext
  private readonly ts: number

  constructor(tree: Tree, ctx: CommandContext) {
    this.tree = tree
    this.ctx = ctx
    this.ts = ctx.now()
  }

  private op(node_id: string, kind: Op['kind'], field?: NodeField, value?: unknown): Op {
    const op: Op = { op_id: this.ctx.newId(), device_id: this.ctx.deviceId, node_id, kind, ts: this.ts }
    if (field !== undefined) {
      op.field = field
      op.value = value
    }
    return op
  }

  /** Creates a node (with a fresh id unless one is given); returns its id. */
  create(fields: Partial<Node>, id: string = this.ctx.newId()): string {
    const value = newNode({ ...fields, id, created_at: this.ts, updated_at: this.ts })
    this.ops.push({ ...this.op(id, 'create'), value })
    this.undo.unshift(this.op(id, 'delete'))
    return id
  }

  set(id: string, field: NodeField, value: unknown) {
    const prior = this.tree.nodes.get(id)![field]
    this.ops.push(this.op(id, 'set', field, value))
    this.undo.unshift(this.op(id, 'set', field, prior))
  }

  /**
   * A `set log` op writing `entries`, undone by one writing `undo`. Log ops
   * merge by entry id, so the inverse names only the entries it puts back.
   */
  setLog(id: string, entries: LogEntry[], undo: LogEntry[]) {
    this.ops.push(this.op(id, 'set', 'log', entries))
    this.undo.unshift(this.op(id, 'set', 'log', undo))
  }

  /** Moves a node under parentId at rank. */
  move(id: string, parentId: string | null, rank: string) {
    if (this.tree.nodes.get(id)!.parent_id !== parentId) this.set(id, 'parent_id', parentId)
    this.set(id, 'rank', rank)
  }

  remove(id: string) {
    this.ops.push(this.op(id, 'delete'))
    this.undo.unshift(this.op(id, 'undelete'))
  }

  undelete(id: string) {
    this.ops.push(this.op(id, 'undelete'))
    this.undo.unshift(this.op(id, 'delete'))
  }

  result(focus?: Focus, inverse: Op[] = this.undo): Result {
    return focus ? { ops: this.ops, inverse, focus } : { ops: this.ops, inverse }
  }
}

/**
 * Rank for a new node right after siblings[i] (i = -1 means first). Siblings
 * tied with it on rank (concurrent creates on two devices, ordered by id)
 * would otherwise sort before the newcomer: they are re-ranked past it, in order.
 */
function rankAfter(b: Builder, siblings: Node[], i: number): string {
  const lo = i >= 0 ? siblings[i].rank : null
  let j = i + 1
  while (j < siblings.length && lo !== null && siblings[j].rank <= lo) j++
  const hi = j < siblings.length ? siblings[j].rank : null
  const rank = between(lo, hi)
  let prev = rank
  for (const tied of siblings.slice(i + 1, j)) {
    prev = between(prev, hi)
    b.set(tied.id, 'rank', prev)
  }
  return rank
}

/** Rank after the last current child of parentId. */
function rankAtStart(tree: Tree, parentId: string | null): string {
  const kids = tree.children(parentId)
  return kids.length ? between(null, kids[0].rank) : first()
}

/** Makes the top-level Archive heading, tagged and folded, as the archive target; returns its id. */
function createTarget(b: Builder, tree: Tree, extra: Record<string, string> = {}): string {
  return b.create({
    parent_id: null, rank: rankAtEnd(tree, null), title: 'Archive', tags: [ARCHIVE_TAG],
    properties: { [TARGET_PROP]: TARGET_VALUE, ...extra }, collapsed: true,
  })
}

/**
 * After a restore (issue #84): removes the mirror headings that archiving made and the restore
 * left empty, from the row's old parent upward, stopping at the first that still holds anything.
 */
function pruneMirrors(b: Builder, tree: Tree, parentId: string | null, leaving: string) {
  let gone = leaving
  for (let id = parentId; id !== null; ) {
    const n = tree.nodes.get(id)
    if (!n || !isMirror(n) || n.body.trim() !== '') return
    if (tree.children(id).some((c) => c.id !== gone)) return
    b.remove(id)
    gone = id
    id = tree.effectiveParent(id)
  }
}

function rankAtEnd(tree: Tree, parentId: string | null): string {
  const kids = tree.children(parentId)
  return kids.length ? between(kids[kids.length - 1].rank, null) : first()
}

/** Moves nodes, in order, under newParentId at ranks strictly between lo and hi (null = open). */
function placeBetween(b: Builder, nodes: Node[], newParentId: string, lo: string | null, hi: string | null) {
  let rank = lo
  for (const n of nodes) {
    rank = between(rank, hi)
    b.move(n.id, newParentId, rank)
  }
}

/** Moves nodes, in order, to the end of newParentId's children. */
function appendAll(b: Builder, tree: Tree, nodes: Node[], newParentId: string) {
  const kids = tree.children(newParentId)
  placeBetween(b, nodes, newParentId, kids.length ? kids[kids.length - 1].rank : null, null)
}

function siblingsOf(tree: Tree, node: Node): { sibs: Node[]; i: number } {
  const sibs = tree.children(tree.effectiveParent(node.id))
  return { sibs, i: sibs.findIndex((s) => s.id === node.id) }
}

/**
 * What a todo change does to `closed`: entering a done state from a non-done
 * one stamps it with now (local date and HH:MM); leaving done clears it;
 * done to done (DONE -> CANCELLED) and active to active leave it alone.
 */
export function closedFor(
  prev: Todo | null,
  next: Todo | null,
  now: number,
  timeZone?: string,
  states: TodoStates = todoStates(),
): { write: boolean; value: string | null } {
  // `closed` is written bare, without the inactive stamp's brackets.
  if (isDone(next, states) && !isDone(prev, states)) return { write: true, value: logStamp(now, timeZone).slice(1, -1) }
  if (isDone(prev, states) && !isDone(next, states)) return { write: true, value: null }
  return { write: false, value: null }
}

/** An entry as an op carries it: no stamp. */
function wire(e: LogEntry): LogEntry {
  return { id: e.id, at: e.at, text: e.text, deleted: e.deleted }
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => x === b[i])
  return a === b
}

/**
 * The rows fold all would fold: every open row with live children under the
 * zoom (the zoom node itself excluded; null = the whole outline), visible or
 * not, depth-first, so a later unfold of one parent shows its children folded.
 */
export function openFoldable(tree: Tree, zoomId: string | null): Node[] {
  const out: Node[] = []
  const walk = (parentId: string | null) => {
    for (const node of tree.children(parentId)) {
      const kids = tree.children(node.id)
      if (kids.length === 0) continue
      if (!node.collapsed) out.push(node)
      walk(node.id)
    }
  }
  walk(zoomId)
  return out
}

/**
 * The rows unfold all would open: every folded row with live children under
 * the zoom (the zoom node itself excluded), hidden ones too, so one press shows everything.
 */
export function allFolded(tree: Tree, zoomId: string | null): Node[] {
  const out: Node[] = []
  const walk = (parentId: string | null) => {
    for (const node of tree.children(parentId)) {
      if (tree.children(node.id).length === 0) continue
      if (node.collapsed) out.push(node)
      walk(node.id)
    }
  }
  walk(zoomId)
  return out
}

/**
 * Computes the ops for cmd against tree without changing it. Returns null when
 * the command would do nothing (unknown node, nothing to indent into, ...).
 */
export function runCommand(tree: Tree, cmd: Command, ctx: CommandContext): Result | null {
  const b = new Builder(tree, ctx)
  const live = (id: string) => {
    const n = tree.nodes.get(id)
    return n && n.deleted_at === null ? n : undefined
  }

  switch (cmd.type) {
    case 'createSibling': {
      const after = live(cmd.afterId)
      if (!after) return null
      const { sibs, i } = siblingsOf(tree, after)
      const title = cmd.title ?? ''
      const id = b.create({ parent_id: tree.effectiveParent(after.id), rank: rankAfter(b, sibs, i), title, todo: cmd.todo ?? null })
      return b.result({ id, field: 'title', offset: title.length })
    }

    case 'createChild': {
      if (cmd.parentId !== null && !live(cmd.parentId)) return null
      const title = cmd.title ?? ''
      const rank = cmd.first ? rankAtStart(tree, cmd.parentId) : rankAtEnd(tree, cmd.parentId)
      const id = b.create({ parent_id: cmd.parentId, rank, title, todo: cmd.todo ?? null, body: cmd.body ?? '' })
      return b.result({ id, field: 'title', offset: title.length })
    }

    case 'splitTitle': {
      const node = live(cmd.id)
      if (!node) return null
      const offset = Math.max(0, Math.min(cmd.offset, node.title.length))
      const { sibs, i } = siblingsOf(tree, node)
      b.set(node.id, 'title', node.title.slice(0, offset))
      const id = b.create({
        parent_id: tree.effectiveParent(node.id),
        rank: rankAfter(b, sibs, i),
        title: node.title.slice(offset),
      })
      if (!node.collapsed) {
        // Children keep their ranks: the new node has no other children.
        for (const child of tree.children(node.id)) b.set(child.id, 'parent_id', id)
      }
      return b.result({ id, field: 'title', offset: 0 })
    }

    case 'joinWithPrevious': {
      const node = live(cmd.id)
      if (!node) return null
      const rows = tree.visibleRows(ctx.zoomId)
      const idx = rows.findIndex((r) => r.node.id === node.id)
      if (idx <= 0) return null
      const prev = rows[idx - 1].node
      b.set(prev.id, 'title', prev.title + node.title)
      if (node.body) b.set(prev.id, 'body', prev.body + (prev.body ? '\n' : '') + node.body)
      // The row's notes go with its text; the row itself is deleted with its log untouched.
      const notes = liveLog(node).map(wire)
      if (notes.length) b.setLog(prev.id, notes, notes.map((e) => ({ ...e, text: '', deleted: true })))
      const kids = tree.children(node.id)
      if (prev.id === tree.effectiveParent(node.id)) {
        // Joining into its own parent: the children take the node's former place.
        const { sibs, i } = siblingsOf(tree, node)
        const lo = i > 0 ? sibs[i - 1].rank : null
        const next = sibs.slice(i + 1).find((s) => lo === null || s.rank > lo)
        placeBetween(b, kids, prev.id, lo, next ? next.rank : null)
      } else {
        appendAll(b, tree, kids, prev.id)
      }
      b.remove(node.id)
      return b.result({ id: prev.id, field: 'title', offset: prev.title.length })
    }

    case 'setTitle':
    case 'setBody':
    case 'setCollapsed': {
      const node = live(cmd.id)
      if (!node) return null
      const [field, value] =
        cmd.type === 'setTitle'
          ? (['title', cmd.title] as const)
          : cmd.type === 'setBody'
            ? (['body', cmd.body] as const)
            : (['collapsed', cmd.collapsed] as const)
      if (node[field] === value) return null
      b.set(node.id, field, value)
      return b.result()
    }

    case 'foldAll':
    case 'unfoldAll': {
      const fold = cmd.type === 'foldAll'
      const rows = fold ? openFoldable(tree, cmd.zoomId) : allFolded(tree, cmd.zoomId)
      if (rows.length === 0) return null
      for (const n of rows) b.set(n.id, 'collapsed', fold)
      return b.result()
    }

    case 'setTodo':
    case 'cycleTodo': {
      const node = live(cmd.id)
      if (!node) return null
      const todo = cmd.type === 'setTodo' ? cmd.todo : cycleState(node.todo, ctx.states)
      if (node.todo === todo) return null
      b.set(node.id, 'todo', todo)
      const closed = closedFor(node.todo, todo, ctx.now(), ctx.timeZone, ctx.states)
      if (closed.write && node.closed !== closed.value) b.set(node.id, 'closed', closed.value)
      return b.result()
    }

    case 'setTaskField': {
      const node = live(cmd.id)
      if (!node) return null
      if (sameValue(node[cmd.field], cmd.value)) return null
      b.set(node.id, cmd.field, cmd.value)
      return b.result()
    }

    case 'archiveOrRestore': {
      const node = live(cmd.id)
      if (!node) return null
      return runCommand(tree, { type: wasArchived(node) ? 'unarchive' : 'archiveSubtree', id: node.id }, ctx)
    }

    case 'archiveSubtree': {
      const node = live(cmd.id)
      if (!node || isTarget(node)) return null
      const target = archiveTarget(tree)
      if (target && tree.subtreeIds(node.id).includes(target.id)) return null
      if (wasArchived(node) && target && isArchived(tree, node.id)) return null
      // Already inside the target (a mirror heading, or a row under an archived one): nothing to file.
      if (target && tree.ancestors(node.id).some((a) => a.id === target.id)) return null
      const props = { ...node.properties, ...archiveProps(tree, node, logStamp(ctx.now(), ctx.timeZone).slice(1, -1)) }
      const targetId = target?.id ?? createTarget(b, tree)
      // Issue #84: under copies of the old ancestors, reused where archiving made them before.
      let at = targetId
      let made = !target
      if (keepsStructure(target)) {
        for (const a of mirroredAncestors(tree, node, target?.id ?? null)) {
          const found = made ? undefined : findMirror(tree, at, a)
          if (found) {
            at = found.id
            continue
          }
          at = b.create({ parent_id: at, rank: made ? first() : rankAtEnd(tree, at), title: a.title, properties: { [MIRROR_PROP]: a.id } })
          made = true
        }
      }
      b.move(node.id, at, made ? first() : rankAtEnd(tree, at))
      b.set(node.id, 'properties', props)
      if (!node.collapsed && tree.children(node.id).length) b.set(node.id, 'collapsed', true)
      return b.result()
    }

    case 'unarchive': {
      const node = live(cmd.id)
      if (!node) return null
      if (!wasArchived(node)) {
        if (!node.tags.includes(ARCHIVE_TAG)) return null
        b.set(node.id, 'tags', node.tags.filter((t) => t !== ARCHIVE_TAG))
        return b.result()
      }
      const parentId = restoreParent(tree, node)
      const oldParent = tree.effectiveParent(node.id)
      b.move(node.id, parentId, rankAtEnd(tree, parentId))
      b.set(node.id, 'properties', withoutArchiveProps(node.properties))
      if (node.tags.includes(ARCHIVE_TAG)) b.set(node.id, 'tags', node.tags.filter((t) => t !== ARCHIVE_TAG))
      const parent = parentId === null ? null : tree.nodes.get(parentId)!
      if (parent?.collapsed) b.set(parent.id, 'collapsed', false)
      pruneMirrors(b, tree, oldParent, node.id)
      return b.result()
    }

    case 'toggleArchiveTag': {
      const node = live(cmd.id)
      if (!node) return null
      if (node.tags.includes(ARCHIVE_TAG)) {
        b.set(node.id, 'tags', node.tags.filter((t) => t !== ARCHIVE_TAG))
      } else {
        b.set(node.id, 'tags', [...node.tags, ARCHIVE_TAG])
        if (!node.collapsed && tree.children(node.id).length) b.set(node.id, 'collapsed', true)
      }
      return b.result()
    }

    case 'setArchiveTarget': {
      const node = live(cmd.id)
      if (!node || isTarget(node)) return null
      for (const n of tree.nodes.values()) {
        if (n.id !== node.id && n.deleted_at === null && isTarget(n)) {
          const { [TARGET_PROP]: _drop, ...rest } = n.properties
          b.set(n.id, 'properties', rest)
        }
      }
      // The structure choice belongs to the archive, so it moves with the target.
      const flat = archiveTarget(tree)?.properties[STRUCTURE_PROP] === STRUCTURE_FLAT
      const { [STRUCTURE_PROP]: _was, ...own } = node.properties
      b.set(node.id, 'properties', { ...own, [TARGET_PROP]: TARGET_VALUE, ...(flat ? { [STRUCTURE_PROP]: STRUCTURE_FLAT } : {}) })
      if (!node.tags.includes(ARCHIVE_TAG)) b.set(node.id, 'tags', [...node.tags, ARCHIVE_TAG])
      return b.result()
    }

    case 'setArchiveStructure': {
      const target = archiveTarget(tree)
      if (keepsStructure(target) === cmd.keep && target) return null
      if (!target) {
        if (cmd.keep) return null
        createTarget(b, tree, { [STRUCTURE_PROP]: STRUCTURE_FLAT })
        return b.result()
      }
      const { [STRUCTURE_PROP]: _was, ...rest } = target.properties
      b.set(target.id, 'properties', cmd.keep ? rest : { ...rest, [STRUCTURE_PROP]: STRUCTURE_FLAT })
      return b.result()
    }

    case 'importOrg': {
      importOrg(b, tree, cmd.text, ctx.newId, ctx.states)
      return b.ops.length > 0 ? b.result() : null
    }

    case 'addLogEntry': {
      const node = live(cmd.id)
      if (!node || node.log.some((e) => e.id === cmd.entryId)) return null
      const entry: LogEntry = { id: cmd.entryId, at: logStamp(ctx.now(), ctx.timeZone), text: cmd.text ?? '', deleted: false }
      b.setLog(node.id, [entry], [{ ...entry, text: '', deleted: true }])
      return b.result()
    }

    case 'setLogText':
    case 'deleteLogEntry': {
      const node = live(cmd.id)
      const found = node?.log.find((e) => e.id === cmd.entryId && !e.deleted)
      if (!node || !found) return null
      const entry = wire(found)
      const next = cmd.type === 'setLogText' ? { ...entry, text: cmd.text } : { ...entry, text: '', deleted: true }
      if (next.text === entry.text && next.deleted === entry.deleted) return null
      b.setLog(node.id, [next], [entry])
      return b.result()
    }

    case 'indent': {
      const node = live(cmd.id)
      if (!node) return null
      const { sibs, i } = siblingsOf(tree, node)
      if (i <= 0) return null
      const newParent = sibs[i - 1]
      b.move(node.id, newParent.id, rankAtEnd(tree, newParent.id))
      // Keep the moved node visible.
      if (newParent.collapsed) b.set(newParent.id, 'collapsed', false)
      return b.result()
    }

    case 'teleport': {
      const node = live(cmd.id)
      if (!node) return null
      let target = null
      if (cmd.parentId !== null) {
        target = live(cmd.parentId)
        if (!target) return null
        if (tree.subtreeIds(node.id).includes(target.id)) return null
      }
      const kids = tree.children(cmd.parentId)
      if (kids.length && kids[kids.length - 1].id === node.id) return null
      b.move(node.id, cmd.parentId, rankAtEnd(tree, cmd.parentId))
      if (target?.collapsed) b.set(target.id, 'collapsed', false)
      return b.result()
    }

    case 'outdent': {
      const node = live(cmd.id)
      if (!node) return null
      const parentId = tree.effectiveParent(node.id)
      if (parentId === null) return null
      const parent = tree.nodes.get(parentId)!
      const { sibs: parentSibs, i: pi } = siblingsOf(tree, parent)
      const { sibs, i } = siblingsOf(tree, node)
      b.move(node.id, tree.effectiveParent(parent.id), rankAfter(b, parentSibs, pi))
      appendAll(b, tree, sibs.slice(i + 1), node.id)
      return b.result()
    }

    case 'moveUp':
    case 'moveDown': {
      const node = live(cmd.id)
      if (!node) return null
      const { sibs, i } = siblingsOf(tree, node)
      const other = sibs[cmd.type === 'moveUp' ? i - 1 : i + 1]
      if (!other) return null
      b.set(node.id, 'rank', other.rank)
      b.set(other.id, 'rank', node.rank)
      return b.result(cmd.caret && { id: node.id, ...cmd.caret })
    }

    case 'deleteNode': {
      const node = live(cmd.id)
      if (!node) return null
      const ids = tree.subtreeIds(node.id)
      for (const id of ids) b.remove(id)
      // Undelete in the order the deletes were emitted.
      const inverse = b.ops.map((op) => ({ ...op, op_id: ctx.newId(), kind: 'undelete' as const }))

      const rows = tree.visibleRows(ctx.zoomId)
      const idx = rows.findIndex((r) => r.node.id === node.id)
      const inSubtree = new Set(ids)
      let focus: Focus | undefined
      if (idx > 0) {
        const prev = rows[idx - 1].node
        focus = { id: prev.id, field: 'title', offset: prev.title.length }
      } else if (idx === 0) {
        const next = rows.find((r) => !inSubtree.has(r.node.id))
        if (next) focus = { id: next.node.id, field: 'title', offset: 0 }
      }
      return b.result(focus, inverse)
    }
  }
}
