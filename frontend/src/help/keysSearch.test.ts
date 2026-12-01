import { describe, expect, it } from 'vitest'
import { filterKeys, type KeySection } from '@/help/keysSearch'

const SECTIONS: KeySection[] = [
  {
    title: 'Keyboard',
    keys: [
      ['Opt+T', 'cycle none → TODO → DONE → none'],
      ['Opt+K', 'task picker: priority, tags, scheduled, deadline, state'],
      ['Cmd+B / I / E', '*bold*, /italic/, ~code~'],
      ['Ctrl+Opt+J', "the row's notes in a panel"],
    ],
  },
  { title: 'Emacs', keys: [['C-x C-s', 'save'], ['M-<', 'top of the outline'], ['C-c C-t', 'cycle the TODO state']] },
  { title: 'Mouse', keys: [['Click the bullet', 'zoom in'], ['Right-click the state chip', 'open the résumé picker']] },
]

const rows = (s: KeySection[]) => s.flatMap((x) => x.keys.map(([k]) => k))

describe('filterKeys', () => {
  it('keeps everything for an empty or blank query', () => {
    expect(filterKeys(SECTIONS, '')).toBe(SECTIONS)
    expect(filterKeys(SECTIONS, '   ')).toBe(SECTIONS)
  })

  it('matches every word against the keys and the action, ignoring case', () => {
    expect(rows(filterKeys(SECTIONS, 'TODO'))).toEqual(['Opt+T', 'C-c C-t'])
    expect(rows(filterKeys(SECTIONS, 'todo cycle state'))).toEqual(['C-c C-t'])
    expect(rows(filterKeys(SECTIONS, 'opt+k'))).toEqual(['Opt+K'])
  })

  it('drops sections with nothing left, and returns none when nothing matches', () => {
    expect(filterKeys(SECTIONS, 'bullet').map((s) => s.title)).toEqual(['Mouse'])
    expect(filterKeys(SECTIONS, 'zzz')).toEqual([])
  })

  it('finds modifiers by their other names', () => {
    expect(rows(filterKeys(SECTIONS, 'option k'))).toEqual(['Opt+K'])
    expect(rows(filterKeys(SECTIONS, 'alt cycle'))).toEqual(['Opt+T'])
    expect(rows(filterKeys(SECTIONS, 'command bold'))).toEqual(['Cmd+B / I / E'])
    expect(rows(filterKeys(SECTIONS, 'control j'))).toEqual(['Ctrl+Opt+J'])
  })

  it('reads Emacs notation: ctrl for C-, meta / opt for M-', () => {
    expect(rows(filterKeys(SECTIONS, 'ctrl save'))).toEqual(['C-x C-s'])
    expect(rows(filterKeys(SECTIONS, 'ctrl cycle'))).toEqual(['C-c C-t'])
    expect(rows(filterKeys(SECTIONS, 'meta top'))).toEqual(['M-<'])
    expect(rows(filterKeys(SECTIONS, 'opt top'))).toEqual(['M-<'])
  })

  it('ignores accents', () => {
    expect(rows(filterKeys(SECTIONS, 'resume'))).toEqual(['Right-click the state chip'])
  })
})
