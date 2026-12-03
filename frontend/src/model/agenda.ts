import { ARCHIVE_TAG, isArchived } from './archive'
import { shownText } from './markup'
import { addDays, daysBetween, parseOrgTimestamp } from './orgDate'
import type { Tree } from './tree'
import { isActive, type Node, type Priority } from './types'

export type AgendaItem = {
  node: Node
  kind: 'deadline' | 'scheduled'
  date: string
  time: string | null
  /** Calendar days before today; 0 unless the item is in Overdue. */
  overdueDays: number
}

export type AgendaSection = {
  /** `overdue`, `today`, or the section's date for each of the `days - 1` days after today. */
  key: 'overdue' | 'today' | string
  title: string
  /** null for Overdue. */
  date: string | null
  items: AgendaItem[]
}

export type OpenGroup = { head: Node; items: Node[] }

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const PRIORITY_ORDER: Record<Priority, number> = { A: 0, B: 1, C: 2 }
const KINDS = ['deadline', 'scheduled'] as const

function weekdayName(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return WEEKDAY_NAMES[new Date(y, m - 1, d, 12).getDay()]
}

/**
 * Whether the node and every effective ancestor are undeleted. A deleted
 * stored parent never counts as an effective ancestor (`effectiveParent`
 * reparents its children to root, as the outline shows them), and every
 * effective ancestor is live, so this is just the node's own flag. A subtree
 * delete writes a delete op for each node in it, so tasks under a deleted
 * ancestor carry their own `deleted_at`.
 */
export function isLive(tree: Tree, id: string): boolean {
  const node = tree.nodes.get(id)
  return node !== undefined && node.deleted_at === null
}

const priorityRank = (p: Priority | null): number => (p === null ? 3 : PRIORITY_ORDER[p])

/**
 * Within-section order: deadlines before scheduled; then priority A, B, C,
 * none; then items with a time (ascending) before items without; then title;
 * then node id, so the order is total.
 */
export function compareItems(a: AgendaItem, b: AgendaItem): number {
  if (a.kind !== b.kind) return a.kind === 'deadline' ? -1 : 1
  const p = priorityRank(a.node.priority) - priorityRank(b.node.priority)
  if (p !== 0) return p
  if (a.time !== b.time) {
    if (a.time === null) return 1
    if (b.time === null) return -1
    return a.time < b.time ? -1 : 1
  }
  const t = a.node.title.localeCompare(b.node.title)
  if (t !== 0) return t
  // Last, the id in code-unit order (not the locale's), so the order is total and the same on every device.
  return a.node.id < b.node.id ? -1 : a.node.id > b.node.id ? 1 : 0
}

/**
 * The agenda: Overdue, Today, then one section per day for the next `days - 1` days
 * (six by default), always all of them in that order (empty ones included). An active node appears
 * once per date (`deadline`, `scheduled`) that falls in the window. Collapse is
 * ignored; deleted nodes never appear.
 */
export function agendaSections(tree: Tree, today: string, days = 7): AgendaSection[] {
  const lastOffset = days - 1
  const sections: AgendaSection[] = [{ key: 'overdue', title: 'Overdue', date: null, items: [] }]
  for (let i = 0; i <= lastOffset; i++) {
    const date = addDays(today, i)
    const title = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : weekdayName(date)
    sections.push({ key: i === 0 ? 'today' : date, title, date, items: [] })
  }

  for (const node of tree.nodes.values()) {
    if (!isActive(node.todo) || !isLive(tree, node.id) || isArchived(tree, node.id)) continue
    for (const kind of KINDS) {
      const raw = node[kind]
      if (raw === null) continue
      const ts = parseOrgTimestamp(raw)
      if (!ts) continue
      const offset = daysBetween(today, ts.date)
      if (offset > lastOffset) continue
      const overdueDays = offset < 0 ? -offset : 0
      const item: AgendaItem = { node, kind, date: ts.date, time: ts.time, overdueDays }
      sections[offset < 0 ? 0 : offset + 1].items.push(item)
    }
  }

  sections[0].items.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : compareItems(a, b)))
  for (const s of sections.slice(1)) s.items.sort(compareItems)
  return sections
}

/**
 * Active tasks grouped by their top-level ancestor (the task itself when it is
 * top-level). Groups follow the top level's outline order and items the
 * outline's pre-order; groups without active tasks are omitted. Collapse is
 * ignored; deleted nodes never appear. Ids in `keep` are included whatever
 * their state (the Open view's rows cycled out of active since it mounted).
 */
export function openGroups(tree: Tree, keep?: ReadonlySet<string>): OpenGroup[] {
  return groupByHead(tree, (node) => (isActive(node.todo) && !isArchived(tree, node.id)) || keep?.has(node.id) === true)
}

/** Live nodes carrying the tag, task or not, grouped as the Open view groups; archived trees only on /tag/ARCHIVE. */
export function tagGroups(tree: Tree, tag: string): OpenGroup[] {
  return groupByHead(tree, (node) => node.tags.includes(tag) && (tag === ARCHIVE_TAG || !isArchived(tree, node.id)))
}

/** Live nodes the predicate admits, grouped by top-level ancestor in outline order. */
export function groupByHead(tree: Tree, include: (node: Node) => boolean): OpenGroup[] {
  const siblingIndex = new Map<string, number>()
  const indexOf = (node: Node): number => {
    if (!siblingIndex.has(node.id)) {
      tree.children(tree.effectiveParent(node.id)).forEach((n, i) => siblingIndex.set(n.id, i))
    }
    return siblingIndex.get(node.id) ?? 0
  }

  const entries: Array<{ node: Node; path: Node[] }> = []
  for (const node of tree.nodes.values()) {
    if (!include(node) || !isLive(tree, node.id)) continue
    entries.push({ node, path: [...tree.ancestors(node.id), node] })
  }
  const keyed = entries.map((e) => ({ ...e, key: e.path.map(indexOf) }))
  keyed.sort((a, b) => {
    const n = Math.min(a.key.length, b.key.length)
    for (let i = 0; i < n; i++) if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i]
    return a.key.length - b.key.length
  })

  const groups: OpenGroup[] = []
  for (const { node, path } of keyed) {
    const head = path[0]
    const last = groups[groups.length - 1]
    if (last && last.head.id === head.id) last.items.push(node)
    else groups.push({ head, items: [node] })
  }
  return groups
}

/** A row seen in this view since it mounted: the section it was last in, and its item there. */
export type Seen<T> = { sectionKey: string; item: T }

/** One section as rendered: its heading and rows. */
export type ViewSection = {
  key: string
  title: string
  /** The Open view: the group's top-level node when it is itself a task, shown in the heading rather than as a row. */
  head?: Node
  date: string | null
  rows: ViewRow[]
}

/** `kind` and `overdue` mark the agenda note so it takes the scheduled, deadline or overdue colour. */
export type ViewRow = {
  key: string
  node: Node
  crumb: string
  note: string | null
  depth: number
  kind?: AgendaItem['kind']
  overdue?: boolean
}

export const titleOf = (node: Node) => node.title || 'untitled'

/** An agenda item's key: a node with both dates in the window is two rows. */
export const itemKey = (item: AgendaItem) => `${item.node.id}:${item.kind}`

export function noteFor(item: AgendaItem): string {
  const kind = item.kind.toUpperCase()
  if (item.overdueDays > 0) return `${kind} · ${item.overdueDays}d overdue`
  return item.time ? `${kind} · ${item.time}` : kind
}

export const crumbOf = (tree: Tree, id: string, skip: number) =>
  tree
    .ancestors(id)
    .slice(skip)
    .map((n) => shownText(n.title, tree.liveTitle) || 'untitled')
    .join(' › ')

/**
 * Whether a seen row's node may stay on screen: cycled on this page (`cycled`), still there and
 * undeleted, just no longer active. A row closed anywhere else (a sync, another device, the MCP)
 * leaves, as it would on a fresh view.
 */
export function stays(tree: Tree, id: string, cycled: ReadonlySet<string>): Node | null {
  if (!cycled.has(id)) return null
  const node = tree.nodes.get(id)
  return node && isLive(tree, id) && !isActive(node.todo) ? node : null
}

/**
 * The agenda sections, with rows cycled out of active on the page since mount
 * kept in their last section (Review Focus 3). `seen` is updated in place;
 * `cycled` is the nodes whose chip the page cycled.
 */
export function agendaView(
  tree: Tree,
  day: string,
  seen: Map<string, Seen<AgendaItem>>,
  cycled: ReadonlySet<string>,
): ViewSection[] {
  const sections = agendaSections(tree, day)
  const live = new Set<string>()
  for (const s of sections) {
    for (const item of s.items) {
      live.add(itemKey(item))
      seen.set(itemKey(item), { sectionKey: s.key, item })
    }
  }
  for (const [key, { sectionKey, item }] of seen) {
    if (live.has(key)) continue
    const node = stays(tree, item.node.id, cycled)
    const section = node && sections.find((s) => s.key === sectionKey)
    if (!node || !section) {
      seen.delete(key)
      continue
    }
    section.items.push({ ...item, node })
    // The same order as agendaSections: none of its keys change with the state, so the row keeps its place.
    if (section.key === 'overdue') {
      section.items.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : compareItems(a, b)))
    } else {
      section.items.sort(compareItems)
    }
  }
  return sections
    .filter((s) => s.items.length > 0 || s.key === 'today')
    .map((s) => ({
      key: s.key,
      title: s.title,
      date: s.date,
      rows: s.items.map((item) => ({
        key: itemKey(item),
        node: item.node,
        crumb: crumbOf(tree, item.node.id, 0),
        depth: 0,
        note: noteFor(item),
        kind: item.kind,
        overdue: item.overdueDays > 0,
      })),
    }))
}

/** The Open view's groups, with rows cycled out of active on the page since mount kept in their group. */
export function openView(tree: Tree, seen: Map<string, Seen<Node>>, cycled: ReadonlySet<string>): ViewSection[] {
  const keep = new Set<string>()
  for (const id of seen.keys()) {
    // An active one is back in openGroups on its own (and seen again below).
    if (stays(tree, id, cycled)) keep.add(id)
    else seen.delete(id)
  }
  const groups = openGroups(tree, keep)
  for (const g of groups) for (const node of g.items) seen.set(node.id, { sectionKey: g.head.id, item: node })
  return groupedSections(tree, groups)
}

/** A tag page (`/tag/:tag`): everything carrying the tag, grouped as the Open view is. Nothing sticks. */
export function tagView(tree: Tree, tag: string): ViewSection[] {
  return groupedSections(tree, tagGroups(tree, tag))
}

/** Groups as sections. Nested rows indent below the head, as in the outline; the crumb names the
 * ancestors only when the parent is not itself a row above (it would be redundant). */
export function groupedSections(tree: Tree, groups: OpenGroup[]): ViewSection[] {
  return groups.map((g) => {
    const shown = new Set(g.items.map((n) => n.id))
    // A top-level task is the heading itself (with its chip), not a row repeating it.
    const headIsTask = g.items[0]?.id === g.head.id
    return {
      key: g.head.id,
      title: titleOf(g.head),
      head: headIsTask ? g.items[0] : undefined,
      date: null,
      rows: (headIsTask ? g.items.slice(1) : g.items).map((node) => {
        const parent = tree.effectiveParent(node.id)
        return {
          key: node.id,
          node,
          crumb: parent !== null && shown.has(parent) ? '' : crumbOf(tree, node.id, 1),
          note: null,
          depth: tree.ancestors(node.id).length - 1,
        }
      }),
    }
  })
}
