import type { Tree } from './tree'
import type { Node } from './types'

/**
 * Archive (issue #38; docs/superpowers/specs/2026-12-01-archive-design.md). Org's tag for an
 * archived tree, Organon's property naming the archive target, and the ARCHIVE_* properties
 * org writes on an archived heading (plus Organon's ARCHIVE_PARENT, for an exact dearchive).
 * OrganonCore's Archive.swift mirrors this file.
 */
export const ARCHIVE_TAG = 'ARCHIVE'
export const TARGET_PROP = 'ORGANON_ARCHIVE'
export const TARGET_VALUE = 'target'
export const ARCHIVE_PROPS = ['ARCHIVE_TIME', 'ARCHIVE_FILE', 'ARCHIVE_OLPATH', 'ARCHIVE_CATEGORY', 'ARCHIVE_TODO', 'ARCHIVE_ITAGS', 'ARCHIVE_PARENT'] as const

/**
 * Issue #84: on the target, `flat` files archived rows straight under it, as org's archive does.
 * Absent (the default), archiving keeps the outline's structure: the row goes under copies of its
 * old ancestors' headings inside the target (org's community `org-archive-subtree-hierarchical`).
 */
export const STRUCTURE_PROP = 'ORGANON_ARCHIVE_STRUCTURE'
export const STRUCTURE_FLAT = 'flat'
/** Issue #84: on a heading archiving made to mirror an ancestor; its value is that ancestor's id. */
export const MIRROR_PROP = 'ORGANON_ARCHIVE_MIRROR'

export const isTarget = (n: Node) => n.properties[TARGET_PROP] === TARGET_VALUE

/** Whether archiving under target keeps the outline's structure (the default, and with no target yet). */
export const keepsStructure = (target: Node | null) => target?.properties[STRUCTURE_PROP] !== STRUCTURE_FLAT

/** A heading archiving made to stand for one of an archived row's old ancestors. */
export const isMirror = (n: Node) => n.properties[MIRROR_PROP] !== undefined

/** True when the node carries the tag itself or is the archive target (ancestors aside). */
const marks = (n: Node) => n.tags.includes(ARCHIVE_TAG) || isTarget(n)

/** Whether the node, or any effective ancestor, is tagged ARCHIVE or is an archive target. */
export function isArchived(tree: Tree, id: string): boolean {
  const n = tree.nodes.get(id)
  if (!n) return false
  return marks(n) || tree.ancestors(id).some(marks)
}

/** A node that was filed by archiveSubtree (it carries ARCHIVE_TIME). */
export const wasArchived = (n: Node) => n.properties.ARCHIVE_TIME !== undefined

/** The live archive target: the first node in outline order carrying ORGANON_ARCHIVE: target. */
export function archiveTarget(tree: Tree): Node | null {
  const walk = (parentId: string | null): Node | null => {
    for (const n of tree.children(parentId)) {
      if (isTarget(n)) return n
      const found = walk(n.id)
      if (found) return found
    }
    return null
  }
  return walk(null)
}

/** The properties archiving writes on node (its old place, read before the move). */
export function archiveProps(tree: Tree, node: Node, time: string): Record<string, string> {
  const path = tree.ancestors(node.id)
  const props: Record<string, string> = { ARCHIVE_TIME: time }
  if (path.length) {
    props.ARCHIVE_OLPATH = path.map((a) => a.title).join('/')
    props.ARCHIVE_CATEGORY = path[0].title
    props.ARCHIVE_PARENT = path[path.length - 1].id
  }
  if (node.todo) props.ARCHIVE_TODO = node.todo
  return props
}

/** The node's properties with every ARCHIVE_* key removed. */
export function withoutArchiveProps(props: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(props)) if (!(ARCHIVE_PROPS as readonly string[]).includes(k)) out[k] = v
  return out
}

/**
 * Where dearchive puts node back: ARCHIVE_PARENT when live and not archived; else the heading
 * ARCHIVE_OLPATH names, title by title from the top (first unarchived match); else the top level.
 */
export function restoreParent(tree: Tree, node: Node): string | null {
  const usable = (id: string) => tree.isLive(id) && !isArchived(tree, id) && !tree.subtreeIds(node.id).includes(id)
  const parent = node.properties.ARCHIVE_PARENT
  if (parent && usable(parent)) return parent
  const olpath = node.properties.ARCHIVE_OLPATH
  if (olpath) {
    let at: string | null = null
    for (const title of olpath.split('/')) {
      const next: Node | undefined = tree.children(at).find((c) => c.title === title && usable(c.id))
      if (!next) return null
      at = next.id
    }
    return at
  }
  return null
}

/**
 * The ancestors a structured archive copies inside the target (issue #84): the node's old
 * ancestors, less those the target itself sits under (archiving under Work/Archive keeps
 * Project, not Work).
 */
export function mirroredAncestors(tree: Tree, node: Node, targetId: string | null): Node[] {
  const shared = new Set(targetId === null ? [] : [targetId, ...tree.ancestors(targetId).map((a) => a.id)])
  return tree.ancestors(node.id).filter((a) => !shared.has(a.id))
}

/** The mirror heading for ancestor under parentId: by the ancestor's id, else by title among mirrors. */
export function findMirror(tree: Tree, parentId: string, ancestor: Node): Node | undefined {
  const kids = tree.children(parentId).filter(isMirror)
  return kids.find((c) => c.properties[MIRROR_PROP] === ancestor.id) ?? kids.find((c) => c.title === ancestor.title)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `2026-12-01 Tue 14:03` as `1 Dec`, with the year when it isn't thisYear; null when unreadable. */
function shortDate(stamp: string, thisYear: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(stamp)
  if (!m) return null
  const day = `${Number(m[3])} ${MONTHS[Number(m[2]) - 1] ?? m[2]}`
  return Number(m[1]) === thisYear ? day : `${day} ${m[1]}`
}

/** The last path component of an ARCHIVE_FILE path. */
const baseName = (path: string) => path.split('/').filter(Boolean).pop() ?? path

/**
 * The quiet line an archived row shows (issue #84): where it came from and when.
 * `From Work › Project · archived 1 Dec`; files mode leads with the file (`From work.org › Project`);
 * from the top level, `Archived 1 Dec`. Null on a node archiving didn't file (no ARCHIVE_TIME).
 */
export function archiveOrigin(node: Node, thisYear: number = new Date().getFullYear()): string | null {
  const time = node.properties.ARCHIVE_TIME
  if (time === undefined) return null
  const path = [
    ...(node.properties.ARCHIVE_FILE ? [baseName(node.properties.ARCHIVE_FILE)] : []),
    ...(node.properties.ARCHIVE_OLPATH ? node.properties.ARCHIVE_OLPATH.split('/') : []),
  ].map((t) => t || 'untitled')
  const date = shortDate(time, thisYear)
  const when = date ? `archived ${date}` : 'archived'
  return path.length ? `From ${path.join(' › ')} · ${when}` : when[0].toUpperCase() + when.slice(1)
}

/** What restoring node does, for a menu or button (issue #84): `Restore to Work › Project`, `Restore to the top level`. */
export function restoreLabel(tree: Tree, node: Node): string {
  const parentId = restoreParent(tree, node)
  if (parentId === null) return 'Restore to the top level'
  const path = [...tree.ancestors(parentId), tree.nodes.get(parentId)!].map((n) => n.title || 'untitled')
  return `Restore to ${path.join(' › ')}`
}
