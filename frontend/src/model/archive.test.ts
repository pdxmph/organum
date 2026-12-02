import { describe, expect, it } from 'vitest'
import { runCommand, type Command } from './commands'
import { archiveTarget, isArchived } from './archive'
import { agendaSections, openGroups, tagGroups } from './agenda'
import { Tree } from './tree'
import { newNode, type Node } from './types'

const TS = Date.UTC(2026, 11, 1, 22, 3)

let n = 0
let clock = TS
/** A fresh context per command, with ids and times that keep rising, as on a device. */
function ctx() {
  const now = (clock += 1000)
  return { deviceId: 'dev', zoomId: null, now: () => now, newId: () => `id${String(++n).padStart(4, '0')}`, timeZone: 'America/Los_Angeles' }
}

function build(rows: Array<Partial<Node> & { id: string }>): Tree {
  const t = new Tree()
  rows.forEach((r, i) => t.applyOp({ op_id: `seed${i}`, device_id: 'seed', node_id: r.id, kind: 'create', value: newNode(r), ts: 1 }))
  return t
}

function run(t: Tree, cmd: Command) {
  const r = runCommand(t, cmd, ctx())
  if (r) for (const op of r.ops) t.applyOp(op)
  return r
}

function undo(t: Tree, r: NonNullable<ReturnType<typeof run>>) {
  const ts = (clock += 1000)
  for (const op of r.inverse) t.applyOp({ ...op, op_id: `u${++n}`, ts })
}

const sample = () =>
  build([
    { id: 'w', rank: 'a', title: 'Work' },
    { id: 'p', parent_id: 'w', rank: 'a', title: 'Project' },
    { id: 't', parent_id: 'p', rank: 'a', title: 'Ship it', todo: 'DONE', scheduled: '<2026-12-01 Tue>' },
    { id: 'tc', parent_id: 't', rank: 'a', title: 'child' },
    { id: 'h', rank: 'b', title: 'Home' },
  ])

describe('archiveSubtree', () => {
  it('creates the Archive heading on first use and files the subtree under it, stamped', () => {
    const t = sample()
    const r = run(t, { type: 'archiveSubtree', id: 't' })!
    const target = archiveTarget(t)!
    expect(target.title).toBe('Archive')
    expect(target.parent_id).toBeNull()
    expect(target.tags).toEqual(['ARCHIVE'])
    expect(target.properties).toEqual({ ORGANON_ARCHIVE: 'target' })
    const n = t.nodes.get('t')!
    expect(t.effectiveParent('t')).toBe(target.id)
    expect(n.collapsed).toBe(true)
    expect(n.properties).toEqual({
      ARCHIVE_TIME: expect.stringMatching(/^2026-12-01 Tue 14:0\d$/),
      ARCHIVE_OLPATH: 'Work/Project',
      ARCHIVE_CATEGORY: 'Work',
      ARCHIVE_TODO: 'DONE',
      ARCHIVE_PARENT: 'p',
    })
    expect(t.effectiveParent('tc')).toBe('t')
    expect(isArchived(t, 'tc')).toBe(true)
    undo(t, r)
    expect(t.effectiveParent('t')).toBe('p')
    expect(t.nodes.get('t')!.properties).toEqual({})
    expect(t.isLive(target.id)).toBe(false)
  })

  it('uses the existing target, at the end', () => {
    const t = sample()
    run(t, { type: 'archiveSubtree', id: 't' })
    run(t, { type: 'archiveSubtree', id: 'h' })
    const target = archiveTarget(t)!
    expect(t.children(target.id).map((n) => n.id)).toEqual(['t', 'h'])
    expect(t.nodes.get('h')!.properties).toEqual({ ARCHIVE_TIME: expect.stringMatching(/^2026-12-01 Tue 14:0\d$/) })
  })

  it('refuses the target, an ancestor of the target and an already-archived node', () => {
    const t = sample()
    run(t, { type: 'setArchiveTarget', id: 'p' })
    expect(run(t, { type: 'archiveSubtree', id: 'p' })).toBeNull()
    expect(run(t, { type: 'archiveSubtree', id: 'w' })).toBeNull()
    expect(run(t, { type: 'archiveSubtree', id: 'h' })).not.toBeNull()
    expect(run(t, { type: 'archiveSubtree', id: 'h' })).toBeNull()
  })
})

describe('unarchive', () => {
  it('puts it back under its old parent and clears the properties', () => {
    const t = sample()
    run(t, { type: 'archiveSubtree', id: 't' })
    t.applyOp({ op_id: 'x', device_id: 'd', node_id: 't', kind: 'set', field: 'properties', value: { ...t.nodes.get('t')!.properties, KEEP: '1' }, ts: (clock += 1000) })
    const r = run(t, { type: 'unarchive', id: 't' })!
    expect(r).not.toBeNull()
    expect(t.effectiveParent('t')).toBe('p')
    expect(t.nodes.get('t')!.properties).toEqual({ KEEP: '1' })
    expect(isArchived(t, 't')).toBe(false)
  })

  it('falls back to the outline path, then the top level', () => {
    const t = sample()
    run(t, { type: 'archiveSubtree', id: 't' })
    t.applyOp({ op_id: 'x', device_id: 'd', node_id: 't', kind: 'set', field: 'properties', value: { ...t.nodes.get('t')!.properties, ARCHIVE_PARENT: 'gone' }, ts: (clock += 1000) })
    run(t, { type: 'unarchive', id: 't' })
    expect(t.effectiveParent('t')).toBe('p')

    run(t, { type: 'archiveSubtree', id: 't' })
    t.applyOp({ op_id: 'y', device_id: 'd', node_id: 't', kind: 'set', field: 'properties', value: { ARCHIVE_TIME: 'x', ARCHIVE_OLPATH: 'Nope/Not' }, ts: (clock += 1000) })
    run(t, { type: 'unarchive', id: 't' })
    expect(t.effectiveParent('t')).toBeNull()
  })

  it('removes an in-place ARCHIVE tag; does nothing on a plain node', () => {
    const t = sample()
    run(t, { type: 'toggleArchiveTag', id: 'h' })
    expect(t.nodes.get('h')!.tags).toEqual(['ARCHIVE'])
    run(t, { type: 'unarchive', id: 'h' })
    expect(t.nodes.get('h')!.tags).toEqual([])
    expect(run(t, { type: 'unarchive', id: 'h' })).toBeNull()
  })
})

describe('archiveOrRestore', () => {
  it('archives a live node and dearchives an archived one', () => {
    const t = sample()
    run(t, { type: 'archiveOrRestore', id: 't' })
    expect(isArchived(t, 't')).toBe(true)
    run(t, { type: 'archiveOrRestore', id: 't' })
    expect(t.effectiveParent('t')).toBe('p')
  })
})

describe('toggleArchiveTag', () => {
  it('adds the tag and folds; removes it', () => {
    const t = sample()
    run(t, { type: 'toggleArchiveTag', id: 'p' })
    expect(t.nodes.get('p')!.tags).toEqual(['ARCHIVE'])
    expect(t.nodes.get('p')!.collapsed).toBe(true)
    expect(isArchived(t, 'tc')).toBe(true)
    run(t, { type: 'toggleArchiveTag', id: 'p' })
    expect(t.nodes.get('p')!.tags).toEqual([])
  })
})

describe('setArchiveTarget', () => {
  it('moves the property and tags the new target', () => {
    const t = sample()
    run(t, { type: 'archiveSubtree', id: 'h' })
    const old = archiveTarget(t)!
    run(t, { type: 'setArchiveTarget', id: 'w' })
    expect(archiveTarget(t)!.id).toBe('w')
    expect(t.nodes.get('w')!.tags).toEqual(['ARCHIVE'])
    expect(t.nodes.get(old.id)!.properties).toEqual({})
    expect(run(t, { type: 'setArchiveTarget', id: 'w' })).toBeNull()
  })

  it('with two targets, the first in outline order wins', () => {
    const t = build([
      { id: 'a', rank: 'a', title: 'A' },
      { id: 'b', rank: 'b', title: 'B', properties: { ORGANON_ARCHIVE: 'target' } },
      { id: 'a1', parent_id: 'a', rank: 'a', title: 'A1', properties: { ORGANON_ARCHIVE: 'target' } },
    ])
    expect(archiveTarget(t)!.id).toBe('a1')
  })
})

describe('views skip archived trees', () => {
  it('agenda, open and tag pages leave archived nodes out; /tag/ARCHIVE keeps them', () => {
    const t = sample()
    t.applyOp({ op_id: 'x', device_id: 'd', node_id: 't', kind: 'set', field: 'todo', value: 'TODO', ts: 5 })
    t.applyOp({ op_id: 'y', device_id: 'd', node_id: 't', kind: 'set', field: 'tags', value: ['x'], ts: 5 })
    const has = () => agendaSections(t, '2026-12-01').some((s) => s.items.some((i) => i.node.id === 't'))
    expect(has()).toBe(true)
    expect(openGroups(t).length).toBe(1)
    run(t, { type: 'toggleArchiveTag', id: 'w' })
    expect(has()).toBe(false)
    expect(openGroups(t)).toEqual([])
    expect(tagGroups(t, 'x')).toEqual([])
    expect(tagGroups(t, 'ARCHIVE').map((g) => g.head.id)).toEqual(['w'])
  })
})
