import { describe, expect, it } from 'vitest'
import type { StoredLogEntry } from './log'
import { logDays } from './logView'
import { Tree } from './tree'
import { newNode, type Node, type Op } from './types'

let seq = 0
function opId(): string {
  seq++
  return `01LV${String(seq).padStart(6, '0')}`
}

function entry(id: string, at: string, text: string, deleted = false): StoredLogEntry {
  return { id, at, text, deleted, ts: 1, op_id: 'op0' }
}

function create(node: Partial<Node> & { id: string }): Op {
  return { op_id: opId(), device_id: 'd1', node_id: node.id, kind: 'create', value: newNode(node), ts: 1 }
}

function del(node_id: string, ts = 2): Op {
  return { op_id: opId(), device_id: 'd2', node_id, kind: 'delete', ts }
}

function tree(...nodes: Array<Partial<Node> & { id: string }>): Tree {
  const t = new Tree()
  nodes.forEach((n, i) => t.applyOp(create({ rank: String.fromCharCode(97 + i), ...n })))
  return t
}

const flat = (t: Tree) => logDays(t).flatMap((d) => d.items.map((i) => i.entry.id))

describe('logDays', () => {
  it('groups entries by day, newest day first and newest first within a day', () => {
    const t = tree(
      { id: 'A', title: 'Admin Work' },
      {
        id: 'P',
        parent_id: 'A',
        title: 'Renew the parking permit',
        log: [entry('e1', '[2026-11-21 Sat 09:10]', 'Called'), entry('e3', '[2026-11-23 Mon 14:02]', 'Form')],
      },
      { id: 'W', title: 'Write up', log: [entry('e2', '[2026-11-23 Mon 09:30]', 'Draft')] },
    )
    const days = logDays(t)
    expect(days.map((d) => d.date)).toEqual(['2026-11-23', '2026-11-21'])
    expect(days[0].items.map((i) => [i.entry.id, i.node.id, i.time])).toEqual([
      ['e3', 'P', '14:02'],
      ['e2', 'W', '09:30'],
    ])
    expect(days[1].items.map((i) => [i.entry.id, i.time])).toEqual([['e1', '09:10']])
  })

  it('breaks an equal stamp by entry id, descending', () => {
    const at = '[2026-11-23 Mon 14:02]'
    const t = tree({ id: 'X', log: [entry('e1', at, 'a'), entry('e2', at, 'b')] }, { id: 'Y', log: [entry('e3', at, 'c')] })
    expect(flat(t)).toEqual(['e3', 'e2', 'e1'])
  })

  it('leaves out tombstones', () => {
    const t = tree({
      id: 'X',
      log: [entry('e1', '[2026-11-23 Mon 14:02]', 'kept'), entry('e2', '[2026-11-23 Mon 15:00]', 'gone', true)],
    })
    expect(flat(t)).toEqual(['e1'])
  })

  it('leaves out a note on a node under a deleted ancestor (Review Focus 5)', () => {
    const t = tree(
      { id: 'A', title: 'Gone' },
      { id: 'P', parent_id: 'A', title: 'Child', log: [entry('e1', '[2026-11-23 Mon 14:02]', 'under')] },
      { id: 'Q', parent_id: 'P', title: 'Grandchild', log: [entry('e2', '[2026-11-23 Mon 15:02]', 'deeper')] },
      { id: 'K', title: 'Kept', log: [entry('e3', '[2026-11-23 Mon 16:02]', 'kept')] },
    )
    expect(flat(t)).toEqual(['e3', 'e2', 'e1'])
    // A subtree delete writes a delete for every node in it.
    for (const id of ['A', 'P', 'Q']) t.applyOp(del(id))
    expect(flat(t)).toEqual(['e3'])
  })

  it('leaves out a deleted node under a live parent', () => {
    const t = tree(
      { id: 'A', title: 'Head' },
      { id: 'P', parent_id: 'A', log: [entry('e1', '[2026-11-23 Mon 14:02]', 'x')] },
    )
    t.applyOp(del('P'))
    expect(logDays(t)).toEqual([])
  })

  it('gives the top-level ancestor as head, null for a top-level node', () => {
    const t = tree(
      { id: 'A', title: 'Admin Work' },
      { id: 'P', parent_id: 'A', title: 'Permit' },
      { id: 'Q', parent_id: 'P', title: 'Form', log: [entry('e1', '[2026-11-23 Mon 14:02]', 'deep')] },
      { id: 'T', title: 'Top', log: [entry('e2', '[2026-11-23 Mon 15:02]', 'top')] },
    )
    const items = logDays(t)[0].items
    expect(items.map((i) => [i.entry.id, i.head?.id ?? null])).toEqual([
      ['e2', null],
      ['e1', 'A'],
    ])
  })

  it('takes a stamp without a time, with a null time, after the timed ones of its day', () => {
    const t = tree({ id: 'X', log: [entry('e1', '[2026-11-23 Mon]', 'no time'), entry('e2', '[2026-11-23 Mon 08:00]', 'timed')] })
    expect(logDays(t)[0].items.map((i) => [i.entry.id, i.time])).toEqual([
      ['e2', '08:00'],
      ['e1', null],
    ])
  })
})
