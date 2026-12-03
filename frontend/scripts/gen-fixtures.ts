/**
 * Generates the shared model fixtures in ../fixtures (repo root) from the
 * TypeScript model. Every case is lifted from rank.test.ts, tree.test.ts,
 * commands.test.ts, orgDate.test.ts, agenda.test.ts or editor/tags.test.ts,
 * and the expected values are whatever the TS model returns
 * today, so the fixtures pin current behaviour. The Go client is tested
 * against the same files; src/model/fixtures.test.ts replays them here.
 *
 * Output is deterministic: object keys are sorted, file names are fixed, and
 * the generated fixture directories are rewritten from scratch on every run.
 *
 * Run with `npm run fixtures`.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  agendaSections, agendaView, itemKey, openGroups, openView,
  type AgendaItem, type AgendaSection, type OpenGroup, type Seen, type ViewSection,
} from '../src/model/agenda'
import { runCommand, type Command } from '../src/model/commands'
import { addDays, daysBetween, formatOrgTimestamp, logStamp, parseOrgTimestamp, setDatePart } from '../src/model/orgDate'
import { between, first } from '../src/model/rank'
import { parseTags } from '../src/model/tags'
import { readDate } from '../src/model/readDate'
import { fastKeys } from '../src/model/todoStates'
import { Tree } from '../src/model/tree'
import { newNode, type Node, type NodeField, type Op } from '../src/model/types'

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../fixtures')

// ---------------------------------------------------------------------------
// Output helpers

/** Recursively sorts object keys; arrays keep their order. */
function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical)
  if (v !== null && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(v).sort()) {
      const x = (v as Record<string, unknown>)[k]
      if (x !== undefined) out[k] = canonical(x)
    }
    return out
  }
  return v
}

function write(rel: string, data: unknown) {
  const file = path.join(OUT, rel)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(canonical(data), null, 2) + '\n')
}

const key = (id: string | null) => id ?? 'root'

/** children() of root and every node the tree knows (deleted ones included). */
function childrenMap(t: Tree): Record<string, string[]> {
  const out: Record<string, string[]> = { root: t.children(null).map((n) => n.id) }
  for (const id of t.nodes.keys()) out[key(id)] = t.children(id).map((n) => n.id)
  return out
}

/** visibleRows() zoomed at root and at every node the tree knows. */
function visibleMap(t: Tree): Record<string, Array<{ id: string; depth: number }>> {
  const rows = (zoom: string | null) => t.visibleRows(zoom).map((r) => ({ id: r.node.id, depth: r.depth }))
  const out: Record<string, Array<{ id: string; depth: number }>> = { root: rows(null) }
  for (const id of t.nodes.keys()) out[key(id)] = rows(id)
  return out
}

/** Every node, deleted ones included, keyed by id, without its stamps. */
function nodesDump(t: Tree): Record<string, Node> {
  return Object.fromEntries(t.export().map(({ _ts, ...node }) => [node.id, node]))
}

function replay(ops: Op[], base = new Tree()): Tree {
  const t = base.clone()
  for (const op of ops) t.applyOp(op)
  return t
}

// ---------------------------------------------------------------------------
// rank/

function genRank() {
  const a = first()
  const cases = [
    { a: null, b: null },
    { a, b: null },
    { a: null, b: a },
    { a: 'a', b: 'b' },
    { a: 'a', b: 'a1' },
  ].map((c) => ({ ...c, expect: between(c.a, c.b) }))

  const lo = 'a'
  let hi = 'b'
  const chain: string[] = []
  for (let i = 0; i < 200; i++) {
    const k = between(lo, hi)
    chain.push(k)
    hi = k
  }
  write('rank/between.json', { cases, chain: { lo: 'a', hi: 'b', n: 200, expect: chain } })
  return 1
}

// ---------------------------------------------------------------------------
// ops/ — scenarios from tree.test.ts, with its create/set/del/undel helpers.

function treeOps() {
  let seq = 0
  const opId = () => `01OP${String(++seq).padStart(6, '0')}`
  const create = (node: Partial<Node> & { id: string }, ts = 1): Op => ({
    op_id: opId(), device_id: 'd1', node_id: node.id, kind: 'create', value: newNode(node), ts,
  })
  const set = (node_id: string, field: NodeField, value: unknown, ts: number, op_id = opId()): Op => ({
    op_id, device_id: 'd1', node_id, kind: 'set', field, value, ts,
  })
  const del = (node_id: string, ts: number): Op => ({ op_id: opId(), device_id: 'd1', node_id, kind: 'delete', ts })
  const undel = (node_id: string, ts: number): Op => ({ op_id: opId(), device_id: 'd1', node_id, kind: 'undelete', ts })
  /** a, b, c at root; a1, a2 under a; a1x under a1. */
  const sample = (): Op[] => [
    create({ id: 'a', rank: 'a' }),
    create({ id: 'b', rank: 'b' }),
    create({ id: 'c', rank: 'c' }),
    create({ id: 'a2', parent_id: 'a', rank: 'b' }),
    create({ id: 'a1', parent_id: 'a', rank: 'a' }),
    create({ id: 'a1x', parent_id: 'a1', rank: 'a' }),
  ]
  return { create, set, del, undel, sample }
}

type OpsHelpers = ReturnType<typeof treeOps>

/** P with child p1; device A creates c under P while device B deletes p1 and P. */
function concurrentCreateDelete({ create, del }: OpsHelpers, reversed: boolean): Op[] {
  const base = [create({ id: 'P', rank: 'a' }, 1), create({ id: 'p1', parent_id: 'P', rank: 'a' }, 1)]
  const concurrent = [create({ id: 'c', parent_id: 'P', rank: 'b' }, 10), del('p1', 11), del('P', 11)]
  return [...base, ...(reversed ? [...concurrent].reverse() : concurrent)]
}

/** A and B at root; A under B on one device, B under A on another. */
function concurrentCycle({ create, set }: OpsHelpers, reversed: boolean): Op[] {
  const base = [create({ id: 'A', rank: 'a' }, 1), create({ id: 'B', rank: 'b' }, 1)]
  const concurrent = [set('A', 'parent_id', 'B', 10), set('B', 'parent_id', 'A', 11)]
  return [...base, ...(reversed ? [...concurrent].reverse() : concurrent)]
}

/** Each scenario builds its ops with a fresh op_id counter, as listed in tree.test.ts order. */
const OPS_SCENARIOS: Record<string, (h: OpsHelpers) => Op[]> = {
  // Tree.applyOp
  'create-then-set-title': ({ create, set }) => [create({ id: 'n', rank: 'a' }, 10), set('n', 'title', 'Hello', 11)],
  'create-existing-id-ignored': ({ create }) => [create({ id: 'n', title: 'first' }), create({ id: 'n', title: 'second' })],
  'lww-older-loses': ({ create, set }) => [create({ id: 'n' }, 1), set('n', 'title', 'new', 20), set('n', 'title', 'old', 10)],
  'lww-equal-ts-opid': ({ create, set }) => [
    create({ id: 'n' }, 1),
    set('n', 'title', 'm', 20, '01M'),
    set('n', 'title', 'z', 20, '01Z'),
    set('n', 'title', 'a', 20, '01A'),
  ],
  'per-field': ({ create, set }) => [create({ id: 'n' }, 1), set('n', 'title', 'T', 50), set('n', 'body', 'B', 10)],
  'set-older-than-create': ({ create, set }) => [create({ id: 'n', title: 'created' }, 100), set('n', 'title', 'stale', 50)],
  'set-unknown-node': ({ set }) => [set('ghost', 'title', 'x', 5)],
  // delete and undelete
  'delete-subtree': ({ sample, del }) => [...sample(), del('a', 5)],
  'undelete': ({ sample, del, undel }) => [...sample(), del('a', 5), undel('a', 6)],
  'delete-undelete-lww': ({ sample, del, undel }) => [...sample(), undel('a', 10), del('a', 5)],
  'delete-unknown-node': ({ del }) => [del('ghost', 1)],
  // children
  'rank-tie-by-id': ({ create }) => [create({ id: 'z', rank: 'a' }), create({ id: 'y', rank: 'b' }), create({ id: 'x', rank: 'a' })],
  'rank-and-parent-changes': ({ sample, set }) => [...sample(), set('c', 'rank', '0', 5), set('b', 'parent_id', 'a', 6)],
  // visibleRows
  'sample': ({ sample }) => sample(),
  'collapsed-visible': ({ sample, set }) => [...sample(), set('a1', 'collapsed', true, 5)],
  'zoom-collapsed-root': ({ sample, set }) => [...sample(), set('a', 'collapsed', true, 5)],
  // tree integrity (read-time repair)
  'cycle-stored-both-root': ({ create, set }) => [
    create({ id: 'A', rank: 'a' }),
    create({ id: 'B', parent_id: 'A', rank: 'b' }),
    set('A', 'parent_id', 'B', 5),
  ],
  'self-parent-stored': ({ sample, set }) => [...sample(), set('a1', 'parent_id', 'a1', 5)],
  'under-deleted-stored': ({ sample, del, set }) => [...sample(), del('b', 5), set('c', 'parent_id', 'b', 6)],
  'under-deleted-subtree-root': ({ sample, del, set }) => [
    ...sample(),
    ...['a', 'a1', 'a1x', 'a2'].map((id) => del(id, 5)),
    set('c', 'parent_id', 'a1', 6),
  ],
  'under-unknown-stored': ({ sample, set }) => [...sample(), set('a1', 'parent_id', 'ghost', 5)],
  'live-parent-inside-cycle': ({ create, set }) => [
    create({ id: 'P', rank: 'a' }),
    create({ id: 'Q', parent_id: 'P', rank: 'b' }),
    create({ id: 'X', parent_id: 'P', rank: 'c' }),
    set('P', 'parent_id', 'Q', 5),
  ],
  'break-cycle-rederives': ({ create, set }) => [
    create({ id: 'P', rank: 'a' }),
    create({ id: 'Q', parent_id: 'P', rank: 'b' }),
    create({ id: 'X', parent_id: 'P', rank: 'c' }),
    set('P', 'parent_id', 'Q', 5),
    set('P', 'parent_id', null, 6),
  ],
  // create integrity (read-time repair)
  'create-under-unknown-then-arrives': ({ sample, create }) => [
    ...sample(),
    create({ id: 'n', parent_id: 'ghost', rank: 'z' }),
    create({ id: 'ghost', rank: 'y' }),
  ],
  'create-under-deleted': ({ sample, del, create }) => [...sample(), del('b', 5), create({ id: 'n', parent_id: 'b', rank: 'z' }, 6)],
  // convergence: the concurrent ops in both arrival orders
  'concurrent-create-delete-ab': (h) => concurrentCreateDelete(h, false),
  'concurrent-create-delete-ba': (h) => concurrentCreateDelete(h, true),
  'concurrent-cycle-ab': (h) => concurrentCycle(h, false),
  'concurrent-cycle-ba': (h) => concurrentCycle(h, true),
  'undelete-restores-concurrent-child': ({ create, del, undel }) => [
    create({ id: 'P', rank: 'a' }, 1),
    del('P', 5),
    create({ id: 'c', parent_id: 'P', rank: 'a' }, 4),
    undel('P', 6),
  ],
}

function genOps() {
  for (const [name, make] of Object.entries(OPS_SCENARIOS)) {
    const ops = make(treeOps())
    const t = replay(ops)
    write(`ops/${name}.json`, {
      ops,
      expect: { children: childrenMap(t), visible: visibleMap(t), nodes: nodesDump(t) },
    })
  }
  return Object.keys(OPS_SCENARIOS).length
}

// ---------------------------------------------------------------------------
// commands/ — cases from commands.test.ts, with its build/sample helpers.

type Ctx = { deviceId: string; ts: number; idPrefix: string; timeZone?: string }

const CTX: Ctx = { deviceId: 'dev', ts: 1000, idPrefix: 'id' }

/**
 * The task cases' context. commands.test.ts uses 2026-11-21 (a Saturday)
 * 09:05 device-local; the fixture pins the zone so the closed stamp does not
 * depend on the machine that generates or replays it.
 */
const TASK_CTX: Ctx = { deviceId: 'dev', ts: Date.UTC(2026, 10, 21, 17, 5), idPrefix: 'id', timeZone: 'America/Los_Angeles' }
const STAMP = '2026-11-21 Sat 09:05'

type Row = [string, string | null, string, string, boolean?]

/** build() from commands.test.ts, as the ops it applies. */
function build(rows: Row[]): Op[] {
  return rows.map(([id, parent_id, rank, title, collapsed], n) => ({
    op_id: `seed${n}`,
    device_id: 'seed',
    node_id: id,
    kind: 'create',
    value: newNode({ id, parent_id, rank, title, collapsed: collapsed ?? false }),
    ts: 1,
  }))
}

/** a, b, c at root; a1, a2 under a; a1x under a1. */
function sample(opts: { aCollapsed?: boolean } = {}): Op[] {
  return build([
    ['a', null, 'a', 'alpha', opts.aCollapsed],
    ['b', null, 'b', 'bravo'],
    ['c', null, 'c', 'charlie'],
    ['a1', 'a', 'a', 'a-one'],
    ['a2', 'a', 'b', 'a-two'],
    ['a1x', 'a1', 'a', 'a-one-x'],
  ])
}

const body = (op_id: string, node_id: string, value: string): Op => ({
  op_id, device_id: 'seed', node_id, kind: 'set', field: 'body', value, ts: 2,
})

type TaskField = 'todo' | 'closed' | 'scheduled' | 'deadline' | 'priority' | 'tags'

/** withTask() from commands.test.ts: sample() with node b given these task fields. */
function withTask(fields: Partial<Record<TaskField, unknown>>): Op[] {
  return [
    ...sample(),
    ...Object.entries(fields).map(([field, value], n): Op => ({
      op_id: `task${n}`, device_id: 'seed', node_id: 'b', kind: 'set', field: field as TaskField, value, ts: 2,
    })),
  ]
}

type Case = { seed: Op[]; command: Command; zoom?: string | null; ctx?: Ctx }

/** Named `<describe>-<it>`; an `it` that runs several commands gets -1, -2, ... */
const COMMAND_CASES: Record<string, Case> = {
  // runCommand
  'run-command-stamps-every-op-with-ctx-device-ts-and-fresh-op-ids': { seed: sample(), command: { type: 'indent', id: 'b' } },
  'run-command-does-not-mutate-the-tree-1': { seed: sample(), command: { type: 'deleteNode', id: 'a' } },
  'run-command-does-not-mutate-the-tree-2': { seed: sample(), command: { type: 'outdent', id: 'a1' } },
  'run-command-returns-null-for-an-unknown-node': { seed: sample(), command: { type: 'indent', id: 'nope' } },

  // createSibling
  'create-sibling-puts-the-new-node-directly-after': {
    seed: sample(), command: { type: 'createSibling', afterId: 'a', title: 'new' },
  },
  'create-sibling-uses-an-open-end-after-the-last-sibling': {
    seed: sample(), command: { type: 'createSibling', afterId: 'a2' },
  },

  // createChild
  'create-child-appends-as-the-last-child': { seed: sample(), command: { type: 'createChild', parentId: 'a', title: 'x' } },
  'create-child-uses-first-on-an-empty-parent': { seed: sample(), command: { type: 'createChild', parentId: 'b' } },
  'create-child-appends-at-root-when-parent-id-is-null': { seed: sample(), command: { type: 'createChild', parentId: null } },

  // splitTitle
  'split-title-leaves-the-head-and-creates-the-tail-as-the-next-sibling': {
    seed: build([['x', null, 'a', 'abcdef'], ['y', null, 'b', 'other']]),
    command: { type: 'splitTitle', id: 'x', offset: 3 },
  },
  'split-title-gives-the-children-to-the-new-node-when-expanded': {
    seed: sample(), command: { type: 'splitTitle', id: 'a', offset: 2 },
  },
  'split-title-keeps-the-children-on-the-node-when-collapsed': {
    seed: sample({ aCollapsed: true }), command: { type: 'splitTitle', id: 'a', offset: 2 },
  },

  // joinWithPrevious
  'join-with-previous-appends-the-title-to-the-previous-visible-row': {
    seed: sample(), command: { type: 'joinWithPrevious', id: 'b' },
  },
  'join-with-previous-skips-rows-hidden-under-a-collapsed-node': {
    seed: sample({ aCollapsed: true }), command: { type: 'joinWithPrevious', id: 'b' },
  },
  'join-with-previous-moves-the-children-under-the-previous-node': {
    seed: build([
      ['p', null, 'a', 'p'],
      ['pc', 'p', 'a', 'pc'],
      ['q', null, 'b', 'q'],
      ['q1', 'q', 'a', 'q1'],
      ['q2', 'q', 'b', 'q2'],
    ]),
    command: { type: 'joinWithPrevious', id: 'q' },
  },
  'join-with-previous-appends-after-existing-children-of-the-previous-node': {
    seed: build([
      ['p', null, 'a', 'p', true],
      ['p1', 'p', 'a', 'p1'],
      ['q', null, 'b', 'q'],
      ['q1', 'q', 'a', 'q1'],
    ]),
    command: { type: 'joinWithPrevious', id: 'q' },
  },
  'join-with-previous-joins-a-first-child-into-its-parent': {
    seed: sample(), command: { type: 'joinWithPrevious', id: 'a1' },
  },
  'join-with-previous-keeps-several-children-in-order-in-the-former-place': {
    seed: build([
      ['p', null, 'a', 'p'],
      ['c', 'p', 'b', 'c'],
      ['c1', 'c', 'a', 'c1'],
      ['c2', 'c', 'b', 'c2'],
      ['d', 'p', 'c', 'd'],
    ]),
    command: { type: 'joinWithPrevious', id: 'c' },
  },
  'join-with-previous-appends-a-non-empty-body-to-the-previous-body': {
    seed: [
      ...build([['x', null, 'a', 'x'], ['y', null, 'b', 'y'], ['z', null, 'c', 'z']]),
      body('seedb1', 'x', 'xb'),
      body('seedb2', 'y', 'yb'),
      body('seedb3', 'z', 'zb'),
    ],
    command: { type: 'joinWithPrevious', id: 'y' },
  },
  'join-with-previous-uses-the-joined-body-alone-when-the-previous-body-is-empty': {
    seed: [...sample(), body('seedb', 'c', 'cb')],
    command: { type: 'joinWithPrevious', id: 'c' },
  },
  'join-with-previous-emits-no-body-op-when-the-joined-body-is-empty': {
    seed: sample(), command: { type: 'joinWithPrevious', id: 'c' },
  },
  'join-with-previous-returns-null-for-the-first-visible-row': {
    seed: sample(), command: { type: 'joinWithPrevious', id: 'a' },
  },

  // setTitle / setBody / setCollapsed
  'set-fields-set-title-emits-one-set-and-its-inverse': { seed: sample(), command: { type: 'setTitle', id: 'b', title: 'B' } },
  'set-fields-set-title-with-an-unchanged-value-returns-null': {
    seed: sample(), command: { type: 'setTitle', id: 'b', title: 'bravo' },
  },
  'set-fields-set-body-emits-one-set-and-its-inverse': { seed: sample(), command: { type: 'setBody', id: 'b', body: 'text' } },
  'set-fields-set-collapsed-emits-one-set-and-its-inverse': {
    seed: sample(), command: { type: 'setCollapsed', id: 'a', collapsed: true },
  },

  // indent
  'indent-makes-the-node-the-last-child-of-its-previous-sibling': { seed: sample(), command: { type: 'indent', id: 'b' } },
  'indent-uses-first-when-the-previous-sibling-has-no-children': { seed: sample(), command: { type: 'indent', id: 'c' } },
  'indent-expands-a-collapsed-previous-sibling': { seed: sample({ aCollapsed: true }), command: { type: 'indent', id: 'b' } },
  'indent-returns-null-for-a-first-sibling-1': { seed: sample(), command: { type: 'indent', id: 'a' } },
  'indent-returns-null-for-a-first-sibling-2': { seed: sample(), command: { type: 'indent', id: 'a1' } },

  // outdent
  'outdent-places-the-node-after-its-parent-and-moves-later-siblings-under-it': {
    seed: build([
      ['p', null, 'a', 'p'],
      ['p1', 'p', 'a', 'p1'],
      ['p2', 'p', 'b', 'p2'],
      ['p3', 'p', 'c', 'p3'],
      ['p4', 'p', 'd', 'p4'],
      ['p2x', 'p2', 'a', 'p2x'],
      ['q', null, 'b', 'q'],
    ]),
    command: { type: 'outdent', id: 'p2' },
  },
  'outdent-handles-a-last-child-with-no-later-siblings': { seed: sample(), command: { type: 'outdent', id: 'a2' } },
  'outdent-returns-null-for-a-root-level-node': { seed: sample(), command: { type: 'outdent', id: 'b' } },

  // moveUp / moveDown
  'move-up-down-move-up-swaps-ranks-with-the-previous-sibling': { seed: sample(), command: { type: 'moveUp', id: 'b' } },
  'move-up-down-move-down-swaps-ranks-with-the-next-sibling': { seed: sample(), command: { type: 'moveDown', id: 'a1' } },
  'move-up-down-returns-the-caret-as-focus-1': {
    seed: sample(), command: { type: 'moveUp', id: 'b', caret: { field: 'body', offset: 3 } },
  },
  'move-up-down-returns-the-caret-as-focus-2': {
    seed: sample(), command: { type: 'moveDown', id: 'a1', caret: { field: 'body', offset: 3 } },
  },
  'move-up-down-returns-the-caret-as-focus-3': { seed: sample(), command: { type: 'moveUp', id: 'b' } },
  'move-up-down-returns-null-at-the-ends-1': { seed: sample(), command: { type: 'moveUp', id: 'a' } },
  'move-up-down-returns-null-at-the-ends-2': { seed: sample(), command: { type: 'moveDown', id: 'c' } },
  'move-up-down-returns-null-at-the-ends-3': { seed: sample(), command: { type: 'moveDown', id: 'a2' } },

  // deleteNode
  'delete-node-deletes-every-subtree-node-and-undeletes-them-in-the-same-order': {
    seed: sample(), command: { type: 'deleteNode', id: 'a' },
  },
  'delete-node-focuses-the-end-of-the-previous-visible-row': { seed: sample(), command: { type: 'deleteNode', id: 'b' } },
  'delete-node-focuses-the-next-visible-row-past-the-subtree': { seed: sample(), command: { type: 'deleteNode', id: 'a' } },
  'delete-node-has-no-focus-when-nothing-is-left': {
    seed: build([['x', null, 'a', 'only']]), command: { type: 'deleteNode', id: 'x' },
  },

  // zoomed view
  'zoomed-view-join-with-previous-returns-null-on-the-first-child-of-the-zoom-root': {
    seed: sample(), zoom: 'a', command: { type: 'joinWithPrevious', id: 'a1' },
  },
  'zoomed-view-delete-node-of-the-zoom-roots-first-child-focuses-the-next-row': {
    seed: sample(), zoom: 'a', command: { type: 'deleteNode', id: 'a1' },
  },
  'zoomed-view-delete-node-of-the-only-row-in-the-zoomed-view-has-no-focus': {
    seed: sample(), zoom: 'a1', command: { type: 'deleteNode', id: 'a1x' },
  },
  'zoomed-view-joins-between-two-children-of-a-collapsed-zoom-root': {
    seed: sample({ aCollapsed: true }), zoom: 'a', command: { type: 'joinWithPrevious', id: 'a2' },
  },

  // task commands
  'task-cycle-todo-null-to-todo-writes-only-todo': { ctx: TASK_CTX, seed: sample(), command: { type: 'cycleTodo', id: 'b' } },
  'task-cycle-todo-todo-to-done-writes-todo-and-closed-at-ctx-now': {
    ctx: TASK_CTX, seed: withTask({ todo: 'TODO' }), command: { type: 'cycleTodo', id: 'b' },
  },
  'task-cycle-todo-done-to-null-clears-closed': {
    ctx: TASK_CTX, seed: withTask({ todo: 'DONE', closed: STAMP }), command: { type: 'cycleTodo', id: 'b' },
  },
  'task-cycle-todo-waiting-to-null': { ctx: TASK_CTX, seed: withTask({ todo: 'WAITING' }), command: { type: 'cycleTodo', id: 'b' } },
  'task-cycle-todo-next-to-null': { ctx: TASK_CTX, seed: withTask({ todo: 'NEXT' }), command: { type: 'cycleTodo', id: 'b' } },
  'task-set-todo-done-to-cancelled-keeps-closed': {
    ctx: TASK_CTX,
    seed: withTask({ todo: 'DONE', closed: '2026-11-01 Sun 08:00' }),
    command: { type: 'setTodo', id: 'b', todo: 'CANCELLED' },
  },
  'task-set-todo-with-an-unchanged-todo-returns-null': {
    ctx: TASK_CTX, seed: withTask({ todo: 'NEXT' }), command: { type: 'setTodo', id: 'b', todo: 'NEXT' },
  },
  'task-set-task-field-tags-equal-element-wise-returns-null': {
    ctx: TASK_CTX, seed: withTask({ tags: ['work', 'home'] }), command: { type: 'setTaskField', id: 'b', field: 'tags', value: ['work', 'home'] },
  },
  'task-set-task-field-tags-writes-the-new-list': {
    ctx: TASK_CTX, seed: withTask({ tags: ['work', 'home'] }), command: { type: 'setTaskField', id: 'b', field: 'tags', value: ['work'] },
  },
  'task-set-task-field-scheduled-sets-a-string-and-undoes-back-to-null': {
    ctx: TASK_CTX, seed: sample(), command: { type: 'setTaskField', id: 'b', field: 'scheduled', value: '2026-11-22 Sun' },
  },
  'task-set-task-field-scheduled-replaces-an-existing-date': {
    ctx: TASK_CTX,
    seed: withTask({ todo: 'TODO', scheduled: '2026-11-21 Sat 14:00 +1w' }),
    command: { type: 'setTaskField', id: 'b', field: 'scheduled', value: '2026-11-28 Sat 14:00 +1w' },
  },
  'task-set-task-field-deadline-sets-a-string': {
    ctx: TASK_CTX, seed: sample(), command: { type: 'setTaskField', id: 'b', field: 'deadline', value: '2026-11-25 Wed' },
  },
  'task-set-task-field-deadline-clears-an-existing-deadline': {
    ctx: TASK_CTX, seed: withTask({ deadline: '2026-11-25 Wed' }), command: { type: 'setTaskField', id: 'b', field: 'deadline', value: null },
  },
  'task-set-task-field-priority-sets-a-priority': {
    ctx: TASK_CTX, seed: sample(), command: { type: 'setTaskField', id: 'b', field: 'priority', value: 'A' },
  },
  'task-set-task-field-priority-changes-an-existing-priority': {
    ctx: TASK_CTX, seed: withTask({ priority: 'B' }), command: { type: 'setTaskField', id: 'b', field: 'priority', value: 'C' },
  },
  'task-set-task-field-with-an-unchanged-value-returns-null': {
    ctx: TASK_CTX, seed: sample(), command: { type: 'setTaskField', id: 'b', field: 'priority', value: null },
  },
  'task-create-sibling-with-a-todo': {
    ctx: TASK_CTX, seed: sample(), command: { type: 'createSibling', afterId: 'b', title: 'new', todo: 'TODO' },
  },
}

function genCommands() {
  for (const [name, c] of Object.entries(COMMAND_CASES)) {
    const zoom = c.zoom ?? null
    const ctx = c.ctx ?? CTX
    const tree = replay(c.seed)
    let n = 0
    const r = runCommand(tree, c.command, {
      deviceId: ctx.deviceId,
      zoomId: zoom,
      now: () => ctx.ts,
      newId: () => `${ctx.idPrefix}${String(++n).padStart(4, '0')}`,
      timeZone: ctx.timeZone,
    })
    let expect: unknown = null
    if (r) {
      const after = replay(r.ops, tree)
      const undone = replay(
        r.inverse.map((op, i) => ({ ...op, op_id: `undo${String(i).padStart(4, '0')}`, ts: op.ts + 1 })),
        after,
      )
      expect = {
        ops: r.ops,
        inverse: r.inverse,
        focus: r.focus ?? null,
        after: { children: childrenMap(after), nodes: nodesDump(after) },
        undone: { children: childrenMap(undone), nodes: nodesDump(undone) },
      }
    }
    write(`commands/${name}.json`, { seed: c.seed, zoom, ctx, command: c.command, expect })
  }
  return Object.keys(COMMAND_CASES).length
}

// ---------------------------------------------------------------------------
// restamp/ — scenarios from the Tree.restamp tests in tree.test.ts.

function genRestamp() {
  const scenarios: Record<string, (h: OpsHelpers) => { ops: Op[]; restamps: Op[]; after: Op[] }> = {
    // The far-future set is restamped to 100, so a set at 150 now wins; at the old 200 it would have lost.
    'lowers-held-fields': ({ create, set }) => {
      const c = create({ id: 'a', title: 'x' }, 1)
      const far = set('a', 'title', 'far', 200)
      return { ops: [c, far], restamps: [{ ...far, ts: 100 }], after: [set('a', 'title', 'remote', 150)] }
    },
    // An op that holds no field any more, and an unknown node: both leave the tree alone.
    'no-op-when-lost': ({ create, set }) => {
      const lost = set('a', 'title', 'old', 0)
      return { ops: [create({ id: 'a' }, 1), lost], restamps: [{ ...lost, ts: 0 }, { ...lost, node_id: 'nope' }], after: [] }
    },
  }
  for (const [name, make] of Object.entries(scenarios)) {
    const { ops, restamps, after } = make(treeOps())
    const t = replay(ops)
    const changed = restamps.map((op) => t.restamp(op))
    for (const op of after) t.applyOp(op)
    write(`restamp/${name}.json`, { ops, restamps, after, expect: { changed, nodes: nodesDump(t) } })
  }
  return Object.keys(scenarios).length
}

// ---------------------------------------------------------------------------
// orgdate/ — every case in orgDate.test.ts (today/todayIn read the clock and are left out).

function genOrgDate() {
  const parse = [
    '2026-11-27 Thu',
    '2026-11-27 Thu 14:00 +1w',
    '2026-11-27 Thu 09:00-10:00 -2d',
    '2026-11-27 .+2d',
    'tomorrow',
    '2026-11-27 Fri 9:05',
    '<2026-11-27 Thu>',
    '[2026-11-21 Sat 14:05]',
    '<2026-11-27 Thu 14:00 +1w>',
    '2026-11-27 Fri 09:00-10:00 -2d',
  ].map((s) => ({ in: s, out: parseOrgTimestamp(s) }))
  const format = [
    { date: '2026-11-27', time: '14:00', rest: '+1w' },
    { date: '2026-11-27', time: '14:00', rest: '-15:00 +1w' },
    { date: '2026-11-27', time: '14:00', rest: '-2d' },
    // The range round-trip: parse('2026-11-27 Fri 09:00-10:00 -2d') formats back to itself.
    parseOrgTimestamp('2026-11-27 Fri 09:00-10:00 -2d')!,
  ].map((t) => ({ in: t, out: formatOrgTimestamp(t) }))
  const setDate: Array<[string | null, string | null, string | null]> = [
    ['<2026-11-27 Thu 14:00 +1w>', '2026-12-04', null],
    ['2026-11-27 Thu 14:00 +1w', '2026-12-04', null],
    [null, '2026-12-04', '09:30'],
    ['2026-11-27 Thu', null, null],
    ['2026-11-27 Fri 14:00 +1w', '2026-12-04', '14:00'],
    ['2026-11-27 Fri 14:00-15:00 +1w', '2026-12-04', '14:00'],
    ['2026-11-27 Fri 14:00-15:00 +1w', '2026-11-27', '16:00'],
    ['2026-11-27 Fri 14:00-15:00 +1w', '2026-11-27', null],
    ['2026-11-27 Fri 14:00-15:00', '2026-11-27', null],
    [null, '2026-11-30', null],
  ]
  const stamps: Array<[number, string]> = [
    // 'logStamp is an inactive stamp in local time': 2026-11-21 09:05, pinned to the zone.
    [Date.UTC(2026, 10, 21, 17, 5), 'America/Los_Angeles'],
    [Date.UTC(2026, 10, 23, 22, 2), 'America/Los_Angeles'],
    [Date.UTC(2026, 10, 23, 22, 2), 'UTC'],
  ]
  write('orgdate/cases.json', {
    parse,
    format,
    setDatePart: setDate.map(([existing, date, time]) => ({ existing, date, time, out: setDatePart(existing, date, time) })),
    addDays: [{ date: '2026-11-30', n: 1, out: addDays('2026-11-30', 1) }],
    daysBetween: [{ from: '2026-03-07', to: '2026-03-09', out: daysBetween('2026-03-07', '2026-03-09') }],
    logStamp: stamps.map(([nowMs, timeZone]) => ({ nowMs, timeZone, out: logStamp(nowMs, timeZone) })),
  })
  return 1
}

// ---------------------------------------------------------------------------
// tags/ — editor/tags.test.ts, plus a few edges.

function genTags() {
  const inputs = ['a, b  c:d a', 'c:d', ':work:', ':work:home:', '  , ', ':a:b:', 'a, b,,c', 'x x']
  write('tags/cases.json', inputs.map((s) => ({ in: s, out: parseTags(s) })))
  return 1
}

// ---------------------------------------------------------------------------
// agenda/ — one case per `it` in agenda.test.ts's agendaSections, compareItems,
// openGroups, agendaView and openView, with its tree()/create/del helpers.

const AGENDA_TODAY = '2026-11-21' // a Saturday

type AgendaNode = Partial<Node> & { id: string }

function agendaOps() {
  let seq = 0
  const opId = () => `01AG${String(++seq).padStart(6, '0')}`
  const create = (node: AgendaNode, ts = 1): Op => ({
    op_id: opId(), device_id: 'd1', node_id: node.id, kind: 'create', value: newNode(node), ts,
  })
  const del = (node_id: string, ts: number): Op => ({ op_id: opId(), device_id: 'd2', node_id, kind: 'delete', ts })
  const setTodo = (node_id: string, value: Node['todo'], ts: number): Op => ({
    op_id: opId(), device_id: 'd1', node_id, kind: 'set', field: 'todo', value, ts,
  })
  /** tree(): each node ranked by its position unless it brings a rank. */
  const tree = (...nodes: AgendaNode[]): Op[] => nodes.map((n, i) => create({ rank: String.fromCharCode(97 + i), ...n }))
  return { tree, del, setTodo }
}

type SeenDesc = {
  agenda: Array<[string, { sectionKey: string; itemNodeId: string; kind: AgendaItem['kind'] }]>
  open: Array<[string, string]>
}

type AgendaCase = {
  ops: Op[]
  /** Run both views once on the tree after `ops` and record their seen maps as seenBefore. */
  prime?: boolean
  /** A seen state given directly, for a node that changed in ways `cycle` cannot express. */
  seenBefore?: SeenDesc
  cycle?: Array<{ id: string; todo: Node['todo'] }>
  days?: number
}

/** The ops a fixture's `cycle` stands for, applied after `ops`. */
function cycleOps(cycle: Array<{ id: string; todo: Node['todo'] }>): Op[] {
  return cycle.map(({ id, todo }, i) => ({
    op_id: `cycle${String(i).padStart(4, '0')}`, device_id: 'd1', node_id: id, kind: 'set', field: 'todo', value: todo, ts: 100 + i,
  }))
}

/**
 * The seen maps a fixture's seenBefore describes, rebuilt against the tree the
 * views then run on: an agenda entry's item is its node with the date and time
 * of its `kind` field, and overdueDays counted from `today`.
 */
function rebuildSeen(t: Tree, today: string, d: SeenDesc) {
  const agenda = new Map<string, Seen<AgendaItem>>()
  for (const [k, { sectionKey, itemNodeId, kind }] of d.agenda) {
    const node = t.nodes.get(itemNodeId)
    const ts = node && parseOrgTimestamp(node[kind] ?? '')
    if (!node || !ts) continue
    const overdueDays = ts.date < today ? daysBetween(ts.date, today) : 0
    agenda.set(k, { sectionKey, item: { node, kind, date: ts.date, time: ts.time, overdueDays } })
  }
  const open = new Map<string, Seen<Node>>()
  for (const [id, sectionKey] of d.open) {
    const node = t.nodes.get(id)
    if (node) open.set(id, { sectionKey, item: node })
  }
  return { agenda, open }
}

function describeSeen(agenda: Map<string, Seen<AgendaItem>>, open: Map<string, Seen<Node>>): SeenDesc {
  return {
    agenda: [...agenda].map(([k, s]) => [k, { sectionKey: s.sectionKey, itemNodeId: s.item.node.id, kind: s.item.kind }]),
    open: [...open].map(([id, s]) => [id, s.sectionKey]),
  }
}

const sectionIds = (ss: AgendaSection[]) => ss.map((s) => ({ ...s, items: s.items.map((i) => ({ ...i, node: i.node.id })) }))
const groupIds = (gs: OpenGroup[]) => gs.map((g) => ({ head: g.head.id, items: g.items.map((n) => n.id) }))
const viewIds = (vs: ViewSection[]) =>
  vs.map((v) => ({ ...v, head: v.head?.id, rows: v.rows.map((r) => ({ ...r, node: r.node.id })) }))

const AGENDA_CASES: Record<string, (h: ReturnType<typeof agendaOps>) => AgendaCase> = {
  // agendaSections
  'agenda-sections-always-returns-all-eight-sections-in-order-with-titles-and-dates': () => ({ ops: [] }),
  'agenda-sections-a-deadline-yesterday-is-overdue-by-1-day': ({ tree }) => ({
    ops: tree({ id: 'n', todo: 'TODO', deadline: '2026-11-20 Fri' }),
  }),
  'agenda-sections-scheduled-today-is-in-today-with-overdue-days-0': ({ tree }) => ({
    ops: tree({ id: 'n', todo: 'NEXT', scheduled: '2026-11-21 Sat 14:00 +1w' }),
  }),
  'agenda-sections-a-node-with-both-dates-appears-once-per-date-each-labelled': ({ tree }) => ({
    ops: tree({ id: 'n', todo: 'TODO', scheduled: '2026-11-21 Sat', deadline: '2026-11-23 Mon' }),
  }),
  'agenda-sections-done-cancelled-and-prose-nodes-never-appear': ({ tree }) => ({
    ops: tree(
      { id: 'done', todo: 'DONE', scheduled: '2026-11-21 Sat' },
      { id: 'cancelled', todo: 'CANCELLED', deadline: '2026-11-20 Fri' },
      { id: 'prose', todo: null, scheduled: '2026-11-21 Sat' },
    ),
  }),
  'agenda-sections-nothing-beyond-the-window-7-days-out-is-absent-6-days-out-present': ({ tree }) => ({
    ops: tree({ id: 'far', todo: 'TODO', scheduled: '2026-11-28 Sat' }, { id: 'edge', todo: 'TODO', scheduled: '2026-11-27 Fri' }),
  }),
  'agenda-sections-an-unparseable-timestamp-is-ignored': ({ tree }) => ({
    ops: tree({ id: 'n', todo: 'TODO', scheduled: 'someday' }),
  }),
  'agenda-sections-a-deleted-node-is-absent': ({ tree, del }) => ({
    ops: [...tree({ id: 'n', todo: 'TODO', scheduled: '2026-11-21 Sat' }), del('n', 5)],
  }),
  'agenda-sections-a-task-in-an-archived-tree-is-absent': ({ tree }) => ({
    ops: tree(
      { id: 'p', tags: ['ARCHIVE'] },
      { id: 'c', parent_id: 'p', todo: 'TODO', deadline: '2026-11-21 Sat' },
      { id: 'q', properties: { ORGANON_ARCHIVE: 'target' } },
      { id: 'd', parent_id: 'q', todo: 'TODO', scheduled: '2026-11-21 Sat' },
      { id: 'e', todo: 'TODO', tags: ['ARCHIVE'], scheduled: '2026-11-21 Sat' },
      { id: 'f', todo: 'NEXT', scheduled: '2026-11-21 Sat' },
    ),
  }),
  'agenda-sections-a-task-whose-parent-is-deleted-subtree-delete-is-absent': ({ tree, del }) => ({
    ops: [...tree({ id: 'p' }, { id: 'c', parent_id: 'p', todo: 'TODO', deadline: '2026-11-21 Sat' }), del('p', 5), del('c', 5)],
  }),
  'agenda-sections-a-live-task-whose-stored-parent-alone-is-deleted-shows-at-root': ({ tree, del }) => ({
    ops: [...tree({ id: 'p' }, { id: 'c', parent_id: 'p', todo: 'TODO', deadline: '2026-11-21 Sat' }), del('p', 5)],
  }),
  'agenda-sections-a-node-under-a-collapsed-ancestor-is-present': ({ tree }) => ({
    ops: tree(
      { id: 'p', collapsed: true },
      { id: 'q', parent_id: 'p', collapsed: true },
      { id: 'c', parent_id: 'q', todo: 'WAITING', scheduled: '2026-11-22 Sun' },
    ),
  }),
  'agenda-sections-orders-deadlines-before-scheduled-then-priority-then-timed-then-title': ({ tree }) => ({
    ops: tree(
      { id: 's-none', todo: 'TODO', title: 'a', scheduled: '2026-11-21 Sat' },
      { id: 'd-none-notime-b', todo: 'TODO', title: 'b', deadline: '2026-11-21 Sat' },
      { id: 'd-none-notime-a', todo: 'TODO', title: 'a', deadline: '2026-11-21 Sat' },
      { id: 'd-none-14', todo: 'TODO', title: 'z', deadline: '2026-11-21 Sat 14:00' },
      { id: 'd-none-09', todo: 'TODO', title: 'z', deadline: '2026-11-21 Sat 09:00-10:00' },
      { id: 'd-A', todo: 'TODO', title: 'z', priority: 'A', deadline: '2026-11-21 Sat 23:00' },
      { id: 's-A', todo: 'TODO', title: 'a', priority: 'A', scheduled: '2026-11-21 Sat 08:00' },
    ),
  }),
  'agenda-sections-orders-priority-a-b-c-none': ({ tree }) => ({
    ops: tree(
      { id: 'none', todo: 'TODO', scheduled: '2026-11-21 Sat' },
      { id: 'C', todo: 'TODO', priority: 'C', scheduled: '2026-11-21 Sat' },
      { id: 'A', todo: 'TODO', priority: 'A', scheduled: '2026-11-21 Sat' },
      { id: 'B', todo: 'TODO', priority: 'B', scheduled: '2026-11-21 Sat' },
    ),
  }),
  'agenda-sections-orders-overdue-by-date-ascending-first-then-the-section-rule': ({ tree }) => ({
    ops: tree(
      { id: 'y-sched', todo: 'TODO', scheduled: '2026-11-20 Fri' },
      { id: 'y-dead', todo: 'TODO', deadline: '2026-11-20 Fri' },
      { id: 'old-sched', todo: 'TODO', scheduled: '2026-11-01 Sun' },
      { id: 'mid-A', todo: 'TODO', priority: 'A', scheduled: '2026-11-15 Sun' },
    ),
  }),

  // compareItems, as the Today order of nodes built to exercise each comparison in the test.
  'compare-items-implements-the-within-section-rule': ({ tree }) => ({
    ops: tree(
      { id: 'scheduled-A', todo: 'TODO', priority: 'A', scheduled: '2026-11-21 Sat' },
      { id: 'deadline', todo: 'TODO', deadline: '2026-11-21 Sat' },
      { id: 'timed-0100', todo: 'TODO', scheduled: '2026-11-21 Sat 01:00' },
      { id: 'C', todo: 'TODO', priority: 'C', scheduled: '2026-11-21 Sat' },
      { id: 'timed-1400', todo: 'TODO', scheduled: '2026-11-21 Sat 14:00' },
      { id: 'timed-0900', todo: 'TODO', scheduled: '2026-11-21 Sat 09:00' },
      { id: 'timed-2359', todo: 'TODO', scheduled: '2026-11-21 Sat 23:59' },
      { id: 'untimed', todo: 'TODO', scheduled: '2026-11-21 Sat' },
      { id: 'banana', todo: 'TODO', title: 'banana', scheduled: '2026-11-21 Sat' },
      { id: 'apple', todo: 'TODO', title: 'apple', scheduled: '2026-11-21 Sat' },
    ),
  }),
  'compare-items-breaks-a-tie-on-title-by-node-id-so-every-device-orders-the-same': ({ tree }) => ({
    ops: tree(
      { id: '01a', todo: 'TODO', title: 'same', scheduled: '2026-11-21 Sat' },
      { id: '01B', todo: 'TODO', title: 'same', scheduled: '2026-11-21 Sat' },
      { id: '01Z', todo: 'TODO', title: 'same', scheduled: '2026-11-21 Sat' },
      { id: '01A', todo: 'TODO', title: 'same', scheduled: '2026-11-21 Sat' },
    ),
  }),

  // openGroups
  'open-groups-groups-active-tasks-by-top-level-ancestor-in-outline-order-skipping-groups-with-none': ({ tree }) => ({
    ops: tree(
      { id: 'empty', title: 'Empty' },
      { id: 'proj', title: 'Project' },
      { id: 'quiet', parent_id: 'empty' },
      { id: 'sub', parent_id: 'proj', rank: 'b', collapsed: true },
      { id: 't2', parent_id: 'sub', todo: 'WAITING' },
      { id: 't1', parent_id: 'proj', rank: 'a', todo: 'TODO' },
      { id: 'later', parent_id: 'proj', rank: 'c', todo: 'NEXT' },
      { id: 'gone', parent_id: 'proj', rank: 'd', todo: 'CANCELLED' },
      { id: 'finished', parent_id: 'proj', rank: 'e', todo: 'DONE' },
    ),
  }),
  'open-groups-a-top-level-active-node-heads-its-own-group-listed-first': ({ tree }) => ({
    ops: tree(
      { id: 'top', todo: 'TODO', rank: 'b' },
      { id: 'child', parent_id: 'top', todo: 'NEXT' },
      { id: 'first', todo: 'TODO', rank: 'a' },
    ),
  }),
  'open-groups-skips-deleted-tasks': ({ tree, del }) => ({
    ops: [...tree({ id: 'p' }, { id: 'a', parent_id: 'p', todo: 'TODO' }, { id: 'b', parent_id: 'p', todo: 'TODO' }), del('a', 5)],
  }),
  'open-groups-includes-kept-ids-whatever-their-state-but-never-a-deleted-one': ({ tree, del }) => ({
    ops: [
      ...tree(
        { id: 'p' },
        { id: 'done', parent_id: 'p', rank: 'a', todo: 'DONE' },
        { id: 'prose', parent_id: 'p', rank: 'b' },
        { id: 'open', parent_id: 'p', rank: 'c', todo: 'TODO' },
        { id: 'gone', parent_id: 'p', rank: 'd', todo: 'DONE' },
      ),
      del('gone', 5),
    ],
    seenBefore: { agenda: [], open: [['done', 'p'], ['prose', 'p'], ['gone', 'p']] },
  }),
  'open-groups-days-limits-the-sections-after-today': () => ({ ops: [], days: 3 }),

  // agendaView
  'agenda-view-drops-empty-sections-except-today-which-stays-with-no-rows': () => ({ ops: [] }),
  'agenda-view-a-row-cycled-out-of-active-stays-in-its-section-until-seen-is-cleared-1': ({ tree }) => ({
    ops: tree({ id: 'a', todo: 'TODO', title: 'A' }, { id: 'b', todo: 'TODO', title: 'B', scheduled: '2026-11-21 Sat' }),
    prime: true,
    cycle: [{ id: 'b', todo: 'DONE' }],
  }),
  'agenda-view-a-row-cycled-out-of-active-stays-in-its-section-until-seen-is-cleared-2': ({ tree }) => ({
    ops: tree({ id: 'a', todo: 'TODO', title: 'A' }, { id: 'b', todo: 'TODO', title: 'B', scheduled: '2026-11-21 Sat' }),
    cycle: [{ id: 'b', todo: 'DONE' }],
  }),
  'agenda-view-a-sticky-row-goes-when-its-node-is-deleted': ({ tree, setTodo, del }) => ({
    ops: [...tree({ id: 'b', todo: 'TODO', scheduled: '2026-11-21 Sat' }), setTodo('b', 'DONE', 5), del('b', 6)],
    seenBefore: { agenda: [['b:scheduled', { sectionKey: 'today', itemNodeId: 'b', kind: 'scheduled' }]], open: [['b', 'b']] },
  }),
  'agenda-view-notes-deadline-scheduled-time-deadline-overdue': ({ tree }) => ({
    ops: tree(
      { id: 'd', todo: 'TODO', deadline: '2026-11-21 Sat' },
      { id: 's', todo: 'TODO', scheduled: '2026-11-21 Sat 14:00' },
      { id: 'o', todo: 'TODO', deadline: '2026-11-18 Wed' },
    ),
  }),
  'agenda-view-crumb-is-every-ancestor-joined-and-untitled-for-empty-titles': ({ tree }) => ({
    ops: tree(
      { id: 'p', title: 'Proj' },
      { id: 'q', parent_id: 'p', title: '' },
      { id: 'c', parent_id: 'q', todo: 'TODO', title: 'C', scheduled: '2026-11-21 Sat' },
    ),
  }),

  // openView
  'open-view-a-top-level-task-is-the-head-not-a-row-nested-rows-indent-by-ancestors-1': ({ tree }) => ({
    ops: tree(
      { id: 'p', todo: 'TODO', title: 'P' },
      { id: 'c', parent_id: 'p', todo: 'TODO', title: 'C' },
      { id: 'g', parent_id: 'c', todo: 'TODO', title: 'G' },
    ),
  }),
  'open-view-crumb-is-blank-when-the-parent-is-a-row-above-else-ancestors-without-the-head': ({ tree }) => ({
    ops: tree(
      { id: 'p', title: 'Proj' },
      { id: 'q', parent_id: 'p', title: 'Mid' },
      { id: 'c', parent_id: 'q', todo: 'TODO', title: 'C' },
      { id: 'g', parent_id: 'c', todo: 'TODO', title: 'G' },
    ),
  }),
  'open-view-a-row-cycled-out-of-active-stays-in-its-group': ({ tree }) => ({
    ops: tree({ id: 'p', title: 'Proj' }, { id: 'c', parent_id: 'p', todo: 'TODO', title: 'C' }),
    prime: true,
    cycle: [{ id: 'c', todo: 'DONE' }],
  }),
}

function genAgenda() {
  for (const [name, make] of Object.entries(AGENDA_CASES)) {
    const c = make(agendaOps())
    const today = AGENDA_TODAY
    const t = replay(c.ops)
    let seenBefore = c.seenBefore
    // The maps the views really leave behind, to check the rebuilt ones against.
    let primed: { agenda: Map<string, Seen<AgendaItem>>; open: Map<string, Seen<Node>> } | undefined
    if (c.prime) {
      primed = { agenda: new Map(), open: new Map() }
      agendaView(t, today, primed.agenda)
      openView(t, primed.open)
      seenBefore = describeSeen(primed.agenda, primed.open)
    }
    for (const op of cycleOps(c.cycle ?? [])) t.applyOp(op)
    const seen = rebuildSeen(t, today, seenBefore ?? { agenda: [], open: [] })
    const views = { agendaView: agendaView(t, today, seen.agenda), openView: openView(t, seen.open) }
    if (primed) {
      const real = { agendaView: agendaView(t, today, primed.agenda), openView: openView(t, primed.open) }
      if (JSON.stringify(canonical(real)) !== JSON.stringify(canonical(views))) {
        throw new Error(`agenda/${name}: the rebuilt seen maps disagree with the primed ones`)
      }
    }
    const keep = new Set((seenBefore?.open ?? []).map(([id]) => id))
    write(`agenda/${name}.json`, {
      ops: c.ops,
      today,
      days: c.days,
      seenBefore,
      cycle: c.cycle,
      expect: {
        sections: sectionIds(agendaSections(t, today, c.days)),
        openGroups: groupIds(openGroups(t, keep)),
        agendaView: viewIds(views.agendaView),
        openView: viewIds(views.openView),
      },
    })
  }
  return Object.keys(AGENDA_CASES).length
}

// ---------------------------------------------------------------------------
// pickers/ — the focused pickers' logic (issue #72): readDate and fastKeys, every case in readDate.test.ts and pickers.test.ts.

function genPickers() {
  const today = '2026-12-03'
  const phrases = [
    'today', 'tod', '.', '+0', 'tom', 'Tomorrow', 'yesterday', '+3d', '+3', '+2w', '-1d', '+1m', '+1y',
    'fri', 'thu', 'Monday', '+1thu', '+2tue', '-wed', '-1thu', '15', '3', '2', '12-15', '1-5', '12/15', '2/5',
    '2026-12-15', '2025-01-01', '2026-12-15 Tue', 'dec 15', '15 Dec', 'jan 5', 'september 15 2028', 'dec 3',
    'fri 2pm', 'tom 9:30', '2026-12-15 14:00', '14:00', '12pm', '12am', '9 am', '3:15pm',
    '', '   ', 'someday', '2026-13-40', '2/30', '25:00', '13pm', 'fri mon', '+3x',
  ]
  const cases = [
    ...phrases.map((p) => ({ in: p, today })),
    { in: '+1m', today: '2027-01-31' },
    { in: '31', today: '2027-02-05' },
  ]
  const states = [
    ['TODO', 'NEXT', 'WAITING', 'DONE', 'CANCELLED'],
    ['TODO', 'TEST', 'DONE'],
    ['TODO', 'TOO', 'OT'],
    ['NEXT-1', 'NEXT_2'],
    ['A', 'A1', 'B'],
  ]
  write('pickers/cases.json', {
    readDate: cases.map((c) => ({ ...c, out: readDate(c.in, c.today) })),
    fastKeys: states.map((s) => ({ states: s, out: fastKeys(s) })),
  })
  return cases.length + states.length
}

// ---------------------------------------------------------------------------

const GENERATORS: Record<string, () => number> = {
  rank: genRank,
  ops: genOps,
  restamp: genRestamp,
  commands: genCommands,
  orgdate: genOrgDate,
  tags: genTags,
  agenda: genAgenda,
  pickers: genPickers,
}
// `npm run fixtures -- pickers orgdate` rewrites only those directories; no names, all of them.
const named = process.argv.slice(2)
const DIRS = named.length > 0 ? named : Object.keys(GENERATORS)
for (const dir of DIRS) if (!GENERATORS[dir]) throw new Error(`no fixtures named ${dir}`)
for (const dir of DIRS) fs.rmSync(path.join(OUT, dir), { recursive: true, force: true })
const counts = Object.fromEntries(DIRS.map((dir) => [dir, GENERATORS[dir]()]))
console.log(`fixtures written to ${OUT}:`, counts)
