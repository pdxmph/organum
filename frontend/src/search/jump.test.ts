import { describe, expect, it } from 'vitest'
import { foldedAncestors, jumpHits, jumpStart } from './jump'
import { between, first } from '../model/rank'
import { Tree } from '../model/tree'
import { newNode, type StoredNode } from '../model/types'

const [A, A1, A1a, A2, B] = ['A', 'A1', 'A1a', 'A2', 'B']

function seeded(): Tree {
  const t = new Tree()
  const r1 = first()
  const r2 = between(r1, null)
  const rows: Array<[string, string | null, string, string, boolean?]> = [
    [A, null, r1, 'apple'],
    [A1, A, r1, 'a1', true],
    [A1a, A1, r1, 'deep match'],
    [A2, A, r2, 'alpha'],
    [B, null, r2, 'beta match'],
  ]
  let n = 0
  for (const [id, parent_id, rank, title, collapsed] of rows) {
    t.applyOp({
      op_id: `s${n++}`, device_id: 'seed', node_id: id, kind: 'create', ts: 1,
      value: newNode({ id, parent_id, rank, title, collapsed: collapsed ?? false }),
    })
  }
  return t
}

describe('jump matcher', () => {
  const tree = seeded()

  it('jumpHits walks in document order, folded included, zoom excluded', () => {
    expect(jumpHits(tree, null, 'match').map(h => h.node.title)).toEqual(['deep match', 'beta match'])
    expect(jumpHits(tree, A, 'match').map(h => h.node.title)).toEqual(['deep match'])
    expect(jumpHits(tree, null, '  ')).toEqual([])
    expect(jumpHits(tree, null, '')).toEqual([])
  })

  it('jumpStart picks the first hit at or after the caret row, wrapping to 0', () => {
    const hits = jumpHits(tree, null, 'a')
    expect(hits.map(h => h.node.id)).toEqual([A, A1, A1a, A2, B])
    expect(jumpStart(hits, tree, null, A2)).toBe(3)
    expect(jumpStart(hits, tree, null, A1a)).toBe(2)
    expect(jumpStart(hits, tree, null, null)).toBe(0)
    expect(jumpStart(hits, tree, A1, A)).toBe(0) // not under the zoom
    const late = jumpHits(tree, null, 'match')
    expect(jumpStart(late, tree, null, B)).toBe(1)
    expect(jumpStart(late, tree, null, A2)).toBe(1) // next hit after A2 is B
  })

  it('foldedAncestors lists collapsed ancestors root-most first and stops at the zoom', () => {
    expect(foldedAncestors(tree, A1a, null)).toEqual([A1])
    expect(foldedAncestors(tree, A1a, A1)).toEqual([])
  })

  it('foldedAncestors is empty for a node outside the zoom', () => {
    expect(foldedAncestors(tree, A1a, B)).toEqual([])
  })

  it('matchesFiveThousandRowsFast', () => {
    const rows: StoredNode[] = []
    let rank = first()
    for (let i = 0; i < 5000; i++) {
      rows.push({ ...newNode({ id: `n${i}`, parent_id: null, rank, title: `row ${i}` }), _ts: {} })
      rank = between(rank, null)
    }
    const big = new Tree()
    big.load(rows)
    const t0 = performance.now()
    const hits = jumpHits(big, null, 'row 49')
    const ms = performance.now() - t0
    console.log(`jumpHits 5000 rows: ${ms.toFixed(1)} ms, ${hits.length} hits`)
    expect(hits.length).toBeGreaterThan(0)
    expect(ms).toBeLessThan(50)
  })
})

describe('jump with heading links', () => {
  it('matches and shows a title by its live text', () => {
    const t = seeded()
    t.applyOp({ op_id: 'L1', device_id: 'seed', node_id: B, kind: 'set', field: 'title', value: `see [[id:${A}][old]]`, ts: 2 })
    const hits = jumpHits(t, null, 'see apple')
    expect(hits.map((h) => [h.node.id, h.shown])).toEqual([[B, 'see apple']])
    expect(jumpHits(t, null, 'id:A')).toEqual([])
  })
})
