import { describe, expect, it } from 'vitest'
import { Tree } from '@/model/tree'
import { newNode } from '@/model/types'
import { linkTargets, searchNodes, shownCrumb, teleportTargets } from './search'

function build(rows: Array<[id: string, parent: string | null, title: string, body?: string, deleted?: boolean]>): Tree {
  const t = new Tree()
  rows.forEach(([id, parent_id, title, body, deleted], i) => {
    t.applyOp({
      op_id: `s${i}`,
      device_id: 'seed',
      node_id: id,
      kind: 'create',
      value: newNode({ id, parent_id, rank: String.fromCharCode(97 + i), title, body: body ?? '', deleted_at: deleted ? 1 : null }),
      ts: 1,
    })
  })
  return t
}

const tree = () =>
  build([
    ['p', null, 'Project'],
    ['t', 'p', 'Call the bank', 'ask about the card\nthen the loan'],
    ['u', 'p', 'Buy milk'],
    ['g', null, 'Gone bank', undefined, true],
  ])

describe('searchNodes', () => {
  it('is empty for a blank query', () => {
    expect(searchNodes(tree(), '  ', 'headings')).toEqual([])
  })

  it('Headings matches titles only, best first, skipping deleted nodes', () => {
    const hits = searchNodes(tree(), 'bank', 'headings')
    expect(hits.map((h) => h.node.id)).toEqual(['t'])
    expect(hits[0].title).not.toBeNull()
    expect(hits[0].lines).toEqual([])
  })

  it('Everything also matches body lines, listed under the heading', () => {
    const hits = searchNodes(tree(), 'card', 'everything')
    expect(hits.map((h) => h.node.id)).toEqual(['t'])
    expect(hits[0].title).toBeNull()
    expect(hits[0].lines).toEqual([{ text: 'ask about the card', positions: [14, 15, 16, 17] }])
    expect(searchNodes(tree(), 'card', 'headings')).toEqual([])
  })

  it('honours the limit', () => {
    expect(searchNodes(tree(), 'l', 'headings', 1)).toHaveLength(1)
  })
})

describe('teleportTargets', () => {
  const tt = () =>
    build([
      ['p', null, 'Project'],
      ['t', 'p', 'Call the bank'],
      ['u', 't', 'Buy milk'],
      ['g', null, 'Gone', undefined, true],
      ['q', null, 'Top things'],
    ])

  it('lists only Top level for an empty query', () => {
    const r = teleportTargets(tt(), '', 'u')
    expect(r).toEqual([{ node: null, shown: 'Top level', level: 0, positions: [] }])
  })

  it('hides Top level for a top-level row', () => {
    expect(teleportTargets(tt(), '', 'p')).toEqual([])
  })

  it('matches Top level by query and ranks it with the rest', () => {
    const r = teleportTargets(tt(), 'top', 'u')
    expect(r[0].node).toBeNull()
    expect(r[0].positions).toEqual([0, 1, 2])
    expect(r.map((x) => x.node?.id ?? null)).toEqual([null, 'q'])
  })

  it('excludes the row and subtree, deleted nodes, and carries level', () => {
    const r = teleportTargets(tt(), 'o', 'u')
    const ids = r.map((x) => x.node?.id)
    expect(ids).not.toContain('u')
    expect(ids).not.toContain('g')
    const t2 = teleportTargets(tt(), 'bank', 'q')
    expect(t2.map((x) => [x.node?.id, x.level])).toEqual([['t', 2]])
    const t3 = teleportTargets(tt(), 'pro', 'q')
    expect(t3.map((x) => [x.node?.id, x.level])).toEqual([['p', 1]])
    expect(teleportTargets(tt(), 'bank', 'p')).toEqual([])
  })

  it('honours the limit on real headings', () => {
    const r = teleportTargets(tt(), 'o', 'u', 1)
    expect(r.filter((x) => x.node).length).toBe(1)
  })
})

describe('live titles in the palettes', () => {
  // h links to t in its title; t is renamed by its own title, so h shows "Plan for Call the bank".
  const linked = () =>
    build([
      ['p', null, 'Project'],
      ['t', 'p', 'Call the bank', 'see [[id:p][old]] first'],
      ['h', 'p', 'Plan for [[id:t][stale]]'],
      ['x', null, 'Gone link [[id:nope][label]]'],
    ])

  it('search matches and shows a title by its live text, not its source', () => {
    const t = linked()
    const hit = searchNodes(t, 'plan bank', 'headings').find((h) => h.node.id === 'h')!
    expect(hit.shown).toBe('Plan for Call the bank')
    expect(hit.title!.positions.every((p) => p < hit.shown.length)).toBe(true)
    // The id inside the source is not searchable.
    expect(searchNodes(t, 'id:t', 'headings').some((h) => h.node.id === 'h')).toBe(false)
    // A missing target shows its stored label.
    expect(searchNodes(t, 'gone', 'headings')[0].shown).toBe('Gone link label')
  })

  it('search shows body lines by their live text too', () => {
    const hit = searchNodes(linked(), 'see project', 'everything').find((h) => h.node.id === 't')!
    expect(hit.lines[0].text).toBe('see Project first')
  })

  it('teleport and link targets carry the live title', () => {
    const t = linked()
    expect(teleportTargets(t, 'plan bank', 'x').find((h) => h.node?.id === 'h')!.shown).toBe('Plan for Call the bank')
    expect(linkTargets(t, 'plan bank', 'x').find((h) => h.node.id === 'h')!.shown).toBe('Plan for Call the bank')
  })

  it('crumbs show ancestors by their live titles', () => {
    const t = build([
      ['a', null, 'Under [[id:b][x]]'],
      ['b', null, 'Bee'],
      ['c', 'a', 'Child'],
    ])
    expect(shownCrumb(t, 'c')).toBe('Under Bee')
  })
})
