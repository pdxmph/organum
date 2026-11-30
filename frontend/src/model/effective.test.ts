import { describe, expect, it } from 'vitest'
import { effectiveParent } from './effective'
import { newNode, type Node } from './types'

function lookup(...nodes: Node[]) {
  const map = new Map(nodes.map((n) => [n.id, n]))
  return (id: string) => map.get(id)
}

describe('effectiveParent', () => {
  it('is null for a root node', () => {
    expect(effectiveParent(lookup(newNode({ id: 'a' })), 'a')).toBeNull()
  })

  it('is the stored parent when it is live and acyclic', () => {
    const get = lookup(newNode({ id: 'p' }), newNode({ id: 'c', parent_id: 'p' }))
    expect(effectiveParent(get, 'c')).toBe('p')
  })

  it('is the stored parent when a grandparent is missing (the parent goes to root, not the child)', () => {
    const get = lookup(newNode({ id: 'p', parent_id: 'ghost' }), newNode({ id: 'c', parent_id: 'p' }))
    expect(effectiveParent(get, 'c')).toBe('p')
    expect(effectiveParent(get, 'p')).toBeNull()
  })

  it('is null when the stored parent is missing', () => {
    expect(effectiveParent(lookup(newNode({ id: 'c', parent_id: 'ghost' })), 'c')).toBeNull()
  })

  it('is null when the stored parent is deleted', () => {
    const get = lookup(newNode({ id: 'p', deleted_at: 5 }), newNode({ id: 'c', parent_id: 'p' }))
    expect(effectiveParent(get, 'c')).toBeNull()
  })

  it('is null for a node that is its own parent', () => {
    expect(effectiveParent(lookup(newNode({ id: 'a', parent_id: 'a' })), 'a')).toBeNull()
  })

  it('is null for both members of a two-node cycle', () => {
    const get = lookup(newNode({ id: 'A', parent_id: 'B' }), newNode({ id: 'B', parent_id: 'A' }))
    expect(effectiveParent(get, 'A')).toBeNull()
    expect(effectiveParent(get, 'B')).toBeNull()
  })

  it('is null for every member of a longer cycle', () => {
    const get = lookup(
      newNode({ id: 'A', parent_id: 'C' }),
      newNode({ id: 'B', parent_id: 'A' }),
      newNode({ id: 'C', parent_id: 'B' }),
    )
    for (const id of ['A', 'B', 'C']) expect(effectiveParent(get, id)).toBeNull()
  })

  it('is null for a node under a live parent that is itself inside a cycle (the walk revisits a node)', () => {
    // X -> P, and P <-> Q. The walk from X never reaches X; it revisits P. Treated as a cycle: X at root.
    const get = lookup(
      newNode({ id: 'P', parent_id: 'Q' }),
      newNode({ id: 'Q', parent_id: 'P' }),
      newNode({ id: 'X', parent_id: 'P' }),
    )
    expect(effectiveParent(get, 'X')).toBeNull()
  })

  it('walks the stored chain through deleted ancestors when looking for a cycle', () => {
    // X -> P -> G(deleted) -> X: P is at root (deleted parent); X closes a stored cycle, so root too.
    const get = lookup(
      newNode({ id: 'X', parent_id: 'P' }),
      newNode({ id: 'P', parent_id: 'G' }),
      newNode({ id: 'G', parent_id: 'X', deleted_at: 3 }),
    )
    expect(effectiveParent(get, 'P')).toBeNull()
    expect(effectiveParent(get, 'X')).toBeNull()
  })

  it('is null for an unknown id', () => {
    expect(effectiveParent(lookup(), 'ghost')).toBeNull()
  })
})
