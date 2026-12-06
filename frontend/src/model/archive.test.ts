import { describe, expect, it } from 'vitest'
import { runCommand, type Command } from './commands'
import { archiveOrigin, archiveTarget, isArchived, restoreLabel } from './archive'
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
    const [mw] = t.children(target.id)
    const [mp] = t.children(mw.id)
    expect([mw.title, mp.title]).toEqual(['Work', 'Project'])
    expect(mw.properties).toEqual({ ORGANON_ARCHIVE_MIRROR: 'w' })
    expect(t.effectiveParent('t')).toBe(mp.id)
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
    expect(t.isLive(mw.id)).toBe(false)
  })

  it('uses the existing target, at the end', () => {
    const t = sample()
    run(t, { type: 'setArchiveStructure', keep: false })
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

describe('archiveSubtree keeping the structure (issue #84)', () => {
  const tree = () =>
    build([
      { id: 'w', rank: 'a', title: 'Work' },
      { id: 'p', parent_id: 'w', rank: 'a', title: 'Project' },
      { id: 't1', parent_id: 'p', rank: 'a', title: 'One' },
      { id: 't2', parent_id: 'p', rank: 'b', title: 'Two' },
      { id: 'q', parent_id: 'w', rank: 'b', title: 'Other' },
      { id: 't3', parent_id: 'q', rank: 'a', title: 'Three' },
      { id: 'h', rank: 'b', title: 'Home' },
    ])
  const titles = (t: Tree, id: string | null): unknown =>
    t.children(id).map((c) => (t.children(c.id).length ? { [c.title]: titles(t, c.id) } : c.title))

  it('reuses mirror headings and adds siblings beside them', () => {
    const t = tree()
    run(t, { type: 'archiveSubtree', id: 't1' })
    run(t, { type: 'archiveSubtree', id: 't2' })
    run(t, { type: 'archiveSubtree', id: 't3' })
    run(t, { type: 'archiveSubtree', id: 'h' })
    const target = archiveTarget(t)!
    expect(titles(t, target.id)).toEqual([{ Work: [{ Project: ['One', 'Two'] }, { Other: ['Three'] }] }, 'Home'])
  })

  it('matches a renamed ancestor by id, and an unknown one by title among mirrors only', () => {
    const t = tree()
    run(t, { type: 'archiveSubtree', id: 't1' })
    t.applyOp({ op_id: 'r', device_id: 'd', node_id: 'p', kind: 'set', field: 'title', value: 'Renamed', ts: (clock += 1000) })
    run(t, { type: 'archiveSubtree', id: 't2' })
    expect(titles(t, archiveTarget(t)!.id)).toEqual([{ Work: [{ Project: ['One', 'Two'] }] }])
  })

  it('leaves out the ancestors the target sits under', () => {
    const t = tree()
    run(t, { type: 'setArchiveTarget', id: 'q' })
    run(t, { type: 'archiveSubtree', id: 't1' })
    expect(titles(t, 'q')).toEqual(['Three', { Project: ['One'] }])
  })

  it('refuses a mirror heading and rows already inside the target', () => {
    const t = tree()
    run(t, { type: 'archiveSubtree', id: 't1' })
    const [mw] = t.children(archiveTarget(t)!.id)
    expect(run(t, { type: 'archiveSubtree', id: mw.id })).toBeNull()
    expect(run(t, { type: 'archiveOrRestore', id: mw.id })).toBeNull()
  })

  it('restore removes the mirrors it leaves empty, and only those', () => {
    const t = tree()
    run(t, { type: 'archiveSubtree', id: 't1' })
    run(t, { type: 'archiveSubtree', id: 't3' })
    const target = archiveTarget(t)!
    const r = run(t, { type: 'unarchive', id: 't1' })!
    expect(t.effectiveParent('t1')).toBe('p')
    expect(titles(t, target.id)).toEqual([{ Work: [{ Other: ['Three'] }] }])
    undo(t, r)
    expect(titles(t, target.id)).toEqual([{ Work: [{ Project: ['One'] }, { Other: ['Three'] }] }])
    run(t, { type: 'unarchive', id: 't1' })
    run(t, { type: 'unarchive', id: 't3' })
    expect(t.children(target.id)).toEqual([])
    expect(t.isLive(target.id)).toBe(true)
  })

  it('keeps a mirror someone wrote in', () => {
    const t = tree()
    run(t, { type: 'archiveSubtree', id: 't1' })
    const [mw] = t.children(archiveTarget(t)!.id)
    t.applyOp({ op_id: 'b', device_id: 'd', node_id: mw.id, kind: 'set', field: 'body', value: 'kept', ts: (clock += 1000) })
    run(t, { type: 'unarchive', id: 't1' })
    expect(titles(t, archiveTarget(t)!.id)).toEqual(['Work'])
  })
})

describe('setArchiveStructure', () => {
  it('stores flat on the target, making it if needed, and moves with the target', () => {
    const t = sample()
    expect(run(t, { type: 'setArchiveStructure', keep: true })).toBeNull()
    run(t, { type: 'setArchiveStructure', keep: false })
    expect(archiveTarget(t)!.properties).toEqual({ ORGANON_ARCHIVE: 'target', ORGANON_ARCHIVE_STRUCTURE: 'flat' })
    expect(run(t, { type: 'setArchiveStructure', keep: false })).toBeNull()
    run(t, { type: 'setArchiveTarget', id: 'h' })
    expect(t.nodes.get('h')!.properties).toEqual({ ORGANON_ARCHIVE: 'target', ORGANON_ARCHIVE_STRUCTURE: 'flat' })
    run(t, { type: 'archiveSubtree', id: 't' })
    expect(t.effectiveParent('t')).toBe('h')
    run(t, { type: 'setArchiveStructure', keep: true })
    expect(t.nodes.get('h')!.properties).toEqual({ ORGANON_ARCHIVE: 'target' })
  })
})

describe('archiveOrigin and restoreLabel (issue #84)', () => {
  const node = (properties: Record<string, string>) => newNode({ id: 'x', properties })
  it('says where it came from and when', () => {
    expect(archiveOrigin(node({}))).toBeNull()
    expect(archiveOrigin(node({ ARCHIVE_TIME: '2026-12-01 Tue 14:03', ARCHIVE_OLPATH: 'Work/Project' }), 2026)).toBe('From Work › Project · archived 1 Dec')
    expect(archiveOrigin(node({ ARCHIVE_TIME: '2025-03-09 Sun 09:00' }), 2026)).toBe('Archived 9 Mar 2025')
    expect(archiveOrigin(node({ ARCHIVE_TIME: '2026-12-01 Tue 14:03', ARCHIVE_FILE: '/x/work.org', ARCHIVE_OLPATH: 'A' }), 2026)).toBe('From work.org › A · archived 1 Dec')
    expect(archiveOrigin(node({ ARCHIVE_TIME: 'junk' }), 2026)).toBe('Archived')
  })

  it('names where a restore lands', () => {
    const t = sample()
    run(t, { type: 'archiveSubtree', id: 't' })
    expect(restoreLabel(t, t.nodes.get('t')!)).toBe('Restore to Work › Project')
    run(t, { type: 'archiveSubtree', id: 'h' })
    expect(restoreLabel(t, t.nodes.get('h')!)).toBe('Restore to the top level')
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
