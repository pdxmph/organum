import type { LogEntry } from './log'
import { exportSection } from './orgExport'
import { parseOrg, type OrgHeadline } from './orgParse'
import { mergeStates, parseTodoLine, todoStates, type TodoStates } from './todoStates'
import { between } from './rank'
import type { Tree } from './tree'
import type { Node, NodeField, Op } from './types'

/** What import needs from the command Builder (commands.ts). */
export interface ImportOps {
  create(fields: Partial<Node>, id?: string): string
  set(id: string, field: NodeField, value: unknown): void
  setLog(id: string, entries: LogEntry[], undo: LogEntry[]): void
  undelete(id: string): void
}

export const PREAMBLE_TITLE = 'Preamble'

/** One headline resolved to a node: an existing one (live or deleted) or one to create. */
type Placed = { h: OrgHeadline; id: string; existing: Node | undefined; parent: string | null; rank: string }

const bodyKey = (s: string) => s.replace(/\n+$/, '')

/**
 * Turns an org file into ops against tree (see the M4 plan's decisions).
 * A headline whose `:ID:` names a node updates it (undeleting it if needed);
 * any other headline creates one, with the file's `:ID:` as its id when that
 * id is new and not already used earlier in the file. Nodes in the file take
 * their parent and order from it; nodes absent from it are left alone. Only
 * fields that differ are written, so re-importing an export writes nothing.
 */
export function importOrg(b: ImportOps, tree: Tree, text: string, newId: () => string, states: TodoStates = todoStates()): void {
  const doc = parseOrg(text, states)
  // The node's own export is read back with the same keywords the file was.
  const read = doc.todoStates ? mergeStates(states, doc.todoStates).states : states
  const seen = new Set<string>()
  const placed: Placed[] = []
  const stack: Array<{ depth: number; id: string }> = []
  for (const h of doc.headlines) {
    while (stack.length > 0 && stack[stack.length - 1].depth >= h.depth) stack.pop()
    const parent = stack.length > 0 ? stack[stack.length - 1].id : null
    const fileId = h.id !== null && !seen.has(h.id) ? h.id : null
    const id = fileId ?? newId()
    seen.add(id)
    placed.push({ h, id, existing: tree.nodes.get(id), parent, rank: '' })
    stack.push({ depth: h.depth, id })
  }
  rank(tree, placed, seen)

  for (const p of placed) {
    const { h, id } = p
    const fields: Partial<Node> = {
      title: h.title, body: h.body, todo: h.todo, priority: h.priority, tags: h.tags,
      scheduled: h.scheduled, deadline: h.deadline, closed: h.closed, properties: h.properties,
    }
    let log: Node['log'] = []
    if (!p.existing) {
      b.create({ ...fields, parent_id: p.parent, rank: p.rank }, id)
    } else {
      const n = p.existing
      log = n.log
      if (n.deleted_at !== null) b.undelete(id)
      if (tree.effectiveParent(id) !== p.parent) b.set(id, 'parent_id', p.parent)
      if (n.rank !== p.rank) b.set(id, 'rank', p.rank)
      // Against how the node's own export reads back, not its stored values: org can't
      // say everything Organon can (a title starting "TODO", trailing spaces, padded
      // property values), and a re-imported export must write nothing.
      const own = parseOrg(exportSection(n, 0), read).headlines[0] as unknown as Record<string, unknown>
      for (const [f, v] of Object.entries(fields) as Array<[NodeField, unknown]>) {
        if (!same(own[f], v)) b.set(id, f, v)
      }
    }
    const taken = new Set<string>()
    const added: LogEntry[] = []
    for (const note of h.notes) {
      const match = log.find((e) => !e.deleted && !taken.has(e.id) && e.at === note.at && e.text === note.text)
      if (match) taken.add(match.id)
      else added.push({ id: newId(), at: note.at, text: note.text, deleted: false })
    }
    if (added.length > 0) b.setLog(id, added, added.map((e) => ({ ...e, text: '', deleted: true })))
  }

  // `#+TODO:` lines are the keywords' declaration (the import offers to add them to the states), not text to keep.
  const preamble = doc.preamble
    .split('\n')
    .filter((l) => parseTodoLine(l) === null)
    .join('\n')
    .replace(/^(?:[ \t]*\n)+/, '')
    .replace(/(?:\n[ \t]*)+$/, '')
  const roots = tree.children(null)
  const keptPreamble = roots.some((n) => n.title === PREAMBLE_TITLE && bodyKey(n.body) === preamble)
  if (preamble !== '' && !keptPreamble) {
    const ranks = [...roots.map((n) => n.rank), ...placed.filter((p) => p.parent === null).map((p) => p.rank)]
    const last = ranks.reduce<string | null>((m, r) => (m === null || r > m ? r : m), null)
    b.create({ title: PREAMBLE_TITLE, body: preamble, parent_id: null, rank: between(last, null) })
  }
}

function same(stored: unknown, incoming: unknown): boolean {
  if (stored !== null && incoming !== null && typeof stored === 'object' && !Array.isArray(stored)) {
    const a = stored as Record<string, string>
    const b = incoming as Record<string, string>
    const ka = Object.keys(a)
    return ka.length === Object.keys(b).length && ka.every((k) => b[k] === a[k])
  }
  if (Array.isArray(stored) && Array.isArray(incoming)) {
    return stored.length === incoming.length && stored.every((x, i) => x === incoming[i])
  }
  return stored === incoming
}

/**
 * Gives every placed headline a rank, per file parent. When the existing
 * nodes in a group already sit under that parent in file order, they keep
 * their ranks and new ones go between their neighbours; otherwise the whole
 * group is ranked in file order after the parent's last child that is not in the file.
 */
function rank(tree: Tree, placed: Placed[], inFile: Set<string>) {
  const groups = new Map<string | null, Placed[]>()
  for (const p of placed) {
    const g = groups.get(p.parent)
    if (g) g.push(p)
    else groups.set(p.parent, [p])
  }
  for (const [parent, group] of groups) {
    const kept = group.filter((p) => p.existing)
    // Rank ties (concurrent inserts) sort by id, so they are in order when the ids are;
    // new nodes need room between neighbours, so with any new node ranks must strictly rise.
    const fresh = kept.length < group.length
    const after = (a: Placed, z: Placed) =>
      a.existing!.rank < z.existing!.rank || (!fresh && a.existing!.rank === z.existing!.rank && a.id < z.id)
    const inOrder =
      kept.length > 0 &&
      kept.every((p, i) => tree.effectiveParent(p.id) === parent && p.existing!.deleted_at === null && (i === 0 || after(kept[i - 1], p)))
    if (inOrder) {
      let lo: string | null = null
      group.forEach((p, i) => {
        if (p.existing) {
          p.rank = p.existing.rank
          lo = p.rank
          return
        }
        const next = group.slice(i + 1).find((q) => q.existing)
        p.rank = between(lo, next ? next.existing!.rank : null)
        lo = p.rank
      })
    } else {
      const others = parent === null || tree.nodes.has(parent) ? tree.children(parent).filter((n) => !inFile.has(n.id)) : []
      let lo: string | null = others.length > 0 ? others[others.length - 1].rank : null
      for (const p of group) {
        p.rank = between(lo, null)
        lo = p.rank
      }
    }
  }
}

/** How many nodes an import's ops create, and how many existing ones they change. */
export function importSummary(ops: Op[]): { created: number; changed: number } {
  const created = new Set(ops.filter((o) => o.kind === 'create').map((o) => o.node_id))
  const changed = new Set(ops.filter((o) => !created.has(o.node_id)).map((o) => o.node_id))
  return { created: created.size, changed: changed.size }
}
