import { describe, expect, it } from 'vitest'
import { liveLog } from './log'
import { orgExport } from './orgExport'
import { orgFixtures, treeOf } from '@/test/orgFixtures'
import { parseOrg } from './orgParse'

describe('parseOrg reads every export fixture back', () => {
  for (const [name, fx] of orgFixtures()) {
    it(name, () => {
      const tree = treeOf(fx.nodes)
      const rows = tree.visibleRows(null)
      const { preamble, headlines } = parseOrg(orgExport(tree))
      expect(preamble).toBe('')
      expect(headlines.map((h) => h.id)).toEqual(rows.map((r) => r.node.id))
      headlines.forEach((h, k) => {
        const { node, depth } = rows[k]
        expect(h).toEqual({
          depth,
          todo: node.todo,
          priority: node.priority,
          title: node.title,
          tags: node.tags,
          scheduled: node.scheduled,
          deadline: node.deadline,
          closed: node.closed,
          id: node.id,
          properties: node.properties,
          notes: liveLog(node).map((e) => ({ at: e.at, text: e.text })).reverse(),
          body: node.body.replace(/\n+$/, ''),
        })
      })
    })
  }
})

const one = (text: string) => parseOrg(text).headlines[0]

describe('headlines', () => {
  it('reads keyword, priority, title and tags', () => {
    expect(one('** NEXT [#A] Title :a:b:')).toMatchObject({
      depth: 1, todo: 'NEXT', priority: 'A', title: 'Title', tags: ['a', 'b'],
    })
  })
  it('keeps unknown or lowercase keywords and priorities in the title', () => {
    expect(one('* todo lower')).toMatchObject({ todo: null, title: 'todo lower' })
    expect(one('* DOING x')).toMatchObject({ todo: null, title: 'DOING x' })
    expect(one('* [#D] x')).toMatchObject({ priority: null, title: '[#D] x' })
  })
  it('reads a bare star as an empty headline, and *bold* as body', () => {
    expect(parseOrg('*').headlines).toHaveLength(1)
    expect(one('*')).toMatchObject({ title: '', depth: 0 })
    const doc = parseOrg('* H\n*bold* text')
    expect(doc.headlines).toHaveLength(1)
    expect(doc.headlines[0].body).toBe('*bold* text')
  })
  it('reads depth jumps as written', () => {
    expect(parseOrg('* a\n*** c').headlines.map((h) => h.depth)).toEqual([0, 2])
  })
})

describe('an Emacs section', () => {
  const emacs = [
    '** TODO Renew :car:',
    '   DEADLINE: <2026-11-27 Thu +1w> SCHEDULED: <2026-11-26 Wed>',
    '   :PROPERTIES:',
    '   :id:       7f3c-emacs',
    '   :Effort:   1:00',
    '   :END:',
    '   :LOGBOOK:',
    '   - State "DONE"       from "TODO"       [2026-11-20 Fri 10:00]',
    '   - Note taken on [2026-11-23 Mon 14:02] \\\\',
    '     Form needs the old plate;',
    '',
    '     asked Cody.',
    '   - Note taken on [2026-11-21 Sat 09:10]',
    '   :END:',
    '   Body, indented as Emacs writes it.',
    '',
    '',
  ].join('\n')

  it('lifts planning, properties and notes; keeps the repeater', () => {
    expect(one(emacs)).toEqual({
      depth: 1, todo: 'TODO', priority: null, title: 'Renew', tags: ['car'],
      scheduled: '2026-11-26 Wed', deadline: '2026-11-27 Thu +1w', closed: null,
      id: '7f3c-emacs', properties: { Effort: '1:00' },
      notes: [
        { at: '[2026-11-23 Mon 14:02]', text: 'Form needs the old plate;\n\nasked Cody.' },
        { at: '[2026-11-21 Sat 09:10]', text: '' },
      ],
      body: ':LOGBOOK:\n   - State "DONE"       from "TODO"       [2026-11-20 Fri 10:00]\n:END:\n   Body, indented as Emacs writes it.',
    })
  })

  it('reads CRLF the same as LF', () => {
    expect(one(emacs.replace(/\n/g, '\r\n'))).toEqual(one(emacs))
  })

  it('reads a logbook before the properties drawer', () => {
    const h = one('* X\n:LOGBOOK:\n- Note taken on [2026-11-21 Sat 09:10] \\\\\n  hi\n:END:\n:PROPERTIES:\n:ID: x\n:END:')
    expect(h).toMatchObject({ id: 'x', notes: [{ at: '[2026-11-21 Sat 09:10]', text: 'hi' }], body: '' })
  })
})

describe('what stays in the body', () => {
  it('a second logbook, other drawers and blocks, verbatim', () => {
    const body = [':LOGBOOK:', 'CLOCK: [2026-11-20 Fri 10:00]--[2026-11-20 Fri 11:00] =>  1:00', ':END:', ':MYDRAWER:', 'x', ':END:', '#+BEGIN_SRC sh', 'echo hi', '#+END_SRC'].join('\n')
    const h = one(`* X\n:PROPERTIES:\n:ID: x\n:END:\n:LOGBOOK:\n- Note taken on [2026-11-21 Sat 09:10] \\\\\n  n\n:END:\n${body}`)
    expect(h.notes).toEqual([{ at: '[2026-11-21 Sat 09:10]', text: 'n' }])
    expect(h.body).toBe(body)
  })
  it('an unclosed drawer, as body', () => {
    expect(one('* X\n:PROPERTIES:\n:ID: x')).toMatchObject({ id: null, body: ':PROPERTIES:\n:ID: x' })
  })
  it('a planning line not directly under the headline', () => {
    expect(one('* X\ntext\nDEADLINE: <2026-11-27 Thu>')).toMatchObject({ deadline: null, body: 'text\nDEADLINE: <2026-11-27 Thu>' })
  })
  it('escaped headline-like lines, unescaped', () => {
    expect(one('* X\n,* item\n,,* two').body).toBe('* item\n,* two')
  })
})

describe('the file around the headlines', () => {
  it('keeps text before the first headline as the preamble', () => {
    expect(parseOrg('\n#+TITLE: Mine\nhello\n\n* A').preamble).toBe('#+TITLE: Mine\nhello')
  })
  it('reads empty input as nothing', () => {
    expect(parseOrg('')).toEqual({ preamble: '', headlines: [], todoStates: null })
  })
})

describe('review cases', () => {
  it('a properties drawer it cannot hold exactly stays in the body, ID still read', () => {
    const drawer = ':PROPERTIES:\n:ID: a\n:k:v\n# comment\n:dup: 1\n:dup: 2\n:END:'
    expect(one(`* X\n${drawer}\nbody`)).toMatchObject({ id: 'a', properties: {}, body: `${drawer}\nbody` })
  })
  it('the first :ID: is the id; a later one in another case is a property', () => {
    expect(one('* X\n:PROPERTIES:\n:ID: a\n:id: other\n:END:')).toMatchObject({ id: 'a', properties: { id: 'other' } })
  })
  it('an :END: inside a note does not close the drawer', () => {
    const h = one('* X\n:LOGBOOK:\n- Note taken on [2026-11-21 Sat 09:10] \\\\\n  a\n  :END:\n  b\n:END:\nB')
    expect(h).toMatchObject({ notes: [{ at: '[2026-11-21 Sat 09:10]', text: 'a\n:END:\nb' }], body: 'B' })
  })
  it("Emacs state changes join the body's leftover drawer instead of stacking a new one", () => {
    const text = [
      '* X', ':LOGBOOK:', '- State "DONE"       from "TODO"       [2026-11-26 Thu 10:00]',
      '- Note taken on [2026-11-21 Sat 09:10] \\\\', '  n', ':END:',
      ':LOGBOOK:', '- State "TODO"       from "DONE"       [2026-11-20 Fri 10:00]', ':END:', 'B',
    ].join('\n')
    expect(one(text).body).toBe(
      ':LOGBOOK:\n- State "DONE"       from "TODO"       [2026-11-26 Thu 10:00]\n- State "TODO"       from "DONE"       [2026-11-20 Fri 10:00]\n:END:\nB',
    )
  })
})
