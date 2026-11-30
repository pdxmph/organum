import { describe, expect, it } from 'vitest'
import { liveLog, mergeLog, restampLog, wireEntries, type LogEntry, type StoredLogEntry } from './log'
import { newNode } from './types'

const AT1 = '[2026-11-23 Mon 14:02]'
const AT2 = '[2026-11-23 Mon 15:30]'

function entry(id: string, text: string, at = AT1, deleted = false): LogEntry {
  return { id, at, text, deleted }
}

function stored(id: string, text: string, ts: number, op_id: string, at = AT1, deleted = false): StoredLogEntry {
  return { id, at, text, deleted, ts, op_id }
}

describe('mergeLog', () => {
  it('keeps both entries when each side added one', () => {
    const mine = [stored('01A', 'mine', 5, 'opA')]
    const { log, changed } = mergeLog(mine, [entry('01B', 'theirs')], { ts: 6, op_id: 'opB' })
    expect(changed).toBe(true)
    expect(log).toEqual([stored('01A', 'mine', 5, 'opA'), stored('01B', 'theirs', 6, 'opB')])
  })

  it('takes the edit with the later stamp for the same id', () => {
    const existing = [stored('01A', 'old', 5, 'opA')]
    expect(mergeLog(existing, [entry('01A', 'new')], { ts: 6, op_id: 'opB' })).toEqual({
      log: [stored('01A', 'new', 6, 'opB')],
      changed: true,
    })
    const earlier = mergeLog(existing, [entry('01A', 'stale')], { ts: 4, op_id: 'opZ' })
    expect(earlier).toEqual({ log: existing, changed: false })
  })

  it('breaks an equal ts by the greater op_id', () => {
    const existing = [stored('01A', 'old', 5, 'opB')]
    expect(mergeLog(existing, [entry('01A', 'greater')], { ts: 5, op_id: 'opC' }).log).toEqual([
      stored('01A', 'greater', 5, 'opC'),
    ])
    expect(mergeLog(existing, [entry('01A', 'lesser')], { ts: 5, op_id: 'opA' })).toEqual({
      log: existing,
      changed: false,
    })
  })

  it('lets an edit with a later stamp revive a deleted entry', () => {
    const existing = [stored('01A', '', 5, 'opA', AT1, true)]
    const { log } = mergeLog(existing, [entry('01A', 'edited')], { ts: 6, op_id: 'opB' })
    expect(log).toEqual([stored('01A', 'edited', 6, 'opB')])
    expect(log[0].deleted).toBe(false)
  })

  it('holds a tombstone with the later stamp against an older edit', () => {
    const existing = [stored('01A', '', 7, 'opB', AT1, true)]
    expect(mergeLog(existing, [entry('01A', 'edited')], { ts: 6, op_id: 'opA' })).toEqual({
      log: existing,
      changed: false,
    })
  })

  it('reports no change for a replayed op', () => {
    const stamp = { ts: 6, op_id: 'opB' }
    const first = mergeLog([], [entry('01A', 'x')], stamp)
    expect(first.changed).toBe(true)
    expect(mergeLog(first.log, [entry('01A', 'x')], stamp)).toEqual({ log: first.log, changed: false })
  })

  it('keeps the stamp an incoming entry already carries', () => {
    const { log } = mergeLog([], [stored('01A', 'snap', 3, 'opS')], { ts: 9, op_id: 'opX' })
    expect(log).toEqual([stored('01A', 'snap', 3, 'opS')])
  })

  it('orders entries by at, then id', () => {
    const { log } = mergeLog(
      [stored('01C', 'c', 1, 'op1', AT2)],
      [entry('01B', 'b', AT1), entry('01A', 'a', AT2)],
      { ts: 2, op_id: 'op2' },
    )
    expect(log.map((e) => e.id)).toEqual(['01B', '01A', '01C'])
  })

  it('leaves entries the op does not mention untouched', () => {
    const existing = [stored('01A', 'a', 1, 'op1'), stored('01B', 'b', 1, 'op1')]
    const { log } = mergeLog(existing, [entry('01B', 'b2')], { ts: 2, op_id: 'op2' })
    expect(log[0]).toBe(existing[0])
  })
})

describe('liveLog', () => {
  it('lists the non-deleted entries in order', () => {
    const node = newNode({
      id: 'n',
      log: [stored('01A', 'a', 1, 'op1'), stored('01B', '', 1, 'op1', AT1, true), stored('01C', 'c', 1, 'op1', AT2)],
    })
    expect(liveLog(node).map((e) => e.id)).toEqual(['01A', '01C'])
  })
})

describe('restampLog', () => {
  it('gives the op its new ts on the entries it holds and leaves others', () => {
    const log = [stored('01A', 'a', 9999, 'opF'), stored('01B', 'b', 5, 'opO')]
    const out = restampLog(log, 'opF', 100)
    expect(out).toEqual([stored('01A', 'a', 100, 'opF'), stored('01B', 'b', 5, 'opO')])
    expect(out[1]).toBe(log[1])
  })

  it('returns the same array when nothing changes', () => {
    const log = [stored('01A', 'a', 5, 'opO')]
    expect(restampLog(log, 'opF', 100)).toBe(log)
    expect(restampLog(log, 'opO', 5)).toBe(log)
  })
})

describe('wireEntries', () => {
  it('drops any stamp an op value carries, so the op stamp applies', () => {
    const value = [stored('01A', 'a', 9e15, 'opX')]
    expect(wireEntries(value)).toEqual([entry('01A', 'a')])
    expect(mergeLog([], wireEntries(value), { ts: 5, op_id: 'op5' }).log).toEqual([stored('01A', 'a', 5, 'op5')])
  })

  it('yields no entries for a value that is not an array', () => {
    expect(wireEntries(undefined)).toEqual([])
    expect(wireEntries({ id: 'x' })).toEqual([])
  })
})
