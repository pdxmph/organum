import { describe, expect, it } from 'vitest'
import { toggleMarkup, type Mark } from './markupKeys'

const run = (text: string, start: number, end: number, mark: Mark) => {
  const e = toggleMarkup(text, start, end, mark)
  return { text: text.slice(0, e.from) + e.insert + text.slice(e.to), sel: [e.selStart, e.selEnd] }
}

describe('toggleMarkup', () => {
  it('with no selection, inserts the pair with the caret between', () => {
    expect(run('ab', 1, 1, '*')).toEqual({ text: 'a**b', sel: [2, 2] })
  })
  it('wraps a selection and keeps it selected', () => {
    expect(run('a word b', 2, 6, '/')).toEqual({ text: 'a /word/ b', sel: [3, 7] })
  })
  it('unwraps a selection that includes its markers', () => {
    expect(run('a ~word~ b', 2, 8, '~')).toEqual({ text: 'a word b', sel: [2, 6] })
  })
  it('unwraps a selection whose markers sit just outside it', () => {
    expect(run('a *word* b', 3, 7, '*')).toEqual({ text: 'a word b', sel: [2, 6] })
  })
  it('a different mark wraps rather than unwraps', () => {
    expect(run('a *word* b', 3, 7, '/')).toEqual({ text: 'a */word/* b', sel: [4, 8] })
  })
})
