import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Store } from '@/store/store'
import { reloadWriting, toggleWriting, writingAt } from './mode'
import { layoutVars, parseLayout } from './layout'

const add = (store: Store, parentId: string | null, title: string) =>
  store.dispatch({ type: 'createChild', parentId, title })!.focus!.id

describe('writing mode memory', () => {
  beforeEach(() => {
    localStorage.removeItem('organon:writing')
    reloadWriting()
  })
  afterEach(() => localStorage.removeItem('organon:writing'))

  it('is off by default and never at the root', async () => {
    const store = await Store.boot(null)
    const a = add(store, null, 'Essay')
    expect(writingAt(store.tree, a)).toBe(false)
    expect(toggleWriting(store.tree, null)).toBe(false)
    expect(writingAt(store.tree, null)).toBe(false)
  })

  it('follows the heading, is inherited, and an explicit off on a descendant is that heading alone', async () => {
    const store = await Store.boot(null)
    const essay = add(store, null, 'Essay')
    const part = add(store, essay, 'Part')
    const sub = add(store, part, 'Sub')
    toggleWriting(store.tree, essay)
    expect(writingAt(store.tree, essay)).toBe(true)
    expect(writingAt(store.tree, part)).toBe(true)
    expect(writingAt(store.tree, sub)).toBe(true)
    toggleWriting(store.tree, part)
    expect(writingAt(store.tree, part)).toBe(false)
    expect(writingAt(store.tree, sub)).toBe(false)
    expect(writingAt(store.tree, essay)).toBe(true)
    // Back on: the entry matching the ancestor is dropped, not stored.
    toggleWriting(store.tree, part)
    expect(JSON.parse(localStorage.getItem('organon:writing')!)).toEqual({ [essay]: true })
    reloadWriting()
    expect(writingAt(store.tree, sub)).toBe(true)
  })

  it('layout: unknown reads as the default, spacing is kept in range, Full sets no measure', () => {
    expect(parseLayout(null)).toEqual({ width: 'writer', lineSpacing: 1 })
    expect(parseLayout('{"width":"huge","lineSpacing":9}')).toEqual({ width: 'writer', lineSpacing: 2 })
    expect(layoutVars({ width: 'full', lineSpacing: 1 })).toEqual({ '--writing-line-height': '1.7' })
    expect(layoutVars({ width: 'narrow', lineSpacing: 1.4 })).toEqual({ '--writing-line-height': '2.38', '--writing-width': 'calc(60 * var(--type-notes-size, var(--text-prose)) * 0.6 + 32px)' })
  })
})
