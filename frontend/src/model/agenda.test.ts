import { describe, expect, it } from 'vitest'
import {
  agendaSections, agendaView, compareItems, crumbOf, isLive, itemKey, noteFor, openGroups, openView,
  type AgendaItem, type Seen,
} from './agenda'
import { Tree } from './tree'
import { newNode, type Node, type Op } from './types'
import { shortDate } from './orgDate'

const TODAY = '2026-11-21' // a Saturday

let seq = 0
function opId(): string {
  seq++
  return `01AG${String(seq).padStart(6, '0')}`
}

function create(node: Partial<Node> & { id: string }, ts = 1): Op {
  return { op_id: opId(), device_id: 'd1', node_id: node.id, kind: 'create', value: newNode(node), ts }
}

function del(node_id: string, ts: number): Op {
  return { op_id: opId(), device_id: 'd2', node_id, kind: 'delete', ts }
}

function tree(...nodes: Array<Partial<Node> & { id: string }>): Tree {
  const t = new Tree()
  nodes.forEach((n, i) => t.applyOp(create({ rank: String.fromCharCode(97 + i), ...n })))
  return t
}

const section = (t: Tree, key: string) => agendaSections(t, TODAY).find((s) => s.key === key)!
const ids = (items: AgendaItem[]) => items.map((i) => i.node.id)
const allIds = (t: Tree) => agendaSections(t, TODAY).flatMap((s) => ids(s.items))

describe('agendaSections', () => {
  it('always returns all eight sections in order, with titles and dates', () => {
    const s = agendaSections(new Tree(), TODAY)
    expect(s.map((x) => x.key)).toEqual([
      'overdue', 'today', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27',
    ])
    expect(s.map((x) => x.title)).toEqual([
      'Overdue', 'Today', 'Tomorrow', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday',
    ])
    expect(s.map((x) => x.date)).toEqual([
      null, '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27',
    ])
    expect(s.every((x) => x.items.length === 0)).toBe(true)
  })

  it('a deadline yesterday is Overdue by 1 day', () => {
    const t = tree({ id: 'n', todo: 'TODO', deadline: '2026-11-20 Fri' })
    const items = section(t, 'overdue').items
    expect(ids(items)).toEqual(['n'])
    expect(items[0]).toMatchObject({ kind: 'deadline', date: '2026-11-20', time: null, overdueDays: 1 })
  })

  it('scheduled today is in Today with overdueDays 0', () => {
    const t = tree({ id: 'n', todo: 'NEXT', scheduled: '2026-11-21 Sat 14:00 +1w' })
    const items = section(t, 'today').items
    expect(ids(items)).toEqual(['n'])
    expect(items[0]).toMatchObject({ kind: 'scheduled', date: '2026-11-21', time: '14:00', overdueDays: 0 })
  })

  it('a node with both dates appears once per date, each labelled', () => {
    const t = tree({ id: 'n', todo: 'TODO', scheduled: '2026-11-21 Sat', deadline: '2026-11-23 Mon' })
    expect(section(t, 'today').items.map((i) => [i.node.id, i.kind])).toEqual([['n', 'scheduled']])
    expect(section(t, '2026-11-23').items.map((i) => [i.node.id, i.kind])).toEqual([['n', 'deadline']])
    expect(allIds(t)).toEqual(['n', 'n'])
  })

  it('done, cancelled and prose nodes never appear', () => {
    const t = tree(
      { id: 'done', todo: 'DONE', scheduled: '2026-11-21 Sat' },
      { id: 'cancelled', todo: 'CANCELLED', deadline: '2026-11-20 Fri' },
      { id: 'prose', todo: null, scheduled: '2026-11-21 Sat' },
    )
    expect(allIds(t)).toEqual([])
  })

  it('nothing beyond the window: 7 days out is absent, 6 days out present', () => {
    const t = tree(
      { id: 'far', todo: 'TODO', scheduled: '2026-11-28 Sat' },
      { id: 'edge', todo: 'TODO', scheduled: '2026-11-27 Fri' },
    )
    expect(allIds(t)).toEqual(['edge'])
    expect(ids(section(t, '2026-11-27').items)).toEqual(['edge'])
  })

  it('an unparseable timestamp is ignored', () => {
    const t = tree({ id: 'n', todo: 'TODO', scheduled: 'someday' })
    expect(allIds(t)).toEqual([])
  })

  it('a deleted node is absent', () => {
    const t = tree({ id: 'n', todo: 'TODO', scheduled: '2026-11-21 Sat' })
    t.applyOp(del('n', 5))
    expect(allIds(t)).toEqual([])
  })

  it('a task in an archived tree (under an ARCHIVE tag or the archive target) is absent', () => {
    const t = tree(
      { id: 'p', tags: ['ARCHIVE'] },
      { id: 'c', parent_id: 'p', todo: 'TODO', deadline: '2026-11-21 Sat' },
      { id: 'q', properties: { ORGANON_ARCHIVE: 'target' } },
      { id: 'd', parent_id: 'q', todo: 'TODO', scheduled: '2026-11-21 Sat' },
      { id: 'e', todo: 'TODO', tags: ['ARCHIVE'], scheduled: '2026-11-21 Sat' },
      { id: 'f', todo: 'NEXT', scheduled: '2026-11-21 Sat' },
    )
    expect(allIds(t)).toEqual(['f'])
    expect(openGroups(t).map((g) => g.head.id)).toEqual(['f'])
  })

  it('Review Focus 5: a task whose parent is deleted (subtree delete, e.g. from another device) is absent', () => {
    const t = tree({ id: 'p' }, { id: 'c', parent_id: 'p', todo: 'TODO', deadline: '2026-11-21 Sat' })
    expect(allIds(t)).toEqual(['c'])
    // A delete removes the node and its subtree: one delete op per node.
    t.applyOp(del('p', 5))
    t.applyOp(del('c', 5))
    expect(allIds(t)).toEqual([])
    expect(openGroups(t)).toEqual([])
  })

  it('a live task whose stored parent alone is deleted shows at root, as in the outline', () => {
    const t = tree({ id: 'p' }, { id: 'c', parent_id: 'p', todo: 'TODO', deadline: '2026-11-21 Sat' })
    t.applyOp(del('p', 5))
    expect(t.effectiveParent('c')).toBeNull()
    expect(allIds(t)).toEqual(['c'])
  })

  it('a node under a collapsed ancestor is present', () => {
    const t = tree(
      { id: 'p', collapsed: true },
      { id: 'q', parent_id: 'p', collapsed: true },
      { id: 'c', parent_id: 'q', todo: 'WAITING', scheduled: '2026-11-22 Sun' },
    )
    expect(ids(section(t, '2026-11-22').items)).toEqual(['c'])
  })

  it('orders deadlines before scheduled, then priority, then timed before untimed, then title', () => {
    const t = tree(
      { id: 's-none', todo: 'TODO', title: 'a', scheduled: '2026-11-21 Sat' },
      { id: 'd-none-notime-b', todo: 'TODO', title: 'b', deadline: '2026-11-21 Sat' },
      { id: 'd-none-notime-a', todo: 'TODO', title: 'a', deadline: '2026-11-21 Sat' },
      { id: 'd-none-14', todo: 'TODO', title: 'z', deadline: '2026-11-21 Sat 14:00' },
      { id: 'd-none-09', todo: 'TODO', title: 'z', deadline: '2026-11-21 Sat 09:00-10:00' },
      { id: 'd-A', todo: 'TODO', title: 'z', priority: 'A', deadline: '2026-11-21 Sat 23:00' },
      { id: 's-A', todo: 'TODO', title: 'a', priority: 'A', scheduled: '2026-11-21 Sat 08:00' },
    )
    expect(ids(section(t, 'today').items)).toEqual([
      'd-A', 'd-none-09', 'd-none-14', 'd-none-notime-a', 'd-none-notime-b', 's-A', 's-none',
    ])
  })

  it('orders priority A, B, C, none', () => {
    const t = tree(
      { id: 'none', todo: 'TODO', scheduled: '2026-11-21 Sat' },
      { id: 'C', todo: 'TODO', priority: 'C', scheduled: '2026-11-21 Sat' },
      { id: 'A', todo: 'TODO', priority: 'A', scheduled: '2026-11-21 Sat' },
      { id: 'B', todo: 'TODO', priority: 'B', scheduled: '2026-11-21 Sat' },
    )
    expect(ids(section(t, 'today').items)).toEqual(['A', 'B', 'C', 'none'])
  })

  it('orders Overdue by date ascending first, then the section rule', () => {
    const t = tree(
      { id: 'y-sched', todo: 'TODO', scheduled: '2026-11-20 Fri' },
      { id: 'y-dead', todo: 'TODO', deadline: '2026-11-20 Fri' },
      { id: 'old-sched', todo: 'TODO', scheduled: '2026-11-01 Sun' },
      { id: 'mid-A', todo: 'TODO', priority: 'A', scheduled: '2026-11-15 Sun' },
    )
    const items = section(t, 'overdue').items
    expect(ids(items)).toEqual(['old-sched', 'mid-A', 'y-dead', 'y-sched'])
    expect(items.map((i) => i.overdueDays)).toEqual([20, 6, 1, 1])
  })
})

describe('compareItems', () => {
  const item = (p: Partial<AgendaItem> & { id?: string; title?: string; priority?: Node['priority'] }): AgendaItem => ({
    node: newNode({ id: p.id ?? 'x', title: p.title ?? '', priority: p.priority ?? null }),
    kind: p.kind ?? 'scheduled',
    date: '2026-11-21',
    time: p.time ?? null,
    overdueDays: 0,
  })

  it('implements the within-section rule', () => {
    expect(compareItems(item({ kind: 'deadline' }), item({ kind: 'scheduled', priority: 'A' }))).toBeLessThan(0)
    expect(compareItems(item({ priority: 'C' }), item({ time: '01:00' }))).toBeLessThan(0)
    expect(compareItems(item({ time: '14:00' }), item({ time: '09:00' }))).toBeGreaterThan(0)
    expect(compareItems(item({ time: '23:59' }), item({}))).toBeLessThan(0)
    expect(compareItems(item({ title: 'apple' }), item({ title: 'banana' }))).toBeLessThan(0)
    expect(compareItems(item({ title: 'same' }), item({ title: 'same' }))).toBe(0)
  })

  it('breaks a tie on title by node id, so every device orders the same', () => {
    expect(compareItems(item({ id: '01A', title: 'same' }), item({ id: '01B', title: 'same' }))).toBeLessThan(0)
    expect(compareItems(item({ id: '01B', title: 'same' }), item({ id: '01A', title: 'same' }))).toBeGreaterThan(0)
    // Code-unit order, not the locale's: 'Z' (0x5A) sorts before 'a' (0x61).
    expect(compareItems(item({ id: '01Z', title: 'same' }), item({ id: '01a', title: 'same' }))).toBeLessThan(0)
  })
})

describe('isLive', () => {
  it('is the node’s own deleted flag; unknown ids are not live', () => {
    const t = tree({ id: 'a' }, { id: 'b' })
    t.applyOp(del('b', 5))
    expect(isLive(t, 'a')).toBe(true)
    expect(isLive(t, 'b')).toBe(false)
    expect(isLive(t, 'missing')).toBe(false)
  })
})

describe('openGroups', () => {
  it('groups active tasks by top-level ancestor in outline order, skipping groups with none', () => {
    const t = tree(
      { id: 'empty', title: 'Empty' },
      { id: 'proj', title: 'Project' },
      { id: 'quiet', parent_id: 'empty' },
      { id: 'sub', parent_id: 'proj', rank: 'b', collapsed: true },
      { id: 't2', parent_id: 'sub', todo: 'WAITING' },
      { id: 't1', parent_id: 'proj', rank: 'a', todo: 'TODO' },
      { id: 'later', parent_id: 'proj', rank: 'c', todo: 'NEXT' },
      { id: 'gone', parent_id: 'proj', rank: 'd', todo: 'CANCELLED' },
      { id: 'finished', parent_id: 'proj', rank: 'e', todo: 'DONE' },
    )
    const groups = openGroups(t)
    expect(groups.map((g) => g.head.id)).toEqual(['proj'])
    expect(groups[0].items.map((n) => n.id)).toEqual(['t1', 't2', 'later'])
  })

  it('a top-level active node heads its own group, listed first', () => {
    const t = tree(
      { id: 'top', todo: 'TODO', rank: 'b' },
      { id: 'child', parent_id: 'top', todo: 'NEXT' },
      { id: 'first', todo: 'TODO', rank: 'a' },
    )
    const groups = openGroups(t)
    expect(groups.map((g) => g.head.id)).toEqual(['first', 'top'])
    expect(groups[1].items.map((n) => n.id)).toEqual(['top', 'child'])
    expect(groups[0].items.map((n) => n.id)).toEqual(['first'])
  })

  it('skips deleted tasks', () => {
    const t = tree({ id: 'p' }, { id: 'a', parent_id: 'p', todo: 'TODO' }, { id: 'b', parent_id: 'p', todo: 'TODO' })
    t.applyOp(del('a', 5))
    expect(openGroups(t).map((g) => [g.head.id, g.items.map((n) => n.id)])).toEqual([['p', ['b']]])
  })

  it('includes kept ids whatever their state, but never a deleted one', () => {
    const t = tree(
      { id: 'p' },
      { id: 'done', parent_id: 'p', rank: 'a', todo: 'DONE' },
      { id: 'prose', parent_id: 'p', rank: 'b' },
      { id: 'open', parent_id: 'p', rank: 'c', todo: 'TODO' },
      { id: 'gone', parent_id: 'p', rank: 'd', todo: 'DONE' },
    )
    t.applyOp(del('gone', 5))
    const keep = new Set(['done', 'prose', 'gone'])
    expect(openGroups(t, keep).map((g) => [g.head.id, g.items.map((n) => n.id)])).toEqual([
      ['p', ['done', 'prose', 'open']],
    ])
  })

  it('days limits the sections after today', () => {
    expect(agendaSections(new Tree(), '2026-11-21', 3).map((s) => s.key)).toEqual(['overdue', 'today', '2026-11-22', '2026-11-23'])
    expect(agendaSections(new Tree(), '2026-11-21').length).toBe(8)
  })
})

describe('agendaView', () => {
  it('drops empty sections except Today, which stays with no rows', () => {
    const v = agendaView(new Tree(), TODAY, new Map(), new Set())
    expect(v.map((s) => s.key)).toEqual(['today'])
    expect(v[0].rows).toEqual([])
  })

  it('a row cycled out of active stays in its section until seen is cleared', () => {
    const seen = new Map<string, Seen<AgendaItem>>()
    const cycled = new Set(['b'])
    const t = tree({ id: 'a', todo: 'TODO', title: 'A' }, { id: 'b', todo: 'TODO', title: 'B', scheduled: '2026-11-21 Sat' })
    const first = agendaView(t, TODAY, seen, cycled)
    expect(first[0].rows.map((r) => r.node.id)).toEqual(['b'])
    t.applyOp({ op_id: opId(), device_id: 'd1', node_id: 'b', kind: 'set', field: 'todo', value: 'DONE', ts: 5 } as Op)
    const second = agendaView(t, TODAY, seen, cycled)
    const today = second.find((s) => s.key === 'today')!
    expect(today.rows.map((r) => r.node.id)).toEqual(['b'])
    expect(today.rows[0].node.todo).toBe('DONE')
    expect(today.rows[0].note).toBe('SCHEDULED')
    seen.clear()
    expect(agendaView(t, TODAY, seen, cycled).find((s) => s.key === 'today')!.rows).toEqual([])
  })

  it('a seen row closed elsewhere (a sync, another device, the MCP) is not kept', () => {
    const seen = new Map<string, Seen<AgendaItem>>()
    const t = tree({ id: 'b', todo: 'TODO', deadline: '2026-11-19 Thu' })
    expect(agendaView(t, TODAY, seen, new Set())[0].key).toBe('overdue')
    t.applyOp({ op_id: opId(), device_id: 'd2', node_id: 'b', kind: 'set', field: 'todo', value: 'DONE', ts: 5 } as Op)
    const v = agendaView(t, TODAY, seen, new Set())
    expect(v.map((s) => s.key)).toEqual(['today'])
    expect(seen.size).toBe(0)
  })

  it('a sticky row goes when its node is deleted', () => {
    const seen = new Map<string, Seen<AgendaItem>>()
    const t = tree({ id: 'b', todo: 'TODO', scheduled: '2026-11-21 Sat' })
    const cycled = new Set(['b'])
    agendaView(t, TODAY, seen, cycled)
    t.applyOp({ op_id: opId(), device_id: 'd1', node_id: 'b', kind: 'set', field: 'todo', value: 'DONE', ts: 5 } as Op)
    t.applyOp(del('b', 6))
    expect(agendaView(t, TODAY, seen, cycled).find((s) => s.key === 'today')!.rows).toEqual([])
    expect(seen.size).toBe(0)
  })

  it('notes: DEADLINE, SCHEDULED · 14:00, DEADLINE · 3d overdue', () => {
    const t = tree(
      { id: 'd', todo: 'TODO', deadline: '2026-11-21 Sat' },
      { id: 's', todo: 'TODO', scheduled: '2026-11-21 Sat 14:00' },
      { id: 'o', todo: 'TODO', deadline: '2026-11-18 Wed' },
    )
    const v = agendaView(t, TODAY, new Map(), new Set())
    const notes = Object.fromEntries(v.flatMap((s) => s.rows).map((r) => [r.node.id, r.note]))
    expect(notes).toEqual({ d: 'DEADLINE', s: 'SCHEDULED · 14:00', o: 'DEADLINE · 3d overdue' })
    const o = v.flatMap((s) => s.rows).find((r) => r.node.id === 'o')!
    expect(o).toMatchObject({ overdue: true, kind: 'deadline', depth: 0 })
  })

  it('crumb is every ancestor joined with › and untitled for empty titles', () => {
    const t = tree(
      { id: 'p', title: 'Proj' },
      { id: 'q', parent_id: 'p', title: '' },
      { id: 'c', parent_id: 'q', todo: 'TODO', title: 'C', scheduled: '2026-11-21 Sat' },
    )
    expect(crumbOf(t, 'c', 0)).toBe('Proj › untitled')
    expect(agendaView(t, TODAY, new Map(), new Set())[0].rows[0].crumb).toBe('Proj › untitled')
  })
})

describe('openView', () => {
  it('a top-level task is the head, not a row; nested rows indent by ancestors-1', () => {
    const t = tree(
      { id: 'p', todo: 'TODO', title: 'P' },
      { id: 'c', parent_id: 'p', todo: 'TODO', title: 'C' },
      { id: 'g', parent_id: 'c', todo: 'TODO', title: 'G' },
    )
    const v = openView(t, new Map(), new Set())
    expect(v).toHaveLength(1)
    expect(v[0]).toMatchObject({ key: 'p', title: 'P', date: null })
    expect(v[0].head?.id).toBe('p')
    expect(v[0].rows.map((r) => [r.node.id, r.depth])).toEqual([['c', 0], ['g', 1]])
  })

  it('crumb is blank when the parent is a row above, else ancestors without the head', () => {
    const t = tree(
      { id: 'p', title: 'Proj' },
      { id: 'q', parent_id: 'p', title: 'Mid' },
      { id: 'c', parent_id: 'q', todo: 'TODO', title: 'C' },
      { id: 'g', parent_id: 'c', todo: 'TODO', title: 'G' },
    )
    const v = openView(t, new Map(), new Set())
    expect(v[0].head).toBeUndefined()
    expect(v[0].rows.map((r) => [r.node.id, r.crumb])).toEqual([['c', 'Mid'], ['g', '']])
  })

  it('a row cycled out of active stays in its group', () => {
    const seen = new Map<string, Seen<Node>>()
    const t = tree({ id: 'p', title: 'Proj' }, { id: 'c', parent_id: 'p', todo: 'TODO', title: 'C' })
    openView(t, seen, new Set(['c']))
    t.applyOp({ op_id: opId(), device_id: 'd1', node_id: 'c', kind: 'set', field: 'todo', value: 'DONE', ts: 5 } as Op)
    const v = openView(t, seen, new Set(['c']))
    expect(v[0].rows.map((r) => r.node.id)).toEqual(['c'])
  })

  it('a row closed elsewhere leaves its group', () => {
    const seen = new Map<string, Seen<Node>>()
    const t = tree({ id: 'p', title: 'Proj' }, { id: 'c', parent_id: 'p', todo: 'TODO', title: 'C' })
    openView(t, seen, new Set())
    t.applyOp({ op_id: opId(), device_id: 'd2', node_id: 'c', kind: 'set', field: 'todo', value: 'DONE', ts: 5 } as Op)
    expect(openView(t, seen, new Set())).toEqual([])
  })
})

describe('noteFor / itemKey / shortDate', () => {
  it('itemKey is id:kind', () => {
    const item = { node: newNode({ id: 'x' }), kind: 'deadline', date: TODAY, time: null, overdueDays: 0 } as AgendaItem
    expect(itemKey(item)).toBe('x:deadline')
    expect(noteFor(item)).toBe('DEADLINE')
  })
  it('shortDate is Www D Mon', () => {
    expect(shortDate('2026-11-23')).toBe('Mon 23 Nov')
  })
})
