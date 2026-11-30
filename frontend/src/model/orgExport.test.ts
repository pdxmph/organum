import { describe, expect, it } from 'vitest'
import { escapeBodyLine, orgExport, unescapeBodyLine } from './orgExport'
import { orgFixtures, treeOf } from '@/test/orgFixtures'
import { Tree } from './tree'

describe('orgExport', () => {
  const fixtures = orgFixtures()
  it('has fixtures', () => expect(fixtures.length).toBeGreaterThanOrEqual(3))

  for (const [name, fx] of fixtures) {
    it(`writes ${name} byte for byte`, () => {
      expect(orgExport(treeOf(fx.nodes))).toBe(fx.expect)
    })
  }

  it('exports an empty tree as the empty string', () => {
    expect(orgExport(new Tree())).toBe('')
  })
})

describe('body escapes', () => {
  const cases: Array<[string, string]> = [
    ['* item', ',* item'],
    [',* already', ',,* already'],
    ['**', ',**'],
    ['*\tx', ',*\tx'],
    [' * indented', ' * indented'],
    ['*bold* text', '*bold* text'],
    ['plain', 'plain'],
  ]
  for (const [raw, escaped] of cases) {
    it(`${JSON.stringify(raw)} ↔ ${JSON.stringify(escaped)}`, () => {
      expect(escapeBodyLine(raw)).toBe(escaped)
      expect(unescapeBodyLine(escaped)).toBe(raw)
    })
  }
})
