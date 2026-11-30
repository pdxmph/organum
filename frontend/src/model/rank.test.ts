import { describe, expect, it } from 'vitest'
import { between, compareRank, first } from './rank'

describe('between', () => {
  it('returns a non-empty string for open ends', () => {
    expect(between(null, null).length).toBeGreaterThan(0)
    expect(first().length).toBeGreaterThan(0)
  })
  it('after a is greater than a', () => {
    const a = first()
    expect(between(a, null) > a).toBe(true)
  })
  it('before b is less than b', () => {
    const b = first()
    expect(between(null, b) < b).toBe(true)
  })
  it.each([
    ['a', 'b'],
    // Not ('a','a0'): nothing lies between those in a base-62 alphabet starting at '0'.
    ['a', 'a1'],
  ])('is strictly between %s and %s', (a, b) => {
    const k = between(a, b)
    expect(k > a && k < b).toBe(true)
  })
  it('stays strictly ordered after 200 insertions between the same neighbours', () => {
    const lo = 'a'
    let hi = 'b'
    const keys: string[] = []
    for (let i = 0; i < 200; i++) {
      const k = between(lo, hi)
      expect(k > lo && k < hi).toBe(true)
      keys.push(k)
      hi = k
    }
    for (let i = 1; i < keys.length; i++) expect(keys[i] < keys[i - 1]).toBe(true)
  })
})

describe('compareRank', () => {
  it('orders by rank', () => {
    expect(compareRank({ rank: 'a', id: 'z' }, { rank: 'b', id: 'a' })).toBeLessThan(0)
  })
  it('falls back to id on equal rank', () => {
    expect(compareRank({ rank: 'a', id: 'x' }, { rank: 'a', id: 'y' })).toBeLessThan(0)
    expect(compareRank({ rank: 'a', id: 'y' }, { rank: 'a', id: 'x' })).toBeGreaterThan(0)
    expect(compareRank({ rank: 'a', id: 'x' }, { rank: 'a', id: 'x' })).toBe(0)
  })
})
