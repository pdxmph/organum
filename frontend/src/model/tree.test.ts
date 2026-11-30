import { describe, expect, it } from 'vitest'
import { Tree } from './tree'
import { newNode, type Node, type NodeField, type Op, type StoredNode } from './types'

let seq = 0
function opId(): string {
  seq++
  return `01OP${String(seq).padStart(6, '0')}`
}

function create(node: Partial<Node> & { id: string }, ts = 1): Op {
  return { op_id: opId(), device_id: 'd1', node_id: node.id, kind: 'create', value: newNode(node), ts }
}

function set(node_id: string, field: NodeField, value: unknown, ts: number, op_id = opId()): Op {
  return { op_id, device_id: 'd1', node_id, kind: 'set', field, value, ts }
}

function del(node_id: string, ts: number): Op {
  return { op_id: opId(), device_id: 'd1', node_id, kind: 'delete', ts }
}

function undel(node_id: string, ts: number): Op {
  return { op_id: opId(), device_id: 'd1', node_id, kind: 'undelete', ts }
}

/** a, b, c at root; a1, a2 under a; a1x under a1. */
function sample(): Tree {
  const t = new Tree()
  for (const op of [
    create({ id: 'a', rank: 'a' }),
    create({ id: 'b', rank: 'b' }),
    create({ id: 'c', rank: 'c' }),
    create({ id: 'a2', parent_id: 'a', rank: 'b' }),
    create({ id: 'a1', parent_id: 'a', rank: 'a' }),
    create({ id: 'a1x', parent_id: 'a1', rank: 'a' }),
  ]) {
    t.applyOp(op)
  }
  return t
}

const ids = (nodes: Node[]) => nodes.map((n) => n.id)
const rows = (t: Tree, zoom: string | null) => t.visibleRows(zoom).map((r) => `${r.node.id}@${r.depth}`)

describe('newNode', () => {
  it('fills defaults', () => {
    expect(newNode({ id: 'x' })).toEqual({
      id: 'x', parent_id: null, rank: '', title: '', body: '', todo: null, priority: null,
      tags: [], scheduled: null, deadline: null, closed: null, collapsed: false,
      properties: {}, log: [], created_at: 0, updated_at: 0, deleted_at: null,
    })
  })
})

describe('Tree.applyOp', () => {
  it('creates a node, then sets its title', () => {
    const t = new Tree()
    expect(t.applyOp(create({ id: 'n', rank: 'a' }, 10))).toBe(true)
    expect(t.applyOp(set('n', 'title', 'Hello', 11))).toBe(true)
    expect(t.nodes.get('n')?.title).toBe('Hello')
  })

  it('ignores a create for an existing id', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'n', title: 'first' }))
    expect(t.applyOp(create({ id: 'n', title: 'second' }))).toBe(false)
    expect(t.nodes.get('n')?.title).toBe('first')
  })

  it('a set with an older ts loses', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'n' }, 1))
    t.applyOp(set('n', 'title', 'new', 20))
    expect(t.applyOp(set('n', 'title', 'old', 10))).toBe(false)
    expect(t.nodes.get('n')?.title).toBe('new')
  })

  it('a set with an equal ts and greater op_id wins; lesser op_id loses', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'n' }, 1))
    t.applyOp(set('n', 'title', 'm', 20, '01M'))
    expect(t.applyOp(set('n', 'title', 'z', 20, '01Z'))).toBe(true)
    expect(t.nodes.get('n')?.title).toBe('z')
    expect(t.applyOp(set('n', 'title', 'a', 20, '01A'))).toBe(false)
    expect(t.nodes.get('n')?.title).toBe('z')
  })

  it('tracks LWW per field independently', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'n' }, 1))
    t.applyOp(set('n', 'title', 'T', 50))
    expect(t.applyOp(set('n', 'body', 'B', 10))).toBe(true)
    expect(t.nodes.get('n')?.body).toBe('B')
  })

  it('a set older than the create loses', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'n', title: 'created' }, 100))
    expect(t.applyOp(set('n', 'title', 'stale', 50))).toBe(false)
    expect(t.nodes.get('n')?.title).toBe('created')
  })

  it('ignores a set for an unknown node_id', () => {
    const t = new Tree()
    expect(t.applyOp(set('ghost', 'title', 'x', 5))).toBe(false)
    expect(t.nodes.has('ghost')).toBe(false)
  })

  it('does not mutate a node object it has handed out', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'n', title: 'before' }))
    const before = t.nodes.get('n')!
    t.applyOp(set('n', 'title', 'after', 5))
    expect(before.title).toBe('before')
  })
})

describe('delete and undelete', () => {
  it('deleting a node and its subtree hides them from children and visibleRows', () => {
    const t = sample()
    for (const id of ['a', 'a1', 'a1x', 'a2']) expect(t.applyOp(del(id, 5))).toBe(true)
    expect(ids(t.children(null))).toEqual(['b', 'c'])
    expect(rows(t, null)).toEqual(['b@0', 'c@0'])
    expect(t.nodes.get('a')?.deleted_at).not.toBeNull()
  })

  it('deleting only a parent shows its live children at root; nothing is hidden', () => {
    const t = sample()
    t.applyOp(del('a', 5))
    expect(t.nodes.get('a1')?.parent_id).toBe('a')
    expect(t.effectiveParent('a1')).toBeNull()
    expect(rows(t, null)).toEqual(['a1@0', 'a1x@1', 'a2@0', 'b@0', 'c@0'])
  })

  it('undelete restores the node and its subtree', () => {
    const t = sample()
    t.applyOp(del('a', 5))
    expect(t.applyOp(undel('a', 6))).toBe(true)
    expect(t.nodes.get('a')?.deleted_at).toBeNull()
    expect(rows(t, null)).toEqual(['a@0', 'a1@1', 'a1x@2', 'a2@1', 'b@0', 'c@0'])
  })

  it('delete and undelete are LWW on deleted_at', () => {
    const t = sample()
    t.applyOp(undel('a', 10))
    expect(t.applyOp(del('a', 5))).toBe(false)
    expect(ids(t.children(null))).toEqual(['a', 'b', 'c'])
  })

  it('ignores a delete for an unknown node_id', () => {
    expect(new Tree().applyOp(del('ghost', 1))).toBe(false)
  })
})

describe('children', () => {
  it('orders by rank, then id', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'z', rank: 'a' }))
    t.applyOp(create({ id: 'y', rank: 'b' }))
    t.applyOp(create({ id: 'x', rank: 'a' }))
    expect(ids(t.children(null))).toEqual(['x', 'z', 'y'])
  })

  it('follows rank and parent changes', () => {
    const t = sample()
    t.applyOp(set('c', 'rank', '0', 5))
    expect(ids(t.children(null))).toEqual(['c', 'a', 'b'])
    t.applyOp(set('b', 'parent_id', 'a', 6))
    expect(ids(t.children(null))).toEqual(['c', 'a'])
    expect(ids(t.children('a'))).toEqual(['a1', 'a2', 'b']) // rank tie with a2 breaks by id
  })
})

describe('visibleRows', () => {
  it('is depth-first and rank-ordered from the root', () => {
    expect(rows(sample(), null)).toEqual(['a@0', 'a1@1', 'a1x@2', 'a2@1', 'b@0', 'c@0'])
  })

  it('skips children of a collapsed node but lists the node', () => {
    const t = sample()
    t.applyOp(set('a1', 'collapsed', true, 5))
    expect(rows(t, null)).toEqual(['a@0', 'a1@1', 'a2@1', 'b@0', 'c@0'])
  })

  it('never lists the zoomed node; its children are depth 0', () => {
    expect(rows(sample(), 'a')).toEqual(['a1@0', 'a1x@1', 'a2@0'])
  })

  it('shows the zoomed node children even when it is collapsed', () => {
    const t = sample()
    t.applyOp(set('a', 'collapsed', true, 5))
    expect(rows(t, 'a')).toEqual(['a1@0', 'a1x@1', 'a2@0'])
  })
})

describe('tree integrity (read-time repair)', () => {
  it('a set parent_id that makes a cycle is stored as given; both nodes show at root', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'A', rank: 'a' }))
    t.applyOp(create({ id: 'B', parent_id: 'A', rank: 'b' }))
    // A under B, while B is under A.
    expect(t.applyOp(set('A', 'parent_id', 'B', 5))).toBe(true)
    expect(t.nodes.get('A')?.parent_id).toBe('B')
    expect(t.nodes.get('B')?.parent_id).toBe('A')
    expect(t.effectiveParent('A')).toBeNull()
    expect(t.effectiveParent('B')).toBeNull()
    expect(rows(t, null)).toEqual(['A@0', 'B@0'])
  })

  it('a set parent_id to itself is stored; the node shows at root', () => {
    const t = sample()
    t.applyOp(set('a1', 'parent_id', 'a1', 5))
    expect(t.nodes.get('a1')?.parent_id).toBe('a1')
    expect(t.effectiveParent('a1')).toBeNull()
    // a1x hangs off the self-loop: its walk revisits a1, so it goes to root too.
    expect(rows(t, null)).toEqual(['a@0', 'a2@1', 'a1@0', 'a1x@0', 'b@0', 'c@0'])
  })

  it('a set parent_id under a deleted node is stored; the node shows at root', () => {
    const t = sample()
    t.applyOp(del('b', 5))
    t.applyOp(set('c', 'parent_id', 'b', 6))
    expect(t.nodes.get('c')?.parent_id).toBe('b')
    expect(ids(t.children(null))).toContain('c')
  })

  it('a set parent_id under a node inside a deleted subtree shows the node at root', () => {
    const t = sample()
    for (const id of ['a', 'a1', 'a1x', 'a2']) t.applyOp(del(id, 5))
    t.applyOp(set('c', 'parent_id', 'a1', 6))
    expect(t.nodes.get('c')?.parent_id).toBe('a1')
    expect(ids(t.children(null))).toEqual(['b', 'c'])
  })

  it('a set parent_id under an unknown node is stored; the node shows at root', () => {
    const t = sample()
    t.applyOp(set('a1', 'parent_id', 'ghost', 5))
    expect(t.nodes.get('a1')?.parent_id).toBe('ghost')
    expect(ids(t.children(null))).toEqual(['a', 'a1', 'b', 'c']) // rank tie with a breaks by id
  })

  it('a node under a live parent that is inside a cycle shows at root', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'P', rank: 'a' }))
    t.applyOp(create({ id: 'Q', parent_id: 'P', rank: 'b' }))
    t.applyOp(create({ id: 'X', parent_id: 'P', rank: 'c' }))
    t.applyOp(set('P', 'parent_id', 'Q', 5))
    expect(t.effectiveParent('X')).toBeNull()
    expect(rows(t, null)).toEqual(['P@0', 'Q@0', 'X@0'])
  })

  it('breaking a cycle re-derives the members and the nodes hanging off them', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'P', rank: 'a' }))
    t.applyOp(create({ id: 'Q', parent_id: 'P', rank: 'b' }))
    t.applyOp(create({ id: 'X', parent_id: 'P', rank: 'c' }))
    t.applyOp(set('P', 'parent_id', 'Q', 5))
    t.applyOp(set('P', 'parent_id', null, 6))
    expect(rows(t, null)).toEqual(['P@0', 'Q@1', 'X@1'])
  })
})

describe('create integrity (read-time repair)', () => {
  it('a create under an unknown parent shows at root, and moves under it when it arrives', () => {
    const t = sample()
    expect(t.applyOp(create({ id: 'n', parent_id: 'ghost', rank: 'z' }))).toBe(true)
    expect(t.nodes.get('n')?.parent_id).toBe('ghost')
    expect(ids(t.children(null))).toEqual(['a', 'b', 'c', 'n'])
    t.applyOp(create({ id: 'ghost', rank: 'y' }))
    expect(ids(t.children(null))).toEqual(['a', 'b', 'c', 'ghost'])
    expect(ids(t.children('ghost'))).toEqual(['n'])
  })

  it('a create under a deleted parent shows at root', () => {
    const t = sample()
    t.applyOp(del('b', 5))
    t.applyOp(create({ id: 'n', parent_id: 'b', rank: 'z' }, 6))
    expect(t.nodes.get('n')?.parent_id).toBe('b')
    expect(ids(t.children(null))).toEqual(['a', 'c', 'n'])
  })
})

describe('convergence', () => {
  /** P at root with child p1; the two concurrent ops are applied in both orders. */
  function bothOrders(ops: Op[], base: Op[]) {
    const one = new Tree()
    const two = new Tree()
    for (const op of base) {
      one.applyOp(op)
      two.applyOp(op)
    }
    for (const op of ops) one.applyOp(op)
    for (const op of [...ops].reverse()) two.applyOp(op)
    return [one, two] as const
  }

  it('create under P on one device and delete P on another: the child is at root in both orders', () => {
    const base = [create({ id: 'P', rank: 'a' }, 1), create({ id: 'p1', parent_id: 'P', rank: 'a' }, 1)]
    const deviceA = create({ id: 'c', parent_id: 'P', rank: 'b' }, 10)
    const deviceB = [del('p1', 11), del('P', 11)] // B's subtree delete knew only p1
    const [one, two] = bothOrders([deviceA, ...deviceB], base)
    for (const t of [one, two]) {
      expect(t.effectiveParent('c')).toBeNull()
      expect(rows(t, null)).toEqual(['c@0'])
    }
    expect(rows(one, null)).toEqual(rows(two, null))
  })

  it('A under B on one device and B under A on another: the same tree in both orders', () => {
    const base = [create({ id: 'A', rank: 'a' }, 1), create({ id: 'B', rank: 'b' }, 1)]
    const [one, two] = bothOrders([set('A', 'parent_id', 'B', 10), set('B', 'parent_id', 'A', 11)], base)
    expect(rows(one, null)).toEqual(['A@0', 'B@0'])
    expect(rows(one, null)).toEqual(rows(two, null))
    expect(one.export()).toEqual(two.export())
  })

  it('undeleting P restores the concurrently created child under P', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'P', rank: 'a' }, 1))
    t.applyOp(del('P', 5))
    t.applyOp(create({ id: 'c', parent_id: 'P', rank: 'a' }, 4))
    expect(rows(t, null)).toEqual(['c@0'])
    t.applyOp(undel('P', 6))
    expect(rows(t, null)).toEqual(['P@0', 'c@1'])
    expect(t.effectiveParent('c')).toBe('P')
  })
})

describe('ancestors and subtreeIds', () => {
  it('ancestors lists from the root down, excluding the node', () => {
    const t = sample()
    expect(ids(t.ancestors('a1x'))).toEqual(['a', 'a1'])
    expect(t.ancestors('a')).toEqual([])
  })

  it('subtreeIds lists the node and its live descendants depth-first', () => {
    const t = sample()
    expect(t.subtreeIds('a')).toEqual(['a', 'a1', 'a1x', 'a2'])
    t.applyOp(del('a1', 5))
    expect(t.subtreeIds('a')).toEqual(['a', 'a2'])
  })
})

describe('clone', () => {
  it('is independent of the original', () => {
    const t = sample()
    const c = t.clone()
    c.applyOp(set('a', 'title', 'changed', 5))
    c.applyOp(set('b', 'parent_id', 'a', 5))
    c.applyOp(del('c', 5))
    expect(t.nodes.get('a')?.title).toBe('')
    expect(ids(t.children(null))).toEqual(['a', 'b', 'c'])
    expect(t.fieldTs.get('a')?.title).not.toEqual(c.fieldTs.get('a')?.title)
    expect(ids(c.children(null))).toEqual(['a'])
  })

  it('copies the stored-parent index, so a change in the clone does not reach the original', () => {
    const t = sample()
    const c = t.clone()
    c.applyOp(set('b', 'parent_id', 'a1x', 5))
    // In the original, b is not under a1x: closing a loop through a must not drag b along.
    t.applyOp(set('a', 'parent_id', 'a1x', 6))
    // a -> a1x -> a1 -> a is a cycle; a2 hangs off it. All at root; b stays at root, untouched.
    expect(rows(t, null)).toEqual(['a@0', 'a1@0', 'a1x@0', 'a2@0', 'b@0', 'c@0'])
    expect(t.effectiveParent('b')).toBeNull()
    expect(ids(c.children('a1x'))).toEqual(['b'])
  })
})

describe('Tree.load', () => {
  it('indexes loaded nodes by parent in rank order and skips deleted ones', () => {
    const t = new Tree()
    t.load([
      newNode({ id: 'b', rank: 'n' }),
      newNode({ id: 'c', parent_id: 'a', rank: 'h' }),
      newNode({ id: 'a', rank: 'h' }),
      newNode({ id: 'd', rank: 'z', deleted_at: 5 }),
    ])
    expect(t.children(null).map((n) => n.id)).toEqual(['a', 'b'])
    expect(t.children('a').map((n) => n.id)).toEqual(['c'])
    expect(t.nodes.get('d')?.deleted_at).toBe(5)
  })

  it('loads stored nodes without their _ts field on the node', () => {
    const t = new Tree()
    t.load([{ ...newNode({ id: 'a' }), _ts: {} }])
    expect('_ts' in t.nodes.get('a')!).toBe(false)
  })

  it('applies read-time repair to loaded nodes', () => {
    const t = new Tree()
    t.load([
      newNode({ id: 'A', parent_id: 'B', rank: 'a' }),
      newNode({ id: 'B', parent_id: 'A', rank: 'b' }),
      newNode({ id: 'c', parent_id: 'ghost', rank: 'c' }),
    ])
    expect(rows(t, null)).toEqual(['A@0', 'B@0', 'c@0'])
  })

  it('gives loaded fields a zero stamp so any later op wins', () => {
    const t = new Tree()
    t.load([newNode({ id: 'a', title: 'old' })])
    expect(t.applyOp({ op_id: '0', device_id: 'd', node_id: 'a', kind: 'set', field: 'title', value: 'new', ts: 1 })).toBe(true)
    expect(t.nodes.get('a')?.title).toBe('new')
  })
})

describe('Tree.export and stamps', () => {
  it('round-trips stamps through export() and load(), so a stale op still loses after reload', () => {
    const t = sample()
    t.applyOp(set('a', 'title', 'kept', 50, '01Z'))
    t.applyOp(del('b', 40))
    const exported: StoredNode[] = JSON.parse(JSON.stringify(t.export()))
    const r = new Tree()
    r.load(exported)
    expect(r.export()).toEqual(t.export())
    expect(r.fieldTs.get('a')?.title).toEqual({ ts: 50, op_id: '01Z' })
    expect(r.fieldTs.get('b')?.deleted_at?.ts).toBe(40)
    expect(r.applyOp(set('a', 'title', 'stale', 49))).toBe(false)
    expect(r.applyOp(undel('b', 39))).toBe(false)
    expect(r.applyOp(set('a', 'title', 'newer', 51))).toBe(true)
  })

  it('export lists every node, deleted ones included, each with its stamps', () => {
    const t = sample()
    t.applyOp(del('c', 5))
    const out = t.export()
    expect(out.map((n) => n.id).sort()).toEqual(['a', 'a1', 'a1x', 'a2', 'b', 'c'])
    expect(out.find((n) => n.id === 'c')?._ts.deleted_at.ts).toBe(5)
  })

  it('export does not alias the tree stamps', () => {
    const t = sample()
    const out = t.export()
    out[0]._ts.title = { ts: 999, op_id: 'z' }
    expect(t.fieldTs.get(out[0].id)?.title.ts).not.toBe(999)
  })

  it('fills fields missing from _ts with a zero stamp', () => {
    const t = new Tree()
    t.load([{ ...newNode({ id: 'a' }), _ts: { title: { ts: 9, op_id: 'x' } } }])
    expect(t.fieldTs.get('a')?.body).toEqual({ ts: 0, op_id: '' })
    expect(t.fieldTs.get('a')?.title).toEqual({ ts: 9, op_id: 'x' })
  })
})

describe('incremental child index', () => {
  /** Seeded PRNG (mulberry32), so a failure reproduces. */
  function rng(seed: number) {
    return () => {
      seed |= 0
      seed = (seed + 0x6d2b79f5) | 0
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296
    }
  }

  const snapshot = (t: Tree) =>
    [...t.childIndex.entries()]
      .filter(([, kids]) => kids.length > 0)
      .map(([parent, kids]) => [parent, [...kids]] as const)
      .sort(([a], [b]) => String(a).localeCompare(String(b)))

  for (const seed of [1, 7, 42, 1234]) {
    it(`matches a full rebuild after a random op sequence (seed ${seed})`, () => {
      const rand = rng(seed)
      const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)]
      const pool = Array.from({ length: 24 }, (_, i) => `n${i}`)
      const ranks = ['a', 'b', 'c', 'd']
      const t = new Tree()
      for (let i = 0; i < 400; i++) {
        const id = pick(pool)
        const ts = i + 1
        const r = rand()
        let op: Op
        if (r < 0.25) op = create({ id, parent_id: rand() < 0.2 ? null : pick(pool), rank: pick(ranks) }, ts)
        else if (r < 0.6) op = set(id, 'parent_id', rand() < 0.15 ? null : pick(pool), ts)
        else if (r < 0.7) op = set(id, 'rank', pick(ranks), ts)
        else if (r < 0.85) op = del(id, ts)
        else op = undel(id, ts)
        t.applyOp(op)
        if (i % 50 === 49 || i === 399) {
          const rebuilt = new Tree()
          rebuilt.load(t.export())
          expect(snapshot(t)).toEqual(snapshot(rebuilt))
          for (const n of t.nodes.values()) expect(t.effectiveParent(n.id)).toBe(rebuilt.effectiveParent(n.id))
          // A clone stays equal, and its index is independent.
          const c = t.clone()
          expect(snapshot(c)).toEqual(snapshot(t))
        }
      }
      // Every live node is reachable from the root exactly once.
      const live = [...t.nodes.values()].filter((n) => n.deleted_at === null).map((n) => n.id).sort()
      expect(t.visibleRows(null).map((row) => row.node.id).sort()).toEqual(live)
    })
  }
})

describe('Tree.restamp', () => {
  it('lowers the stamp of every field the op still holds, leaving values alone', () => {
    const t = new Tree()
    const c = create({ id: 'a', title: 'x' }, 9000)
    t.applyOp(c)
    const s = set('a', 'title', 'far', 9999)
    t.applyOp(s)
    expect(t.restamp({ ...s, ts: 100 })).toBe(true)
    expect(t.fieldTs.get('a')?.title).toEqual({ ts: 100, op_id: s.op_id })
    expect(t.nodes.get('a')?.title).toBe('far')
    // A remote op between the clamped and the original ts now wins.
    expect(t.applyOp(set('a', 'title', 'remote', 500))).toBe(true)
    expect(t.restamp({ ...c, ts: 50 })).toBe(true)
    expect(t.fieldTs.get('a')?.rank).toEqual({ ts: 50, op_id: c.op_id })
    expect(t.fieldTs.get('a')?.title?.ts).toBe(500)
  })

  it('rewrites deleted_at to the clamped ts of the delete that holds it', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'a' }, 1))
    const d = del('a', 9999)
    t.applyOp(d)
    expect(t.nodes.get('a')?.deleted_at).toBe(9999)
    expect(t.restamp({ ...d, ts: 100 })).toBe(true)
    expect(t.nodes.get('a')?.deleted_at).toBe(100)
    expect(t.fieldTs.get('a')?.deleted_at).toEqual({ ts: 100, op_id: d.op_id })
  })

  it('leaves deleted_at null when an undelete is restamped', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'a' }, 1))
    t.applyOp(del('a', 2))
    const u = undel('a', 9999)
    t.applyOp(u)
    expect(t.restamp({ ...u, ts: 100 })).toBe(true)
    expect(t.nodes.get('a')?.deleted_at).toBeNull()
  })

  it('does nothing when the op no longer holds any field, or the node is unknown', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'a' }, 1))
    const lost = set('a', 'title', 'old', 0)
    t.applyOp(lost)
    expect(t.restamp({ ...lost, ts: 0 })).toBe(false)
    expect(t.restamp({ ...lost, node_id: 'nope' })).toBe(false)
  })
})

describe('the log field', () => {
  const AT = '[2026-11-23 Mon 14:02]'
  const note = (id: string, text: string) => ({ id, at: AT, text, deleted: false })

  it('merges set log ops by entry id instead of replacing the field', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'a' }, 1))
    const first = set('a', 'log', [note('01A', 'one')], 5, 'opA')
    expect(t.applyOp(first)).toBe(true)
    // An older op for another id: plain LWW would drop it, or replace the field.
    expect(t.applyOp(set('a', 'log', [note('01B', 'two')], 3, 'opB'))).toBe(true)
    expect(t.nodes.get('a')?.log).toEqual([
      { ...note('01A', 'one'), ts: 5, op_id: 'opA' },
      { ...note('01B', 'two'), ts: 3, op_id: 'opB' },
    ])
    expect(t.fieldTs.get('a')?.log).toEqual({ ts: 5, op_id: 'opA' })
    expect(t.applyOp(first)).toBe(false)
  })

  it('keeps a stored entry against an older set log after load', () => {
    const t = new Tree()
    t.load([
      {
        ...newNode({ id: 'a', log: [{ ...note('01A', 'stored'), ts: 10, op_id: 'opS' }] }),
        _ts: { log: { ts: 10, op_id: 'opS' } },
      },
    ])
    expect(t.applyOp(set('a', 'log', [note('01A', 'older')], 7, 'opO'))).toBe(false)
    expect(t.nodes.get('a')?.log[0].text).toBe('stored')
  })

  it('unions a loaded snapshot with entries already applied', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'a', title: 'x' }, 1))
    t.applyOp(set('a', 'log', [note('01B', 'local')], 5, 'opL'))
    const snapshot: StoredNode = {
      ...newNode({ id: 'a', title: 'x', log: [{ ...note('01A', 'remote'), ts: 4, op_id: 'opR' }] }),
      _ts: { log: { ts: 4, op_id: 'opR' } },
    }
    t.load([snapshot])
    t.load([snapshot])
    expect(t.nodes.get('a')?.log.map((e) => e.id)).toEqual(['01A', '01B'])
    expect(t.fieldTs.get('a')?.log).toEqual({ ts: 5, op_id: 'opL' })
  })

  it('gives op entries the op stamp, ignoring any stamp they carry', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'a', log: [{ ...note('01C', 'c'), ts: 9e15, op_id: 'zzz' }] }, 2))
    const s = set('a', 'log', [{ ...note('01A', 'far'), ts: 9e15, op_id: 'zzz' }], 5, 'opA')
    t.applyOp(s)
    const log = t.nodes.get('a')!.log
    expect(log.find((e) => e.id === '01A')).toMatchObject({ ts: 5, op_id: 'opA' })
    expect(log.find((e) => e.id === '01C')).toMatchObject({ ts: 2 })
    // So restamp governs it, and a later op beats it.
    expect(t.restamp({ ...s, ts: 3 })).toBe(true)
    expect(t.applyOp(set('a', 'log', [note('01A', 'later')], 4, 'opB'))).toBe(true)
    expect(t.nodes.get('a')!.log.find((e) => e.id === '01A')?.text).toBe('later')
  })

  it('restamps the entries the op set and leaves the others', () => {
    const t = new Tree()
    t.applyOp(create({ id: 'a' }, 1))
    t.applyOp(set('a', 'log', [note('01A', 'kept')], 5, 'opK'))
    const far = set('a', 'log', [note('01B', 'far')], 9999, 'opF')
    t.applyOp(far)
    expect(t.restamp({ ...far, ts: 100 })).toBe(true)
    const log = t.nodes.get('a')!.log
    expect(log.find((e) => e.id === '01B')).toMatchObject({ ts: 100, op_id: 'opF' })
    expect(log.find((e) => e.id === '01A')).toMatchObject({ ts: 5, op_id: 'opK' })
    expect(t.fieldTs.get('a')?.log).toEqual({ ts: 100, op_id: 'opF' })
  })
})

describe('isLive', () => {
  it('is true for a shown node, false for a deleted or unknown one', () => {
    const t = sample()
    expect(t.isLive('a1')).toBe(true)
    t.applyOp(del('a1', 5))
    expect(t.isLive('a1')).toBe(false)
    expect(t.isLive('nope')).toBe(false)
    t.applyOp(undel('a1', 6))
    expect(t.isLive('a1')).toBe(true)
  })
})
