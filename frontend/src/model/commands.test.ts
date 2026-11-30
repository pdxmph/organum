import { describe, expect, it } from 'vitest'
import { runCommand, type Command, type Result } from './commands'
import { between, first } from './rank'
import { Tree } from './tree'
import { newNode, type Op } from './types'

const TS = 1000

function ctx(zoomId: string | null = null) {
  let n = 0
  return {
    deviceId: 'dev',
    zoomId,
    now: () => TS,
    newId: () => `id${String(++n).padStart(4, '0')}`,
  }
}

/** Builds a tree from [id, parent, rank, title, collapsed?] rows. */
function build(rows: Array<[string, string | null, string, string, boolean?]>): Tree {
  const t = new Tree()
  let n = 0
  for (const [id, parent_id, rank, title, collapsed] of rows) {
    t.applyOp({
      op_id: `seed${n++}`,
      device_id: 'seed',
      node_id: id,
      kind: 'create',
      value: newNode({ id, parent_id, rank, title, collapsed: collapsed ?? false }),
      ts: 1,
    })
  }
  return t
}

/**
 * a, b, c at root; a1, a2 under a; a1x under a1.
 */
function sample(opts: { aCollapsed?: boolean } = {}): Tree {
  return build([
    ['a', null, 'a', 'alpha', opts.aCollapsed],
    ['b', null, 'b', 'bravo'],
    ['c', null, 'c', 'charlie'],
    ['a1', 'a', 'a', 'a-one'],
    ['a2', 'a', 'b', 'a-two'],
    ['a1x', 'a1', 'a', 'a-one-x'],
  ])
}

/** The parts of an op a command decides; op_id/ts/device are checked separately. */
function shape(ops: Op[]) {
  return ops.map((o) => {
    const s: Record<string, unknown> = { node_id: o.node_id, kind: o.kind }
    if (o.field !== undefined) s.field = o.field
    if (o.kind === 'set') s.value = o.value
    return s
  })
}

function apply(tree: Tree, ops: Op[]): Tree {
  const t = tree.clone()
  for (const op of ops) t.applyOp(op)
  return t
}

function titles(t: Tree, parentId: string | null): string[] {
  return t.children(parentId).map((n) => n.title)
}

function ids(t: Tree, parentId: string | null): string[] {
  return t.children(parentId).map((n) => n.id)
}

/**
 * Applies ops then the inverse (re-stamped later, as the store does at undo
 * time) to a clone, and checks children() of root and every node matches.
 */
function expectRoundTrip(tree: Tree, result: Result) {
  const after = apply(tree, result.ops)
  const undone = apply(
    after,
    result.inverse.map((op, i) => ({ ...op, op_id: `undo${String(i).padStart(4, '0')}`, ts: op.ts + 1 })),
  )
  expect(undone.children(null)).toEqual(tree.children(null))
  for (const id of tree.nodes.keys()) expect(undone.children(id)).toEqual(tree.children(id))
  for (const id of undone.nodes.keys()) {
    if (!tree.nodes.has(id)) expect(undone.nodes.get(id)!.deleted_at).not.toBeNull()
  }
}

function run(tree: Tree, cmd: Command, zoomId: string | null = null): Result {
  const r = runCommand(tree, cmd, ctx(zoomId))
  expect(r).not.toBeNull()
  return r!
}

describe('runCommand', () => {
  it('stamps every op with ctx device, ts and fresh op ids', () => {
    const r = run(sample(), { type: 'indent', id: 'b' })
    const all = [...r.ops, ...r.inverse]
    for (const op of all) {
      expect(op.device_id).toBe('dev')
      expect(op.ts).toBe(TS)
    }
    expect(new Set(all.map((o) => o.op_id)).size).toBe(all.length)
  })

  it('does not mutate the tree it is given', () => {
    const t = sample()
    const before = JSON.stringify([...t.nodes.entries()])
    run(t, { type: 'deleteNode', id: 'a' })
    run(t, { type: 'outdent', id: 'a1' })
    expect(JSON.stringify([...t.nodes.entries()])).toBe(before)
  })

  it('returns null for an unknown node', () => {
    expect(runCommand(sample(), { type: 'indent', id: 'nope' }, ctx())).toBeNull()
  })

  describe('tied ranks', () => {
    it('a sibling after a node tied with the next lands between them: the tied ones move past it', () => {
      // Two roots created as "first" on two devices share a rank; ids order them.
      const t = build([
        ['x', null, 'V', 'x'],
        ['y', null, 'V', 'y'],
        ['z', null, 'l', 'z'],
      ])
      expect(ids(t, null)).toEqual(['x', 'y', 'z'])
      const r = run(t, { type: 'createSibling', afterId: 'x', title: 'new' })
      expect(ids(apply(t, r.ops), null)).toEqual(['x', r.focus!.id, 'y', 'z'])
      expect(shape(r.ops).filter((o) => o.kind === 'set')).toEqual([{ node_id: 'y', kind: 'set', field: 'rank', value: expect.any(String) }])
      expectRoundTrip(t, r)
    })
  })

  describe('createChild first', () => {
    it('puts the new node before the first child', () => {
      const t = sample()
      const r = run(t, { type: 'createChild', parentId: 'a', first: true })
      expect(ids(apply(t, r.ops), 'a')).toEqual(['id0001', 'a1', 'a2'])
      expect(r.focus).toEqual({ id: 'id0001', field: 'title', offset: 0 })
      expectRoundTrip(t, r)
    })
  })

  describe('createSibling', () => {
    it('puts the new node directly after, between after and next', () => {
      const t = sample()
      const r = run(t, { type: 'createSibling', afterId: 'a', title: 'new' })
      expect(r.ops).toHaveLength(1)
      const op = r.ops[0]
      expect(op.kind).toBe('create')
      expect(op.node_id).toBe('id0001')
      const v = op.value as ReturnType<typeof newNode>
      expect(v.parent_id).toBeNull()
      expect(v.rank).toBe(between('a', 'b'))
      expect(v.title).toBe('new')
      expect(shape(r.inverse)).toEqual([{ node_id: 'id0001', kind: 'delete' }])
      expect(r.focus).toEqual({ id: 'id0001', field: 'title', offset: 3 })
      expect(titles(apply(t, r.ops), null)).toEqual(['alpha', 'new', 'bravo', 'charlie'])
      expectRoundTrip(t, r)
    })

    it('carries a todo state when asked (the chained TODO), none otherwise', () => {
      const t = sample()
      const chained = run(t, { type: 'createSibling', afterId: 'a', todo: 'TODO' })
      expect((chained.ops[0].value as ReturnType<typeof newNode>).todo).toBe('TODO')
      const plain = run(t, { type: 'createSibling', afterId: 'a' })
      expect((plain.ops[0].value as ReturnType<typeof newNode>).todo).toBeNull()
    })

    it('uses an open end after the last sibling', () => {
      const t = sample()
      const r = run(t, { type: 'createSibling', afterId: 'a2' })
      const v = r.ops[0].value as ReturnType<typeof newNode>
      expect(v.parent_id).toBe('a')
      expect(v.rank).toBe(between('b', null))
      expect(v.title).toBe('')
      expect(r.focus).toEqual({ id: 'id0001', field: 'title', offset: 0 })
      expect(ids(apply(t, r.ops), 'a')).toEqual(['a1', 'a2', 'id0001'])
      expectRoundTrip(t, r)
    })
  })

  describe('createChild', () => {
    it('appends as the last child', () => {
      const t = sample()
      const r = run(t, { type: 'createChild', parentId: 'a', title: 'x' })
      const v = r.ops[0].value as ReturnType<typeof newNode>
      expect(v.parent_id).toBe('a')
      expect(v.rank).toBe(between('b', null))
      expect(shape(r.inverse)).toEqual([{ node_id: 'id0001', kind: 'delete' }])
      expect(r.focus).toEqual({ id: 'id0001', field: 'title', offset: 1 })
      expect(ids(apply(t, r.ops), 'a')).toEqual(['a1', 'a2', 'id0001'])
      expectRoundTrip(t, r)
    })

    it('uses first() on an empty parent', () => {
      const t = sample()
      const r = run(t, { type: 'createChild', parentId: 'b' })
      expect((r.ops[0].value as ReturnType<typeof newNode>).rank).toBe(first())
      expect(ids(apply(t, r.ops), 'b')).toEqual(['id0001'])
      expectRoundTrip(t, r)
    })

    it('appends at root when parentId is null', () => {
      const t = sample()
      const r = run(t, { type: 'createChild', parentId: null })
      expect(ids(apply(t, r.ops), null)).toEqual(['a', 'b', 'c', 'id0001'])
      expectRoundTrip(t, r)
    })

    it('createChild with todo and body makes a complete task in one create op', () => {
      const t = sample()
      const r = run(t, { type: 'createChild', parentId: null, title: 'Call', todo: 'NEXT', body: 'why' })
      expect(r.ops).toHaveLength(1)
      expect(r.ops[0]).toMatchObject({ kind: 'create', value: { title: 'Call', todo: 'NEXT', body: 'why' } })
      const after = apply(t, r.ops)
      expect(after.nodes.get(r.focus!.id)).toMatchObject({ todo: 'NEXT', body: 'why' })
      expectRoundTrip(t, r)
    })
  })

  describe('splitTitle', () => {
    it('leaves the head and creates the tail as the next sibling', () => {
      const t = build([
        ['x', null, 'a', 'abcdef'],
        ['y', null, 'b', 'other'],
      ])
      const r = run(t, { type: 'splitTitle', id: 'x', offset: 3 })
      const nid = r.ops[1].node_id
      expect(shape(r.ops)).toEqual([
        { node_id: 'x', kind: 'set', field: 'title', value: 'abc' },
        { node_id: nid, kind: 'create' },
      ])
      const v = r.ops[1].value as ReturnType<typeof newNode>
      expect(v.title).toBe('def')
      expect(v.rank).toBe(between('a', 'b'))
      expect(shape(r.inverse)).toEqual([
        { node_id: nid, kind: 'delete' },
        { node_id: 'x', kind: 'set', field: 'title', value: 'abcdef' },
      ])
      expect(r.focus).toEqual({ id: nid, field: 'title', offset: 0 })
      expect(titles(apply(t, r.ops), null)).toEqual(['abc', 'def', 'other'])
      expectRoundTrip(t, r)
    })

    it('gives the children to the new node when expanded', () => {
      const t = sample()
      const r = run(t, { type: 'splitTitle', id: 'a', offset: 2 })
      const nid = r.ops[1].node_id
      expect(shape(r.ops)).toEqual([
        { node_id: 'a', kind: 'set', field: 'title', value: 'al' },
        { node_id: nid, kind: 'create' },
        { node_id: 'a1', kind: 'set', field: 'parent_id', value: nid },
        { node_id: 'a2', kind: 'set', field: 'parent_id', value: nid },
      ])
      expect(shape(r.inverse)).toEqual([
        { node_id: 'a2', kind: 'set', field: 'parent_id', value: 'a' },
        { node_id: 'a1', kind: 'set', field: 'parent_id', value: 'a' },
        { node_id: nid, kind: 'delete' },
        { node_id: 'a', kind: 'set', field: 'title', value: 'alpha' },
      ])
      const after = apply(t, r.ops)
      expect(titles(after, null)).toEqual(['al', 'pha', 'bravo', 'charlie'])
      expect(ids(after, 'a')).toEqual([])
      expect(ids(after, nid)).toEqual(['a1', 'a2'])
      expect(ids(after, 'a1')).toEqual(['a1x'])
      expectRoundTrip(t, r)
    })

    it('keeps the children on the node when collapsed', () => {
      const t = sample({ aCollapsed: true })
      const r = run(t, { type: 'splitTitle', id: 'a', offset: 2 })
      const nid = r.ops[1].node_id
      expect(shape(r.ops)).toEqual([
        { node_id: 'a', kind: 'set', field: 'title', value: 'al' },
        { node_id: nid, kind: 'create' },
      ])
      const after = apply(t, r.ops)
      expect(ids(after, 'a')).toEqual(['a1', 'a2'])
      expect(ids(after, nid)).toEqual([])
      expectRoundTrip(t, r)
    })
  })

  describe('joinWithPrevious', () => {
    it('appends the title to the previous visible row and deletes the node', () => {
      // previous visible row of b is a2 (last row of a's expanded subtree)
      const t = sample()
      const r = run(t, { type: 'joinWithPrevious', id: 'b' })
      expect(shape(r.ops)).toEqual([
        { node_id: 'a2', kind: 'set', field: 'title', value: 'a-twobravo' },
        { node_id: 'b', kind: 'delete' },
      ])
      expect(shape(r.inverse)).toEqual([
        { node_id: 'b', kind: 'undelete' },
        { node_id: 'a2', kind: 'set', field: 'title', value: 'a-two' },
      ])
      expect(r.focus).toEqual({ id: 'a2', field: 'title', offset: 5 })
      const after = apply(t, r.ops)
      expect(titles(after, null)).toEqual(['alpha', 'charlie'])
      expect(titles(after, 'a')).toEqual(['a-one', 'a-twobravo'])
      expectRoundTrip(t, r)
    })

    it('skips rows hidden under a collapsed node', () => {
      const t = sample({ aCollapsed: true })
      const r = run(t, { type: 'joinWithPrevious', id: 'b' })
      expect(r.ops[0].node_id).toBe('a')
      expect(r.focus).toEqual({ id: 'a', field: 'title', offset: 5 })
      expectRoundTrip(t, r)
    })

    it('moves the children under the previous node, appended in order', () => {
      // previous visible row of q is pc
      const t = build([
        ['p', null, 'a', 'p'],
        ['pc', 'p', 'a', 'pc'],
        ['q', null, 'b', 'q'],
        ['q1', 'q', 'a', 'q1'],
        ['q2', 'q', 'b', 'q2'],
      ])
      const r = run(t, { type: 'joinWithPrevious', id: 'q' })
      expect(shape(r.ops)).toEqual([
        { node_id: 'pc', kind: 'set', field: 'title', value: 'pcq' },
        { node_id: 'q1', kind: 'set', field: 'parent_id', value: 'pc' },
        { node_id: 'q1', kind: 'set', field: 'rank', value: first() },
        { node_id: 'q2', kind: 'set', field: 'parent_id', value: 'pc' },
        { node_id: 'q2', kind: 'set', field: 'rank', value: between(first(), null) },
        { node_id: 'q', kind: 'delete' },
      ])
      expect(r.focus).toEqual({ id: 'pc', field: 'title', offset: 2 })
      const after = apply(t, r.ops)
      expect(ids(after, null)).toEqual(['p'])
      expect(ids(after, 'pc')).toEqual(['q1', 'q2'])
      expectRoundTrip(t, r)
    })

    it('appends after existing children of the previous node', () => {
      const t = build([
        ['p', null, 'a', 'p', true],
        ['p1', 'p', 'a', 'p1'],
        ['q', null, 'b', 'q'],
        ['q1', 'q', 'a', 'q1'],
      ])
      const r = run(t, { type: 'joinWithPrevious', id: 'q' })
      expect(ids(apply(t, r.ops), 'p')).toEqual(['p1', 'q1'])
      expectRoundTrip(t, r)
    })

    it('joins a first child into its parent; its children take its former place', () => {
      const t = sample()
      const r = run(t, { type: 'joinWithPrevious', id: 'a1' })
      expect(shape(r.ops)).toEqual([
        { node_id: 'a', kind: 'set', field: 'title', value: 'alphaa-one' },
        { node_id: 'a1x', kind: 'set', field: 'parent_id', value: 'a' },
        { node_id: 'a1x', kind: 'set', field: 'rank', value: between(null, 'b') },
        { node_id: 'a1', kind: 'delete' },
      ])
      expect(r.focus).toEqual({ id: 'a', field: 'title', offset: 5 })
      expect(ids(apply(t, r.ops), 'a')).toEqual(['a1x', 'a2'])
      expectRoundTrip(t, r)
    })

    it('keeps several children in order in the former place', () => {
      const t = build([
        ['p', null, 'a', 'p'],
        ['c', 'p', 'b', 'c'],
        ['c1', 'c', 'a', 'c1'],
        ['c2', 'c', 'b', 'c2'],
        ['d', 'p', 'c', 'd'],
      ])
      const r = run(t, { type: 'joinWithPrevious', id: 'c' })
      const k1 = between(null, 'c')
      expect(shape(r.ops).filter((o) => o.field === 'rank')).toEqual([
        { node_id: 'c1', kind: 'set', field: 'rank', value: k1 },
        { node_id: 'c2', kind: 'set', field: 'rank', value: between(k1, 'c') },
      ])
      expect(ids(apply(t, r.ops), 'p')).toEqual(['c1', 'c2', 'd'])
      expectRoundTrip(t, r)
    })

    it('appends a non-empty body to the previous body on a new line', () => {
      const t = build([
        ['x', null, 'a', 'x'],
        ['y', null, 'b', 'y'],
        ['z', null, 'c', 'z'],
      ])
      const t2 = apply(t, [
        { op_id: 'seedb1', device_id: 'seed', node_id: 'x', kind: 'set', field: 'body', value: 'xb', ts: 2 },
        { op_id: 'seedb2', device_id: 'seed', node_id: 'y', kind: 'set', field: 'body', value: 'yb', ts: 2 },
        { op_id: 'seedb3', device_id: 'seed', node_id: 'z', kind: 'set', field: 'body', value: 'zb', ts: 2 },
      ])
      const r = run(t2, { type: 'joinWithPrevious', id: 'y' })
      expect(shape(r.ops)).toEqual([
        { node_id: 'x', kind: 'set', field: 'title', value: 'xy' },
        { node_id: 'x', kind: 'set', field: 'body', value: 'xb\nyb' },
        { node_id: 'y', kind: 'delete' },
      ])
      expect(shape(r.inverse)).toEqual([
        { node_id: 'y', kind: 'undelete' },
        { node_id: 'x', kind: 'set', field: 'body', value: 'xb' },
        { node_id: 'x', kind: 'set', field: 'title', value: 'x' },
      ])
      expectRoundTrip(t2, r)
      const after = apply(t2, r.ops)
      const undone = apply(after, r.inverse.map((op, i) => ({ ...op, op_id: `u${i}`, ts: op.ts + 1 })))
      expect(undone.nodes.get('x')!.body).toBe('xb')
      expect(undone.nodes.get('y')!.body).toBe('yb')
    })

    it('uses the joined body alone when the previous body is empty', () => {
      const t = apply(sample(), [
        { op_id: 'seedb', device_id: 'seed', node_id: 'c', kind: 'set', field: 'body', value: 'cb', ts: 2 },
      ])
      const r = run(t, { type: 'joinWithPrevious', id: 'c' })
      expect(shape(r.ops)[1]).toEqual({ node_id: 'b', kind: 'set', field: 'body', value: 'cb' })
      expectRoundTrip(t, r)
    })

    it('emits no body op when the joined body is empty', () => {
      const r = run(sample(), { type: 'joinWithPrevious', id: 'c' })
      expect(r.ops.some((o) => o.field === 'body')).toBe(false)
    })

    it('returns null for the first visible row', () => {
      expect(runCommand(sample(), { type: 'joinWithPrevious', id: 'a' }, ctx())).toBeNull()
    })
  })

  describe('setTitle / setBody / setCollapsed', () => {
    it('setTitle emits one set and its inverse', () => {
      const t = sample()
      const r = run(t, { type: 'setTitle', id: 'b', title: 'B' })
      expect(shape(r.ops)).toEqual([{ node_id: 'b', kind: 'set', field: 'title', value: 'B' }])
      expect(shape(r.inverse)).toEqual([{ node_id: 'b', kind: 'set', field: 'title', value: 'bravo' }])
      expect(r.focus).toBeUndefined()
      expectRoundTrip(t, r)
    })

    it('setTitle with an unchanged value returns null', () => {
      expect(runCommand(sample(), { type: 'setTitle', id: 'b', title: 'bravo' }, ctx())).toBeNull()
    })

    it('setBody emits one set and its inverse', () => {
      const t = sample()
      const r = run(t, { type: 'setBody', id: 'b', body: 'text' })
      expect(shape(r.ops)).toEqual([{ node_id: 'b', kind: 'set', field: 'body', value: 'text' }])
      expect(shape(r.inverse)).toEqual([{ node_id: 'b', kind: 'set', field: 'body', value: '' }])
      expectRoundTrip(t, r)
    })

    it('setCollapsed emits one set and its inverse', () => {
      const t = sample()
      const r = run(t, { type: 'setCollapsed', id: 'a', collapsed: true })
      expect(shape(r.ops)).toEqual([{ node_id: 'a', kind: 'set', field: 'collapsed', value: true }])
      expect(shape(r.inverse)).toEqual([{ node_id: 'a', kind: 'set', field: 'collapsed', value: false }])
      expect(r.focus).toBeUndefined()
      expectRoundTrip(t, r)
    })
  })

  describe('foldAll / unfoldAll', () => {
    /** a (a1 (a1x), a2), b, d (d1 (d1x)) with the given rows collapsed. */
    function nested(collapsed: string[] = []): Tree {
      const c = (id: string) => collapsed.includes(id)
      return build([
        ['a', null, 'a', 'alpha', c('a')],
        ['b', null, 'b', 'bravo', c('b')],
        ['d', null, 'd', 'delta', c('d')],
        ['a1', 'a', 'a', 'a-one', c('a1')],
        ['a2', 'a', 'b', 'a-two', c('a2')],
        ['a1x', 'a1', 'a', 'a-one-x', c('a1x')],
        ['d1', 'd', 'a', 'd-one', c('d1')],
        ['d1x', 'd1', 'a', 'd-one-x', c('d1x')],
      ])
    }
    const collapsedIds = (t: Tree) => [...t.nodes.values()].filter((n) => n.collapsed).map((n) => n.id).sort()

    it('fold all collapses every open row with children in the whole outline, nested ones too', () => {
      const t = nested()
      const r = run(t, { type: 'foldAll', zoomId: null })
      expect(shape(r.ops)).toEqual([
        { node_id: 'a', kind: 'set', field: 'collapsed', value: true },
        { node_id: 'a1', kind: 'set', field: 'collapsed', value: true },
        { node_id: 'd', kind: 'set', field: 'collapsed', value: true },
        { node_id: 'd1', kind: 'set', field: 'collapsed', value: true },
      ])
      const after = apply(t, r.ops)
      expect(after.visibleRows(null).map((row) => row.node.id)).toEqual(['a', 'b', 'd'])
      expectRoundTrip(t, r)
    })

    it('fold all inside a zoom stays in the zoom and leaves the zoom node alone', () => {
      const t = nested()
      const r = run(t, { type: 'foldAll', zoomId: 'a' }, 'a')
      expect(shape(r.ops)).toEqual([{ node_id: 'a1', kind: 'set', field: 'collapsed', value: true }])
    })

    it('fold all skips rows already folded, and one undo step restores the exact mix', () => {
      const t = nested(['a1', 'd'])
      const r = run(t, { type: 'foldAll', zoomId: null })
      expect(shape(r.ops).map((o) => o.node_id)).toEqual(['a', 'd1'])
      const undone = apply(
        apply(t, r.ops),
        r.inverse.map((op, i) => ({ ...op, op_id: `undo${i}`, ts: op.ts + 1 })),
      )
      expect(collapsedIds(undone)).toEqual(['a1', 'd'])
      expect(r.focus).toBeUndefined()
    })

    it('fold all with nothing open to fold is refused', () => {
      expect(runCommand(nested(['a', 'a1', 'd', 'd1']), { type: 'foldAll', zoomId: null }, ctx())).toBeNull()
      // A leaf flagged collapsed is not foldable either way.
      expect(runCommand(build([['x', null, 'a', 'x']]), { type: 'foldAll', zoomId: null }, ctx())).toBeNull()
    })

    it('unfold all opens every folded row with children, hidden ones too', () => {
      // a1 is folded and hidden under a; d is folded and visible; b is a folded leaf.
      const t = nested(['a', 'a1', 'd', 'b'])
      const r = run(t, { type: 'unfoldAll', zoomId: null })
      expect(shape(r.ops)).toEqual([
        { node_id: 'a', kind: 'set', field: 'collapsed', value: false },
        { node_id: 'a1', kind: 'set', field: 'collapsed', value: false },
        { node_id: 'd', kind: 'set', field: 'collapsed', value: false },
      ])
      const after = apply(t, r.ops)
      expect(collapsedIds(after)).toEqual(['b'])
      expect(after.visibleRows(null)).toHaveLength(t.nodes.size)
      expectRoundTrip(t, r)
    })

    it('unfold all inside a zoom stays in the zoom and leaves the zoom node alone', () => {
      const t = nested(['a', 'a1', 'd'])
      const r = run(t, { type: 'unfoldAll', zoomId: 'a' }, 'a')
      expect(shape(r.ops)).toEqual([{ node_id: 'a1', kind: 'set', field: 'collapsed', value: false }])
    })

    it('unfold all with nothing folded is refused', () => {
      expect(runCommand(nested(), { type: 'unfoldAll', zoomId: null }, ctx())).toBeNull()
    })
  })

  describe('teleport', () => {
    it('moves the node to the end of the target', () => {
      const t = sample()
      const r = run(t, { type: 'teleport', id: 'b', parentId: 'c' })
      expect(shape(r.ops)).toEqual([
        { node_id: 'b', kind: 'set', field: 'parent_id', value: 'c' },
        { node_id: 'b', kind: 'set', field: 'rank', value: first() },
      ])
      expect(shape(r.inverse)).toEqual([
        { node_id: 'b', kind: 'set', field: 'rank', value: 'b' },
        { node_id: 'b', kind: 'set', field: 'parent_id', value: null },
      ])
      expect(r.focus).toBeUndefined()
      expectRoundTrip(t, r)
    })

    it('goes after the last child', () => {
      const t = sample()
      const r = run(t, { type: 'teleport', id: 'b', parentId: 'a' })
      expect(shape(r.ops)[1]).toEqual({ node_id: 'b', kind: 'set', field: 'rank', value: between('b', null) })
      expect(ids(apply(t, r.ops), 'a')).toEqual(['a1', 'a2', 'b'])
      expectRoundTrip(t, r)
    })

    it('unfolds a collapsed target in the same result', () => {
      const t = sample({ aCollapsed: true })
      const r = run(t, { type: 'teleport', id: 'b', parentId: 'a' })
      expect(shape(r.ops)[2]).toEqual({ node_id: 'a', kind: 'set', field: 'collapsed', value: false })
      expect(shape(r.inverse)[0]).toEqual({ node_id: 'a', kind: 'set', field: 'collapsed', value: true })
      expectRoundTrip(t, r)
    })

    it('moves to the top level', () => {
      const t = sample()
      const r = run(t, { type: 'teleport', id: 'a2', parentId: null })
      expect(ids(apply(t, r.ops), null)).toEqual(['a', 'b', 'c', 'a2'])
      expectRoundTrip(t, r)
    })

    it('refuses itself, its subtree, the same last spot, and a deleted row', () => {
      const t = sample()
      expect(runCommand(t, { type: 'teleport', id: 'a', parentId: 'a' }, ctx())).toBeNull()
      expect(runCommand(t, { type: 'teleport', id: 'a', parentId: 'a1x' }, ctx())).toBeNull()
      expect(runCommand(t, { type: 'teleport', id: 'a2', parentId: 'a' }, ctx())).toBeNull()
      expect(runCommand(t, { type: 'teleport', id: 'c', parentId: null }, ctx())).toBeNull()
      expect(runCommand(t, { type: 'teleport', id: 'nope', parentId: 'a' }, ctx())).toBeNull()
      const d = apply(t, run(t, { type: 'deleteNode', id: 'b' }).ops)
      expect(runCommand(d, { type: 'teleport', id: 'b', parentId: 'a' }, ctx())).toBeNull()
    })
  })

  describe('indent', () => {
    it('makes the node the last child of its previous sibling', () => {
      const t = sample()
      const r = run(t, { type: 'indent', id: 'b' })
      expect(shape(r.ops)).toEqual([
        { node_id: 'b', kind: 'set', field: 'parent_id', value: 'a' },
        { node_id: 'b', kind: 'set', field: 'rank', value: between('b', null) },
      ])
      expect(shape(r.inverse)).toEqual([
        { node_id: 'b', kind: 'set', field: 'rank', value: 'b' },
        { node_id: 'b', kind: 'set', field: 'parent_id', value: null },
      ])
      const after = apply(t, r.ops)
      expect(ids(after, null)).toEqual(['a', 'c'])
      expect(ids(after, 'a')).toEqual(['a1', 'a2', 'b'])
      expectRoundTrip(t, r)
    })

    it('uses first() when the previous sibling has no children', () => {
      const t = sample()
      const r = run(t, { type: 'indent', id: 'c' })
      expect(shape(r.ops)[1]).toEqual({ node_id: 'c', kind: 'set', field: 'rank', value: first() })
      expect(ids(apply(t, r.ops), 'b')).toEqual(['c'])
      expectRoundTrip(t, r)
    })

    it('expands a collapsed previous sibling', () => {
      const t = sample({ aCollapsed: true })
      const r = run(t, { type: 'indent', id: 'b' })
      expect(shape(r.ops)).toEqual([
        { node_id: 'b', kind: 'set', field: 'parent_id', value: 'a' },
        { node_id: 'b', kind: 'set', field: 'rank', value: between('b', null) },
        { node_id: 'a', kind: 'set', field: 'collapsed', value: false },
      ])
      expect(shape(r.inverse)).toEqual([
        { node_id: 'a', kind: 'set', field: 'collapsed', value: true },
        { node_id: 'b', kind: 'set', field: 'rank', value: 'b' },
        { node_id: 'b', kind: 'set', field: 'parent_id', value: null },
      ])
      expect(apply(t, r.ops).visibleRows(null).map((x) => x.node.id)).toContain('b')
      expectRoundTrip(t, r)
    })

    it('returns null for a first sibling', () => {
      expect(runCommand(sample(), { type: 'indent', id: 'a' }, ctx())).toBeNull()
      expect(runCommand(sample(), { type: 'indent', id: 'a1' }, ctx())).toBeNull()
    })
  })

  describe('outdent', () => {
    it('places the node after its parent and moves later siblings under it', () => {
      const t = build([
        ['p', null, 'a', 'p'],
        ['p1', 'p', 'a', 'p1'],
        ['p2', 'p', 'b', 'p2'],
        ['p3', 'p', 'c', 'p3'],
        ['p4', 'p', 'd', 'p4'],
        ['p2x', 'p2', 'a', 'p2x'],
        ['q', null, 'b', 'q'],
      ])
      const r = run(t, { type: 'outdent', id: 'p2' })
      const k3 = between('a', null)
      const k4 = between(k3, null)
      expect(shape(r.ops)).toEqual([
        { node_id: 'p2', kind: 'set', field: 'parent_id', value: null },
        { node_id: 'p2', kind: 'set', field: 'rank', value: between('a', 'b') },
        { node_id: 'p3', kind: 'set', field: 'parent_id', value: 'p2' },
        { node_id: 'p3', kind: 'set', field: 'rank', value: k3 },
        { node_id: 'p4', kind: 'set', field: 'parent_id', value: 'p2' },
        { node_id: 'p4', kind: 'set', field: 'rank', value: k4 },
      ])
      expect(shape(r.inverse)).toEqual([
        { node_id: 'p4', kind: 'set', field: 'rank', value: 'd' },
        { node_id: 'p4', kind: 'set', field: 'parent_id', value: 'p' },
        { node_id: 'p3', kind: 'set', field: 'rank', value: 'c' },
        { node_id: 'p3', kind: 'set', field: 'parent_id', value: 'p' },
        { node_id: 'p2', kind: 'set', field: 'rank', value: 'b' },
        { node_id: 'p2', kind: 'set', field: 'parent_id', value: 'p' },
      ])
      const after = apply(t, r.ops)
      expect(ids(after, null)).toEqual(['p', 'p2', 'q'])
      expect(ids(after, 'p')).toEqual(['p1'])
      expect(ids(after, 'p2')).toEqual(['p2x', 'p3', 'p4'])
      expectRoundTrip(t, r)
    })

    it('handles a last child with no later siblings', () => {
      const t = sample()
      const r = run(t, { type: 'outdent', id: 'a2' })
      expect(r.ops).toHaveLength(2)
      expect(ids(apply(t, r.ops), null)).toEqual(['a', 'a2', 'b', 'c'])
      expectRoundTrip(t, r)
    })

    it('returns null for a root-level node', () => {
      expect(runCommand(sample(), { type: 'outdent', id: 'b' }, ctx())).toBeNull()
    })
  })

  describe('moveUp / moveDown', () => {
    it('moveUp swaps ranks with the previous sibling', () => {
      const t = sample()
      const r = run(t, { type: 'moveUp', id: 'b' })
      expect(shape(r.ops)).toEqual([
        { node_id: 'b', kind: 'set', field: 'rank', value: 'a' },
        { node_id: 'a', kind: 'set', field: 'rank', value: 'b' },
      ])
      expect(shape(r.inverse)).toEqual([
        { node_id: 'a', kind: 'set', field: 'rank', value: 'a' },
        { node_id: 'b', kind: 'set', field: 'rank', value: 'b' },
      ])
      expect(ids(apply(t, r.ops), null)).toEqual(['b', 'a', 'c'])
      expectRoundTrip(t, r)
    })

    it('moveDown swaps ranks with the next sibling', () => {
      const t = sample()
      const r = run(t, { type: 'moveDown', id: 'a1' })
      expect(shape(r.ops)).toEqual([
        { node_id: 'a1', kind: 'set', field: 'rank', value: 'b' },
        { node_id: 'a2', kind: 'set', field: 'rank', value: 'a' },
      ])
      expect(ids(apply(t, r.ops), 'a')).toEqual(['a2', 'a1'])
      expectRoundTrip(t, r)
    })

    it('returns the caret it was given as focus on the moved node, and none without one', () => {
      const caret = { field: 'body' as const, offset: 3 }
      expect(run(sample(), { type: 'moveUp', id: 'b', caret }).focus).toEqual({ id: 'b', ...caret })
      expect(run(sample(), { type: 'moveDown', id: 'a1', caret }).focus).toEqual({ id: 'a1', ...caret })
      expect(run(sample(), { type: 'moveUp', id: 'b' }).focus).toBeUndefined()
    })

    it('returns null at the ends', () => {
      expect(runCommand(sample(), { type: 'moveUp', id: 'a' }, ctx())).toBeNull()
      expect(runCommand(sample(), { type: 'moveDown', id: 'c' }, ctx())).toBeNull()
      expect(runCommand(sample(), { type: 'moveDown', id: 'a2' }, ctx())).toBeNull()
    })
  })

  describe('deleteNode', () => {
    it('deletes every subtree node and undeletes them in the same order', () => {
      const t = sample()
      const r = run(t, { type: 'deleteNode', id: 'a' })
      expect(shape(r.ops)).toEqual([
        { node_id: 'a', kind: 'delete' },
        { node_id: 'a1', kind: 'delete' },
        { node_id: 'a1x', kind: 'delete' },
        { node_id: 'a2', kind: 'delete' },
      ])
      expect(shape(r.inverse)).toEqual([
        { node_id: 'a', kind: 'undelete' },
        { node_id: 'a1', kind: 'undelete' },
        { node_id: 'a1x', kind: 'undelete' },
        { node_id: 'a2', kind: 'undelete' },
      ])
      expect(ids(apply(t, r.ops), null)).toEqual(['b', 'c'])
      expectRoundTrip(t, r)
    })

    it('focuses the end of the previous visible row', () => {
      const r = run(sample(), { type: 'deleteNode', id: 'b' })
      expect(r.focus).toEqual({ id: 'a2', field: 'title', offset: 5 })
    })

    it('focuses the next visible row past the subtree when there is no previous', () => {
      const r = run(sample(), { type: 'deleteNode', id: 'a' })
      expect(r.focus).toEqual({ id: 'b', field: 'title', offset: 0 })
    })

    it('has no focus when nothing is left', () => {
      const t = build([['x', null, 'a', 'only']])
      const r = run(t, { type: 'deleteNode', id: 'x' })
      expect(r.focus).toBeUndefined()
      expectRoundTrip(t, r)
    })
  })

  describe('zoomed view', () => {
    it('joinWithPrevious returns null on the first child of the zoom root', () => {
      expect(runCommand(sample(), { type: 'joinWithPrevious', id: 'a1' }, ctx('a'))).toBeNull()
    })

    it('deleteNode of the zoom root\'s first child focuses the next row', () => {
      const t = sample()
      const r = run(t, { type: 'deleteNode', id: 'a1' }, 'a')
      expect(r.focus).toEqual({ id: 'a2', field: 'title', offset: 0 })
      expectRoundTrip(t, r)
    })

    it('deleteNode of the only row in the zoomed view has no focus', () => {
      const r = run(sample(), { type: 'deleteNode', id: 'a1x' }, 'a1')
      expect(r.focus).toBeUndefined()
    })

    it('joins between two children of a collapsed zoom root', () => {
      const t = sample({ aCollapsed: true })
      const r = run(t, { type: 'joinWithPrevious', id: 'a2' }, 'a')
      // a1 is expanded, so the row above a2 is a1x
      expect(r.ops[0]).toMatchObject({ node_id: 'a1x', field: 'title', value: 'a-one-xa-two' })
      expect(r.focus).toEqual({ id: 'a1x', field: 'title', offset: 7 })
      expectRoundTrip(t, r)
    })
  })

  describe('effective parent', () => {
    /** a, b at root; x deleted; c's stored parent is x, so it shows at root after b. */
    function orphaned(): Tree {
      const t = build([
        ['a', null, 'a', 'alpha'],
        ['b', null, 'b', 'bravo'],
        ['x', null, 'x', 'gone'],
        ['c', 'x', 'c', 'charlie'],
      ])
      t.applyOp({ op_id: 'seedz', device_id: 'seed', node_id: 'x', kind: 'delete', ts: 2 })
      expect(ids(t, null)).toEqual(['a', 'b', 'c'])
      return t
    }

    it('outdent of a node whose stored parent is deleted does nothing, as at root', () => {
      expect(runCommand(orphaned(), { type: 'outdent', id: 'c' }, ctx())).toBeNull()
    })

    it('indent moves it under its previous root-level sibling', () => {
      const t = orphaned()
      const r = run(t, { type: 'indent', id: 'c' })
      expect(shape(r.ops)).toEqual([
        { node_id: 'c', kind: 'set', field: 'parent_id', value: 'b' },
        { node_id: 'c', kind: 'set', field: 'rank', value: first() },
      ])
      const after = apply(t, r.ops)
      expect(ids(after, null)).toEqual(['a', 'b'])
      expect(ids(after, 'b')).toEqual(['c'])
    })

    it('moveUp swaps ranks with its previous root-level sibling', () => {
      const t = orphaned()
      const r = run(t, { type: 'moveUp', id: 'c' })
      expect(shape(r.ops)).toEqual([
        { node_id: 'c', kind: 'set', field: 'rank', value: 'b' },
        { node_id: 'b', kind: 'set', field: 'rank', value: 'c' },
      ])
      expect(ids(apply(t, r.ops), null)).toEqual(['a', 'c', 'b'])
    })
  })

  describe('task commands', () => {
    // 2026-11-21 (a Saturday) 09:05 local.
    const NOW = new Date(2026, 10, 21, 9, 5).getTime()
    const STAMP = '2026-11-21 Sat 09:05'
    const tctx = () => ({ ...ctx(), now: () => NOW })

    /** sample() with node b given these task fields. */
    function withTask(fields: Partial<Record<'todo' | 'closed' | 'tags' | 'scheduled', unknown>>): Tree {
      const t = sample()
      let n = 0
      for (const [field, value] of Object.entries(fields)) {
        t.applyOp({ op_id: `task${n++}`, device_id: 'seed', node_id: 'b', kind: 'set', field: field as 'todo', value, ts: 2 })
      }
      return t
    }

    function runT(tree: Tree, cmd: Command): Result {
      const r = runCommand(tree, cmd, tctx())
      expect(r).not.toBeNull()
      return r!
    }

    it('cycleTodo: null -> TODO writes only todo', () => {
      const t = sample()
      const r = runT(t, { type: 'cycleTodo', id: 'b' })
      expect(shape(r.ops)).toEqual([{ node_id: 'b', kind: 'set', field: 'todo', value: 'TODO' }])
      expect(r.focus).toBeUndefined()
    })

    it('cycleTodo: TODO -> DONE writes todo and closed at ctx.now()', () => {
      const t = withTask({ todo: 'TODO' })
      const r = runT(t, { type: 'cycleTodo', id: 'b' })
      expect(shape(r.ops)).toEqual([
        { node_id: 'b', kind: 'set', field: 'todo', value: 'DONE' },
        { node_id: 'b', kind: 'set', field: 'closed', value: STAMP },
      ])
      expect(r.focus).toBeUndefined()
    })

    it('cycleTodo: DONE -> null clears closed', () => {
      const t = withTask({ todo: 'DONE', closed: STAMP })
      const r = runT(t, { type: 'cycleTodo', id: 'b' })
      expect(shape(r.ops)).toEqual([
        { node_id: 'b', kind: 'set', field: 'todo', value: null },
        { node_id: 'b', kind: 'set', field: 'closed', value: null },
      ])
    })

    it('cycleTodo: WAITING -> null', () => {
      const t = withTask({ todo: 'WAITING' })
      const r = runT(t, { type: 'cycleTodo', id: 'b' })
      expect(shape(r.ops)).toEqual([{ node_id: 'b', kind: 'set', field: 'todo', value: null }])
    })

    it('setTodo DONE -> CANCELLED keeps closed', () => {
      const t = withTask({ todo: 'DONE', closed: '2026-11-01 Sun 08:00' })
      const r = runT(t, { type: 'setTodo', id: 'b', todo: 'CANCELLED' })
      expect(shape(r.ops)).toEqual([{ node_id: 'b', kind: 'set', field: 'todo', value: 'CANCELLED' }])
    })

    it('setTodo with an unchanged todo returns null', () => {
      expect(runCommand(withTask({ todo: 'NEXT' }), { type: 'setTodo', id: 'b', todo: 'NEXT' }, tctx())).toBeNull()
    })

    it('undo of TODO -> DONE restores both todo and closed', () => {
      const t = withTask({ todo: 'TODO' })
      const r = runT(t, { type: 'cycleTodo', id: 'b' })
      expect(shape(r.inverse)).toEqual([
        { node_id: 'b', kind: 'set', field: 'closed', value: null },
        { node_id: 'b', kind: 'set', field: 'todo', value: 'TODO' },
      ])
      const after = apply(t, r.ops)
      const undone = apply(after, r.inverse.map((op, i) => ({ ...op, op_id: `undo${i}`, ts: op.ts + 1 })))
      expect(undone.nodes.get('b')).toMatchObject({ todo: 'TODO', closed: null })
    })

    it('setTaskField tags equal element-wise returns null', () => {
      const t = withTask({ tags: ['work', 'home'] })
      expect(runCommand(t, { type: 'setTaskField', id: 'b', field: 'tags', value: ['work', 'home'] }, tctx())).toBeNull()
      const r = runT(t, { type: 'setTaskField', id: 'b', field: 'tags', value: ['work'] })
      expect(shape(r.ops)).toEqual([{ node_id: 'b', kind: 'set', field: 'tags', value: ['work'] }])
    })

    it('setTaskField scheduled sets a string and undoes back to null', () => {
      const t = sample()
      const r = runT(t, { type: 'setTaskField', id: 'b', field: 'scheduled', value: '2026-11-22 Sun' })
      expect(shape(r.ops)).toEqual([{ node_id: 'b', kind: 'set', field: 'scheduled', value: '2026-11-22 Sun' }])
      expect(shape(r.inverse)).toEqual([{ node_id: 'b', kind: 'set', field: 'scheduled', value: null }])
      expect(r.focus).toBeUndefined()
      expect(apply(t, r.ops).nodes.get('b')!.scheduled).toBe('2026-11-22 Sun')
      const undone = apply(apply(t, r.ops), r.inverse.map((op) => ({ ...op, op_id: 'undo', ts: op.ts + 1 })))
      expect(undone.nodes.get('b')!.scheduled).toBeNull()
    })

    it('setTaskField with an unchanged value returns null', () => {
      expect(runCommand(sample(), { type: 'setTaskField', id: 'b', field: 'priority', value: null }, tctx())).toBeNull()
    })
  })
})

describe('log commands', () => {
  // 2026-11-21 (a Saturday) 09:05 local.
  const NOW = new Date(2026, 10, 21, 9, 5).getTime()
  const AT = '[2026-11-21 Sat 09:05]'
  const lctx = () => ({ ...ctx(), now: () => NOW })

  function runL(tree: Tree, cmd: Command): Result {
    const r = runCommand(tree, cmd, lctx())
    expect(r).not.toBeNull()
    return r!
  }

  /** sample() with these wire entries on node id, set by one seed op. */
  function withLog(id: string, entries: Array<{ id: string; at: string; text: string; deleted?: boolean }>, t = sample()): Tree {
    t.applyOp({
      op_id: `log-${id}`,
      device_id: 'seed',
      node_id: id,
      kind: 'set',
      field: 'log',
      value: entries.map((e) => ({ deleted: false, ...e })),
      ts: 2,
    })
    return t
  }

  /** Applies the inverse after the ops, re-stamped later, as the store does at undo time. */
  function undo(tree: Tree, r: Result): Tree {
    return apply(apply(tree, r.ops), r.inverse.map((op, i) => ({ ...op, op_id: `undo${i}`, ts: op.ts + 1 })))
  }

  const plain = (t: Tree, id: string) => t.nodes.get(id)!.log.map(({ id, at, text, deleted }) => ({ id, at, text, deleted }))

  it('addLogEntry appends an empty entry stamped now; undo tombstones it', () => {
    const t = sample()
    const r = runL(t, { type: 'addLogEntry', id: 'b', entryId: 'E1' })
    expect(shape(r.ops)).toEqual([
      { node_id: 'b', kind: 'set', field: 'log', value: [{ id: 'E1', at: AT, text: '', deleted: false }] },
    ])
    expect(shape(r.inverse)).toEqual([
      { node_id: 'b', kind: 'set', field: 'log', value: [{ id: 'E1', at: AT, text: '', deleted: true }] },
    ])
    expect(r.focus).toBeUndefined()
    expect(plain(apply(t, r.ops), 'b')).toEqual([{ id: 'E1', at: AT, text: '', deleted: false }])
    expect(plain(undo(t, r), 'b')).toEqual([{ id: 'E1', at: AT, text: '', deleted: true }])
  })

  it('addLogEntry with text appends the entry with that text in one op; undo tombstones it', () => {
    const t = sample()
    const r = runL(t, { type: 'addLogEntry', id: 'b', entryId: 'E1', text: 'called back' })
    expect(shape(r.ops)).toEqual([
      { node_id: 'b', kind: 'set', field: 'log', value: [{ id: 'E1', at: AT, text: 'called back', deleted: false }] },
    ])
    expect(plain(undo(t, r), 'b')).toEqual([{ id: 'E1', at: AT, text: '', deleted: true }])
  })

  it('addLogEntry stamps in ctx.timeZone when given', () => {
    const at = Date.UTC(2026, 10, 23, 22, 2)
    const r = runCommand(sample(), { type: 'addLogEntry', id: 'b', entryId: 'E1' }, { ...ctx(), now: () => at, timeZone: 'America/Los_Angeles' })
    expect(shape(r!.ops)[0].value).toEqual([{ id: 'E1', at: '[2026-11-23 Mon 14:02]', text: '', deleted: false }])
  })

  it('addLogEntry returns null for an entry id already in the log, or an unknown node', () => {
    const t = withLog('b', [{ id: 'E1', at: AT, text: 'x' }])
    expect(runCommand(t, { type: 'addLogEntry', id: 'b', entryId: 'E1' }, lctx())).toBeNull()
    expect(runCommand(t, { type: 'addLogEntry', id: 'nope', entryId: 'E2' }, lctx())).toBeNull()
  })

  it('setLogText writes the entry with new text; undo restores the old text', () => {
    const t = withLog('b', [{ id: 'E1', at: AT, text: 'old' }])
    const r = runL(t, { type: 'setLogText', id: 'b', entryId: 'E1', text: 'new' })
    expect(shape(r.ops)).toEqual([
      { node_id: 'b', kind: 'set', field: 'log', value: [{ id: 'E1', at: AT, text: 'new', deleted: false }] },
    ])
    expect(shape(r.inverse)).toEqual([
      { node_id: 'b', kind: 'set', field: 'log', value: [{ id: 'E1', at: AT, text: 'old', deleted: false }] },
    ])
    expect(plain(apply(t, r.ops), 'b')[0].text).toBe('new')
    expect(plain(undo(t, r), 'b')[0].text).toBe('old')
  })

  it('setLogText returns null for unchanged text, a deleted entry or an unknown entry', () => {
    const t = withLog('b', [
      { id: 'E1', at: AT, text: 'same' },
      { id: 'E2', at: AT, text: '', deleted: true },
    ])
    expect(runCommand(t, { type: 'setLogText', id: 'b', entryId: 'E1', text: 'same' }, lctx())).toBeNull()
    expect(runCommand(t, { type: 'setLogText', id: 'b', entryId: 'E2', text: 'x' }, lctx())).toBeNull()
    expect(runCommand(t, { type: 'setLogText', id: 'b', entryId: 'E9', text: 'x' }, lctx())).toBeNull()
  })

  it('deleteLogEntry tombstones the entry; undo restores its text', () => {
    const t = withLog('b', [{ id: 'E1', at: AT, text: 'keep me' }])
    const r = runL(t, { type: 'deleteLogEntry', id: 'b', entryId: 'E1' })
    expect(shape(r.ops)).toEqual([
      { node_id: 'b', kind: 'set', field: 'log', value: [{ id: 'E1', at: AT, text: '', deleted: true }] },
    ])
    expect(shape(r.inverse)).toEqual([
      { node_id: 'b', kind: 'set', field: 'log', value: [{ id: 'E1', at: AT, text: 'keep me', deleted: false }] },
    ])
    expect(plain(apply(t, r.ops), 'b')).toEqual([{ id: 'E1', at: AT, text: '', deleted: true }])
    expect(plain(undo(t, r), 'b')).toEqual([{ id: 'E1', at: AT, text: 'keep me', deleted: false }])
  })

  it('deleteLogEntry returns null for an already deleted or unknown entry', () => {
    const t = withLog('b', [{ id: 'E2', at: AT, text: '', deleted: true }])
    expect(runCommand(t, { type: 'deleteLogEntry', id: 'b', entryId: 'E2' }, lctx())).toBeNull()
    expect(runCommand(t, { type: 'deleteLogEntry', id: 'b', entryId: 'E9' }, lctx())).toBeNull()
  })

  it('add, edit, undo edit, redo edit replay in order', () => {
    let t = sample()
    const add = runL(t, { type: 'addLogEntry', id: 'b', entryId: 'E1' })
    t = apply(t, add.ops.map((op) => ({ ...op, ts: 10 })))
    const edit = runL(t, { type: 'setLogText', id: 'b', entryId: 'E1', text: 'hello' })
    t = apply(t, edit.ops.map((op) => ({ ...op, ts: 11 })))
    t = apply(t, edit.inverse.map((op) => ({ ...op, op_id: 'u1', ts: 12 })))
    expect(plain(t, 'b')[0].text).toBe('')
    t = apply(t, edit.ops.map((op) => ({ ...op, op_id: 'r1', ts: 13 })))
    expect(plain(t, 'b')[0].text).toBe('hello')
  })

  it('joinWithPrevious moves the row\'s live entries onto the previous row, ids kept; undo tombstones them there', () => {
    const t = withLog('c', [
      { id: 'E1', at: AT, text: 'one' },
      { id: 'E2', at: '[2026-11-22 Sun 10:00]', text: 'two' },
      { id: 'E3', at: AT, text: '', deleted: true },
    ])
    const r = runL(t, { type: 'joinWithPrevious', id: 'c' })
    const logOps = shape(r.ops).filter((o) => o.field === 'log')
    expect(logOps).toEqual([
      {
        node_id: 'b',
        kind: 'set',
        field: 'log',
        value: [
          { id: 'E1', at: AT, text: 'one', deleted: false },
          { id: 'E2', at: '[2026-11-22 Sun 10:00]', text: 'two', deleted: false },
        ],
      },
    ])
    expect(shape(r.inverse).filter((o) => o.field === 'log')).toEqual([
      {
        node_id: 'b',
        kind: 'set',
        field: 'log',
        value: [
          { id: 'E1', at: AT, text: '', deleted: true },
          { id: 'E2', at: '[2026-11-22 Sun 10:00]', text: '', deleted: true },
        ],
      },
    ])
    expect(shape(r.ops).some((o) => o.node_id === 'c' && o.field === 'log')).toBe(false)
    const after = apply(t, r.ops)
    expect(plain(after, 'b').map((e) => e.text)).toEqual(['one', 'two'])
    const undone = undo(t, r)
    expect(plain(undone, 'b').every((e) => e.deleted)).toBe(true)
    expect(plain(undone, 'c')).toEqual(plain(t, 'c'))
    expect(undone.nodes.get('c')!.deleted_at).toBeNull()
    // Tombstones stay on b (by design), so compare the outline's shape, not whole nodes.
    expect(ids(undone, null)).toEqual(ids(t, null))
  })

  it('joinWithPrevious on a row with no live entries writes no log', () => {
    const t = withLog('c', [{ id: 'E3', at: AT, text: '', deleted: true }])
    const r = runL(t, { type: 'joinWithPrevious', id: 'c' })
    expect([...r.ops, ...r.inverse].some((o) => o.field === 'log')).toBe(false)
  })

  it('splitTitle writes no log op; the entries stay on the original node', () => {
    const t = withLog('b', [{ id: 'E1', at: AT, text: 'note' }])
    const r = runL(t, { type: 'splitTitle', id: 'b', offset: 2 })
    expect([...r.ops, ...r.inverse].some((o) => o.field === 'log')).toBe(false)
    const after = apply(t, r.ops)
    expect(plain(after, 'b')).toEqual(plain(t, 'b'))
    const created = r.ops.find((o) => o.kind === 'create')!
    expect(after.nodes.get(created.node_id)!.log).toEqual([])
  })

  it('deleteNode then undo leaves a subtree\'s logs intact', () => {
    const t = withLog('a1', [{ id: 'E1', at: AT, text: 'deep' }], withLog('a', [{ id: 'E0', at: AT, text: 'top' }]))
    const r = runL(t, { type: 'deleteNode', id: 'a' })
    expect([...r.ops, ...r.inverse].some((o) => o.field === 'log')).toBe(false)
    const undone = undo(t, r)
    expect(undone.nodes.get('a')!.log).toEqual(t.nodes.get('a')!.log)
    expect(undone.nodes.get('a1')!.log).toEqual(t.nodes.get('a1')!.log)
  })
})
