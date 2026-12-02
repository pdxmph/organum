import { afterEach, describe, expect, it } from 'vitest'
import { treeOf } from '@/test/orgFixtures'
import { runCommand } from './commands'
import { orgExport } from './orgExport'
import { parseOrg } from './orgParse'
import { PREAMBLE_TITLE } from './orgImport'
import { setTodoStates } from './todoStates'
import { Tree } from './tree'
import { newNode, type Op } from './types'

// Custom TODO keywords in org files (issue #39).

const custom = { active: ['TODO', 'DELEGATED'], closed: ['DONE', 'WONTDO'] }

afterEach(() => setTodoStates())

function importInto(tree: Tree, text: string, states = custom): Op[] {
  let n = 0
  const r = runCommand(tree, { type: 'importOrg', text }, {
    deviceId: 'dev', zoomId: null, now: () => 5000, newId: () => `new${String(++n).padStart(4, '0')}`, states,
  })
  return r?.ops ?? []
}

describe('org files with custom states', () => {
  it('export writes a #+TODO line only for custom states', () => {
    const tree = treeOf([newNode({ id: 'a', rank: 'a', title: 'Ask Sam', todo: 'DELEGATED' })])
    expect(orgExport(tree)).not.toMatch(/#\+TODO/)
    const text = orgExport(tree, custom)
    expect(text.split('\n').slice(0, 3)).toEqual(['#+TODO: TODO DELEGATED | DONE WONTDO', '', '* DELEGATED Ask Sam'])
    expect(orgExport(new Tree(), custom)).toBe('#+TODO: TODO DELEGATED | DONE WONTDO\n')
  })

  it('parses headlines with the configured states, not the defaults', () => {
    const doc = parseOrg('* DELEGATED Ask Sam\n* WAITING for Godot', custom)
    expect(doc.headlines.map((h) => [h.todo, h.title])).toEqual([
      ['DELEGATED', 'Ask Sam'],
      [null, 'WAITING for Godot'],
    ])
  })

  it("parses a file's own #+TODO keywords as states and reports them", () => {
    const doc = parseOrg('#+TODO: TODO PHONE | DONE\n\n* PHONE Call mum\n* TODO PHONEBOOK', custom)
    expect(doc.todoStates).toEqual({ active: ['TODO', 'PHONE'], closed: ['DONE'] })
    expect(doc.headlines.map((h) => [h.todo, h.title])).toEqual([
      ['PHONE', 'Call mum'],
      ['TODO', 'PHONEBOOK'],
    ])
  })

  it('round-trips an export: re-importing writes nothing, and #+TODO makes no Preamble node', () => {
    setTodoStates(custom)
    const tree = treeOf([
      newNode({ id: 'a', rank: 'a', title: 'Ask Sam', todo: 'DELEGATED' }),
      newNode({ id: 'b', rank: 'b', title: 'Skip it', todo: 'WONTDO', closed: '2026-11-20 Fri 10:00' }),
    ])
    expect(importInto(tree, orgExport(tree, custom))).toEqual([])
    const fresh = new Tree()
    const ops = importInto(fresh, orgExport(tree, custom))
    for (const op of ops) fresh.applyOp(op)
    expect(fresh.children(null).map((n) => [n.title, n.todo])).toEqual([
      ['Ask Sam', 'DELEGATED'],
      ['Skip it', 'WONTDO'],
    ])
    expect(fresh.children(null).some((n) => n.title === PREAMBLE_TITLE)).toBe(false)
  })

  it('keeps the rest of a preamble around a #+TODO line', () => {
    const fresh = new Tree()
    for (const op of importInto(fresh, '#+TITLE: Notes\n#+TODO: TODO | DONE\n\n* x')) fresh.applyOp(op)
    const pre = fresh.children(null).find((n) => n.title === PREAMBLE_TITLE)
    expect(pre?.body).toBe('#+TITLE: Notes')
  })
})
