import { describe, expect, it } from 'vitest'
import { treeOf } from '@/test/orgFixtures'
import { runCommand } from './commands'
import type { StoredLogEntry } from './log'
import { orgExport } from './orgExport'
import { importSummary, PREAMBLE_TITLE } from './orgImport'
import type { Tree } from './tree'
import { newNode, type Node, type Op } from './types'

// Kept out of commands.test.ts: gen-fixtures turns those cases into
// fixtures/commands, which the Go runner replays, and Go has no importOrg.

const TS = 5000

function ctx() {
  let n = 0
  return { deviceId: 'dev', zoomId: null, now: () => TS, newId: () => `new${String(++n).padStart(4, '0')}` }
}

const note = (id: string, at: string, text: string): StoredLogEntry => ({ id, at, text, deleted: false, ts: 1, op_id: 'o' })

/** a (task, notes) with children a1, a2; b at root; c deleted. */
function sample(): Tree {
  return treeOf([
    newNode({
      id: 'a', rank: 'a', title: 'Alpha', todo: 'TODO', priority: 'A', tags: ['x', 'y'], deadline: '2026-11-27 Thu +1w',
      properties: { k: 'v' }, body: 'Body of a.\n* bullet\n', log: [note('L1', '[2026-11-21 Sat 09:10]', 'first'), note('L2', '[2026-11-23 Mon 14:02]', 'two\nlines')],
    }),
    newNode({ id: 'a1', parent_id: 'a', rank: 'a', title: 'One', closed: '2026-11-20 Fri 10:00', todo: 'DONE' }),
    newNode({ id: 'a2', parent_id: 'a', rank: 'b', title: 'Two' }),
    newNode({ id: 'b', rank: 'b', title: 'Bravo' }),
    newNode({ id: 'c', rank: 'c', title: 'Gone', deleted_at: 2 }),
  ])
}

function run(tree: Tree, text: string) {
  return runCommand(tree, { type: 'importOrg', text }, ctx())
}

function apply(tree: Tree, ops: Op[]): Tree {
  const t = tree.clone()
  for (const op of ops) t.applyOp(op)
  return t
}

const strip = (t: Tree): Record<string, Node> =>
  Object.fromEntries(t.export().map(({ _ts, ...n }) => [n.id, { ...n, log: n.log.map(({ ts: _t, op_id: _o, ...e }) => e) as never }]))

const shape = (ops: Op[]) => ops.map((o) => (o.kind === 'set' ? [o.node_id, o.field, o.value] : [o.node_id, o.kind]))

describe('importOrg', () => {
  it('writes nothing for its own export', () => {
    const tree = sample()
    expect(run(tree, orgExport(tree))).toBeNull()
  })

  it('writes nothing for an empty file', () => {
    expect(run(sample(), '')).toBeNull()
    expect(run(sample(), '\n\n')).toBeNull()
  })

  it('creates a headline without an :ID: with every parsed field, placed by the file', () => {
    const tree = sample()
    // Bravo is the last section, so this lands under it.
    const text = orgExport(tree) + '** NEXT [#B] Fresh :t:\nSCHEDULED: <2026-11-28 Sat>\nfresh body\n'
    const result = run(tree, text)!
    expect(result.ops).toHaveLength(1)
    const op = result.ops[0]
    expect(op.kind).toBe('create')
    expect(op.node_id).toBe('new0001')
    expect(op.value).toMatchObject({
      parent_id: 'b', title: 'Fresh', todo: 'NEXT', priority: 'B', tags: ['t'], scheduled: '2026-11-28 Sat', body: 'fresh body',
    })
    expect(apply(tree, result.ops).children('b').map((n) => n.id)).toEqual(['new0001'])
  })

  it('writes only the fields that changed', () => {
    const tree = sample()
    const text = orgExport(tree).replace('* TODO [#A] Alpha :x:y:', '* TODO [#A] Alpha renamed :x:y:z:')
    expect(shape(run(tree, text)!.ops)).toEqual([
      ['a', 'title', 'Alpha renamed'],
      ['a', 'tags', ['x', 'y', 'z']],
    ])
  })

  it('creates a node with an Emacs :ID: it does not know', () => {
    const result = run(sample(), '* From Emacs\n:PROPERTIES:\n:ID: 7f3c-emacs\n:END:\n')!
    expect(result.ops[0]).toMatchObject({ kind: 'create', node_id: '7f3c-emacs' })
  })

  it('moves a node to its file parent; siblings not in the file stay', () => {
    const tree = sample()
    const text = '* Bravo\n:PROPERTIES:\n:ID: b\n:END:\n** Two\n:PROPERTIES:\n:ID: a2\n:END:\n'
    const after = apply(tree, run(tree, text)!.ops)
    expect(after.children('b').map((n) => n.id)).toEqual(['a2'])
    expect(after.children('a').map((n) => n.id)).toEqual(['a1'])
    expect(after.children(null).map((n) => n.id)).toEqual(['a', 'b'])
  })

  it('keeps ranks of nodes already in file order and puts a new one between them', () => {
    const tree = sample()
    const text = orgExport(tree).replace('** Two', '** Between\n** Two')
    const ops = run(tree, text)!.ops
    expect(ops.filter((o) => o.field === 'rank')).toEqual([])
    expect(apply(tree, ops).children('a').map((n) => n.title)).toEqual(['One', 'Between', 'Two'])
  })

  it('re-ranks a group the file reorders, after the children not in the file', () => {
    const tree = sample()
    // Only a2 and a1 under a, swapped; plus a child of a that the file does not list.
    const seeded = apply(tree, [{ op_id: 's', device_id: 's', node_id: 'a3', kind: 'create', ts: 2, value: newNode({ id: 'a3', parent_id: 'a', rank: 'c', title: 'Three' }) }])
    const text = '* Alpha\n:PROPERTIES:\n:ID: a\n:END:\n** Two\n:PROPERTIES:\n:ID: a2\n:END:\n** One\n:PROPERTIES:\n:ID: a1\n:END:\n'
    const after = apply(seeded, run(seeded, text)!.ops)
    expect(after.children('a').map((n) => n.id)).toEqual(['a3', 'a2', 'a1'])
  })

  it('adds only new notes and keeps notes absent from the file', () => {
    const tree = sample()
    const text = orgExport(tree)
      .replace('- Note taken on [2026-11-21 Sat 09:10] \\\\\n  first\n', '')
      .replace(':LOGBOOK:\n', ':LOGBOOK:\n- Note taken on [2026-11-25 Wed 08:00] \\\\\n  newest\n')
    const ops = run(tree, text)!.ops
    expect(shape(ops)).toEqual([['a', 'log', [{ id: 'new0001', at: '[2026-11-25 Wed 08:00]', text: 'newest', deleted: false }]]])
    expect(apply(tree, ops).nodes.get('a')!.log.map((e) => e.text)).toEqual(['first', 'two\nlines', 'newest'])
  })

  it('gives a second use of an :ID: in one file a fresh id', () => {
    const text = '* B\n:PROPERTIES:\n:ID: b\n:END:\n* Again\n:PROPERTIES:\n:ID: b\n:END:\n'
    const ops = run(sample(), text)!.ops
    expect(shape(ops)).toEqual([['b', 'title', 'B'], ['new0001', 'create']])
  })

  it('undeletes a node the file names', () => {
    const ops = run(sample(), '* Gone\n:PROPERTIES:\n:ID: c\n:END:\n')!.ops
    expect(shape(ops)[0]).toEqual(['c', 'undelete'])
  })

  it('keeps a preamble as one node, once', () => {
    const tree = sample()
    const ops = run(tree, '#+TITLE: Mine\n')!.ops
    expect(ops).toHaveLength(1)
    expect(ops[0].value).toMatchObject({ title: PREAMBLE_TITLE, body: '#+TITLE: Mine', parent_id: null })
    const after = apply(tree, ops)
    expect(after.children(null).at(-1)!.title).toBe(PREAMBLE_TITLE)
    expect(run(after, '#+TITLE: Mine\n')).toBeNull()
  })

  it('round-trips body escapes and trailing newlines without writing', () => {
    const tree = sample()
    expect(orgExport(tree)).toContain(',* bullet')
    expect(run(tree, orgExport(tree))).toBeNull()
  })

  it('is undone by its inverse', () => {
    const tree = sample()
    const text = orgExport(tree).replace('* Bravo', '* Bravo renamed') + '** Child\n* Gone\n:PROPERTIES:\n:ID: c\n:END:\n'
    const result = run(tree, text)!
    const undone = apply(apply(tree, result.ops), result.inverse.map((op, i) => ({ ...op, op_id: `undo${i}`, ts: TS + 1 })))
    const live = (t: Tree) => Object.fromEntries(Object.entries(strip(t)).filter(([, n]) => n.deleted_at === null))
    expect(live(undone)).toEqual(live(tree))
  })

  it('counts created and changed nodes', () => {
    const tree = sample()
    const text = orgExport(tree).replace('* Bravo', '* Bravo renamed') + '** Child\n'
    expect(importSummary(run(tree, text)!.ops)).toEqual({ created: 1, changed: 1 })
  })
})

describe('re-importing an export writes nothing (review cases)', () => {
  const cases: Array<[string, Partial<Node>]> = [
    ['a note ending in a newline', { log: [note('N', '[2026-11-21 Sat 09:10]', 'foo\n')] }],
    ['a note with a whitespace-only line', { log: [note('N', '[2026-11-21 Sat 09:10]', 'a\n   \nb')] }],
    ['a note with an :END: line', { log: [note('N', '[2026-11-21 Sat 09:10]', 'a\n:END:\nb')], body: 'B' }],
    ['a title starting with a state word', { title: 'TODO list for trip' }],
    ['a title with spaces around it', { title: ' foo ' }],
    ['a title ending like tags', { title: 'foo :bar:' }],
    ['a title starting like a priority', { title: '[#B] thing' }],
    ['a tag with a space', { tags: ['a b'] }],
    ['padded property values', { properties: { k: 'v ', j: ' w' } }],
    ['a property named id', { properties: { id: 'other' } }],
    ['a body ending in a whitespace-only line', { body: 'foo\n   ' }],
    ['a whitespace-only body', { body: '  ' }],
    ['a body with CR', { body: 'a\r\nb' }],
  ]
  for (const [name, fields] of cases) {
    it(name, () => {
      const tree = treeOf([newNode({ id: 'n', rank: 'a', title: 'T', ...fields })])
      expect(run(tree, orgExport(tree))).toBeNull()
      // And still nothing on the next round.
      expect(run(tree, orgExport(tree))).toBeNull()
    })
  }

  it('a node under a deleted parent', () => {
    const tree = treeOf([
      newNode({ id: 'p', rank: 'a', title: 'P', deleted_at: 2 }),
      newNode({ id: 'c', parent_id: 'p', rank: 'a', title: 'C' }),
    ])
    expect(run(tree, orgExport(tree))).toBeNull()
  })

  it('siblings tied on rank', () => {
    const tree = treeOf([newNode({ id: 'x1', rank: 'a', title: 'X1' }), newNode({ id: 'x2', rank: 'a', title: 'X2' })])
    expect(run(tree, orgExport(tree))).toBeNull()
  })
})
