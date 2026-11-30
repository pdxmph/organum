import type { Tree } from '../model/tree'
import type { Node } from '../model/types'
import { fuzzyMatch } from './fuzzy'
import { shownTitle } from './search'

/** shown is the title as shown (heading links by live title); positions index it. */
export type JumpHit = { node: Node; shown: string; positions: number[]; order: number }

/**
 * Depth-first walk of the live tree under `zoomId` (the zoom node itself is not
 * visited), descending into collapsed nodes, like openFoldable in model/commands.
 */
function walk(tree: Tree, zoomId: string | null, visit: (node: Node, order: number) => boolean | void) {
  let order = 0
  const go = (parentId: string | null): boolean => {
    for (const node of tree.children(parentId)) {
      if (visit(node, order++) === false) return false
      if (!go(node.id)) return false
    }
    return true
  }
  go(zoomId)
}

/** Headings matching `query`, in document order, folded subtrees included. */
export function jumpHits(tree: Tree, zoomId: string | null, query: string): JumpHit[] {
  if (query.trim() === '') return []
  const hits: JumpHit[] = []
  walk(tree, zoomId, (node, order) => {
    const shown = shownTitle(tree, node.title)
    const m = fuzzyMatch(query, shown)
    if (m) hits.push({ node, shown, positions: m.positions, order })
  })
  return hits
}

/** Index of the first hit at or after `fromId`'s document position, else 0. */
export function jumpStart(
  hits: JumpHit[],
  tree: Tree,
  zoomId: string | null,
  fromId: string | null,
): number {
  if (fromId === null) return 0
  let from = -1
  walk(tree, zoomId, (node, order) => {
    if (node.id === fromId) {
      from = order
      return false
    }
  })
  if (from < 0) return 0
  const i = hits.findIndex(h => h.order >= from)
  return i < 0 ? 0 : i
}

/** Collapsed ancestors of `id` below the zoom, root-most first. */
export function foldedAncestors(tree: Tree, id: string, zoomId: string | null): string[] {
  const chain = tree.ancestors(id)
  const z = zoomId === null ? -1 : chain.findIndex(n => n.id === zoomId)
  if (zoomId !== null && z < 0) return []
  return chain
    .slice(z + 1)
    .filter(n => n.collapsed)
    .map(n => n.id)
}
