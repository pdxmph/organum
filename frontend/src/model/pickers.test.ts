import { describe, expect, it } from 'vitest'
import { completeTags, outlineTags } from './tags'
import { fastKeys } from './todoStates'

describe('fastKeys', () => {
  it.each<[string[], string[]]>([
    [['TODO', 'NEXT', 'WAITING', 'DONE', 'CANCELLED'], ['t', 'n', 'w', 'd', 'c']],
    [['TODO', 'TEST', 'DONE'], ['t', 'e', 'd']],
    [['TODO', 'TOO', 'OT'], ['t', 'o', '1']],
    [['NEXT-1', 'NEXT_2'], ['n', 'e']],
    [['A', 'A1', 'B'], ['a', '1', 'b']],
  ])('%j', (states, keys) => expect(fastKeys(states)).toEqual(keys))
})

describe('outlineTags', () => {
  it('counts live nodes only, the most used first, then by name', () => {
    const n = (tags: string[], deleted_at: number | null = null) => ({ tags, deleted_at })
    expect(outlineTags([n(['work', 'home']), n(['work']), n(['zed', 'alpha']), n(['gone'], 5)])).toEqual(['work', 'alpha', 'home', 'zed'])
  })
})

describe('completeTags', () => {
  const all = ['work', 'homework', 'Writing', 'errand', 'web']
  it('puts tags starting with the text first, then those containing it', () => {
    expect(completeTags(all, 'w', [])).toEqual(['work', 'Writing', 'web', 'homework'])
  })
  it('leaves out the chosen ones', () => {
    expect(completeTags(all, 'wor', ['work'])).toEqual(['homework'])
  })
  it('offers everything for empty text, up to the limit', () => {
    expect(completeTags(all, '', [], 3)).toEqual(['work', 'homework', 'Writing'])
  })
})
