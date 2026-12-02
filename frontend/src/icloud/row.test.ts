import { describe, expect, it } from 'vitest'
import { newNode, type StoredNode } from '@/model/types'
import { MAX_ROW_BYTES, decodeRow, encodeRow } from './row'

// A row as the Apple apps write it (CloudRow.encode: the node's JSON, `id`, `field_ts`).
const APP_ROW = JSON.stringify({
  id: '01JAPP',
  parent_id: null,
  rank: 'a0',
  title: 'From the phone',
  body: '- [ ] milk',
  todo: 'TODO',
  priority: 'A',
  tags: ['home'],
  scheduled: '2026-12-03',
  deadline: null,
  closed: null,
  collapsed: false,
  properties: {},
  log: [{ id: 'e1', at: 1764600000000, text: 'called', ts: 1764600000001, op_id: 'opL' }],
  created_at: 1764600000000,
  updated_at: 1764600000002,
  deleted_at: null,
  field_ts: {
    title: { ts: 1764600000002, op_id: 'op2' },
    todo: { ts: 1764600000000, op_id: 'op1' },
    log: { ts: 1764600000001, op_id: 'opL' },
  },
})

describe('iCloud rows', () => {
  it("reads a row the Apple apps wrote, stamps under _ts", () => {
    const r = decodeRow(APP_ROW, 1)
    expect(r?.complete).toBe(true)
    expect(r?.stored.title).toBe('From the phone')
    expect(r?.stored.todo).toBe('TODO')
    expect(r?.stored._ts.title).toEqual({ ts: 1764600000002, op_id: 'op2' })
    expect(r?.stored.log).toHaveLength(1)
  })

  it('round-trips a node', () => {
    const n: StoredNode = { ...newNode({ id: 'n1', title: 'x', tags: ['a'] }), _ts: { title: { ts: 5, op_id: 'o' } } }
    const row = encodeRow(n)!
    expect(JSON.parse(row).field_ts).toEqual({ title: { ts: 5, op_id: 'o' } })
    expect(JSON.parse(row)._ts).toBeUndefined()
    expect(decodeRow(row, 1)?.stored).toEqual(n)
  })

  it('keeps a higher v, or what is not a row, unread', () => {
    expect(decodeRow(APP_ROW, 2)).toBeNull()
    expect(decodeRow('not json', 1)).toBeNull()
    expect(decodeRow('{"title":"no id"}', 1)).toBeNull()
    expect(decodeRow(undefined, 1)).toBeNull()
  })

  it('merges what it knows of a row from a newer build, and says it is incomplete', () => {
    const o = JSON.parse(APP_ROW)
    o.colour = 'red'
    o.field_ts.colour = { ts: 9, op_id: 'opC' }
    const r = decodeRow(JSON.stringify(o), 1)
    expect(r?.complete).toBe(false)
    expect(r?.stored.title).toBe('From the phone')
    expect(r?.stored._ts).not.toHaveProperty('colour')
  })

  it('does not send a row over the size limit', () => {
    const n: StoredNode = { ...newNode({ id: 'big', body: 'x'.repeat(MAX_ROW_BYTES) }), _ts: {} }
    expect(encodeRow(n)).toBeNull()
  })
})
