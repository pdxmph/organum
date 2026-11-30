import { describe, expect, it } from 'vitest'
import { headingLinkIds, headingLinkSource, headingLinkTitle, linkTriggerAt, parseMarkup, plainMarkupText, shownText, sourceOffset } from './markup'

const titles: Record<string, string> = { A1: 'Retention *plan*', B2: '   ' }
const titleOf = (id: string) => titles[id] ?? null

describe('heading links', () => {
  it('reads [[id:X][label]] and [[id:X]] as a heading link, not a URL link', () => {
    expect(parseMarkup('see [[id:A1][the plan]] now')[1]).toEqual({
      kind: 'headingLink',
      start: 4,
      end: 23,
      text: 'the plan',
      id: 'A1',
    })
    expect(parseMarkup('[[id:A1]]')).toEqual([{ kind: 'headingLink', start: 0, end: 9, text: 'id:A1', id: 'A1' }])
  })

  it('trims the id, and leaves an empty id an ordinary link with no href', () => {
    expect(parseMarkup('[[id: A1 ][x]]')[0]).toMatchObject({ kind: 'headingLink', id: 'A1' })
    expect(parseMarkup('[[id:][x]]')[0]).toEqual({ kind: 'link', start: 0, end: 10, text: 'x', href: null })
    expect(parseMarkup('[[id:  ]]')[0]).toMatchObject({ kind: 'link', href: null })
  })

  it('needs the id: prefix exactly', () => {
    expect(parseMarkup('[[ID:A1][x]]')[0]).toMatchObject({ kind: 'link', href: null })
    expect(parseMarkup('[[ids:A1][x]]')[0]).toMatchObject({ kind: 'link' })
  })

  it('maps any offset in a heading link to the end of its source', () => {
    const seg = parseMarkup('a [[id:A1][L]] b')[1]
    expect(sourceOffset(seg, 0)).toBe(seg.end)
    expect(sourceOffset(seg, 1)).toBe(seg.end)
  })

  it('lists linked ids, first appearance first, each once', () => {
    expect(headingLinkIds('[[id:B2]] [[https://x.example]] [[id:A1][a]] [[id:B2][again]]')).toEqual(['B2', 'A1'])
    expect(headingLinkIds('no links')).toEqual([])
  })

  it("shows a live target's title as shown text, else the stored label", () => {
    const [seg] = parseMarkup('[[id:A1][old name]]')
    expect(headingLinkTitle(seg, titleOf)).toBe('Retention plan')
    expect(headingLinkTitle(parseMarkup('[[id:Z9][gone]]')[0], titleOf)).toBe('gone')
    // A blank live title falls back to the label.
    expect(headingLinkTitle(parseMarkup('[[id:B2][label]]')[0], titleOf)).toBe('label')
    // Not a heading link: its own text.
    expect(headingLinkTitle(parseMarkup('[[https://x.example][web]]')[0], titleOf)).toBe('web')
  })

  it('plainMarkupText drops markers and shows links by their label', () => {
    expect(plainMarkupText('a *b* [[https://x.example][c]] =d=')).toBe('a b c d')
  })

  it('shownText draws heading links by live title and leaves everything else as source', () => {
    expect(shownText('see *it* [[id:A1][x]] and [[id:Z9][gone]]', titleOf)).toBe('see *it* Retention plan and gone')
    expect(shownText('plain', titleOf)).toBe('plain')
  })
})

describe('headingLinkSource', () => {
  it("writes [[id:X][Title]] with the title's shown text as the label", () => {
    expect(headingLinkSource('A1', 'Retention *plan*')).toBe('[[id:A1][Retention plan]]')
  })

  it('keeps the label parseable: brackets become parentheses, blank becomes untitled', () => {
    expect(headingLinkSource('A1', 'Q[3] plan')).toBe('[[id:A1][Q(3) plan]]')
    expect(headingLinkSource('A1', '  ')).toBe('[[id:A1][untitled]]')
    expect(parseMarkup(headingLinkSource('A1', 'a ] b [ c'))[0]).toMatchObject({ kind: 'headingLink', id: 'A1' })
  })
})

describe('linkTriggerAt', () => {
  it('finds a [[ just typed before the caret', () => {
    expect(linkTriggerAt('see [[', 6)).toBe(4)
    expect(linkTriggerAt('[[', 2)).toBe(0)
  })

  it('ignores a third bracket, a lone one, or a caret elsewhere', () => {
    expect(linkTriggerAt('[[[', 3)).toBeNull()
    expect(linkTriggerAt('a [', 3)).toBeNull()
    expect(linkTriggerAt('[[ x', 4)).toBeNull()
  })
})
