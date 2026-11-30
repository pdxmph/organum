import type { Node } from './types'

/**
 * The parent a node is shown under, derived at read time from the stored
 * (LWW) parent_id, so the tree is a pure function of the LWW state and two
 * devices that applied the same ops in any order show the same tree.
 *
 * Returns the stored parent, or null (root) when:
 * - the stored parent is missing (not arrived yet, or unknown) or deleted;
 * - the walk up the stored parent chain from the parent reaches `id` (the
 *   node is in a cycle);
 * - the walk revisits any node. This covers a node under a *live* parent that
 *   is itself inside a cycle it is not part of (X under P, P <-> Q): the walk
 *   never reaches X but would loop forever. Such a node is treated as a cycle
 *   too and goes to root, alongside the cycle's members.
 *
 * The walk follows stored parents only, through deleted ancestors as well,
 * and stops at a missing node or the root. Deletion matters only for the
 * immediate parent. The seen-set bounds the walk by the number of distinct
 * nodes on the chain, so it terminates on any state.
 *
 * Every non-null result is a live node, and the effective-parent graph is
 * acyclic (a cycle in it would be a stored cycle through the node, which the
 * walk rejects), so every live node is reachable from the root.
 */
export function effectiveParent(get: (id: string) => Node | undefined, id: string): string | null {
  const parentId = get(id)?.parent_id ?? null
  if (parentId === null) return null
  const parent = get(parentId)
  if (!parent || parent.deleted_at !== null) return null
  const seen = new Set<string>([id])
  let cur: string | null = parentId
  while (cur !== null) {
    if (seen.has(cur)) return null
    seen.add(cur)
    const n = get(cur)
    if (!n) break
    cur = n.parent_id
  }
  return parentId
}
