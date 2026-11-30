import { describe, expect, it } from 'vitest'
import { parseTags } from './tags'

describe('parseTags', () => {
  it('splits on whitespace, commas and colons, drops empties, dedupes in first order', () => {
    expect(parseTags('a, b  c:d a')).toEqual(['a', 'b', 'c', 'd'])
    expect(parseTags('c:d')).toEqual(['c', 'd'])
  })

  it('reads org-style :a:b: and empty input', () => {
    expect(parseTags(':work:')).toEqual(['work'])
    expect(parseTags(':work:home:')).toEqual(['work', 'home'])
    expect(parseTags('  , ')).toEqual([])
  })
})
