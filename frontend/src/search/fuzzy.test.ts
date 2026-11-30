import { describe, expect, it } from 'vitest'
import { fuzzyMatch } from './fuzzy'

describe('fuzzyMatch', () => {
  it('matches a substring, case-insensitively, and reports where', () => {
    expect(fuzzyMatch('bank', 'Call the bank')).toMatchObject({ positions: [9, 10, 11, 12] })
    expect(fuzzyMatch('xyz', 'Call the bank')).toBeNull()
    expect(fuzzyMatch('', 'anything')).toEqual({ score: 0, positions: [] })
  })

  it('matches initials and near-misses, not letters scattered across a sentence', () => {
    expect(fuzzyMatch('ctb', 'Call the bank')).toMatchObject({ positions: [0, 5, 9] })
    expect(fuzzyMatch('bnk', 'Call the bank')).not.toBeNull()
    expect(fuzzyMatch('banana', 'This is some prose about apples and the rest. It is a thing about fruit.')).toBeNull()
  })

  it('every word of the query must match, in any order', () => {
    expect(fuzzyMatch('bank call', 'Call the bank')).not.toBeNull()
    expect(fuzzyMatch('bank milk', 'Call the bank')).toBeNull()
  })

  it('prefers a word-start substring over one inside a word', () => {
    expect(fuzzyMatch('th', 'Call the bank')!.score).toBeGreaterThan(fuzzyMatch('th', 'Cathy')!.score)
  })
})
