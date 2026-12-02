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

export const isTarget = (n: Node) => n.properties[TARGET_PROP] === TARGET_VALUE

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
