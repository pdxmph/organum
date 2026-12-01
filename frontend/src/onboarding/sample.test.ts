import { describe, expect, it } from 'vitest'
import { Store } from '@/store/store'
import { parseOrg } from '@/model/orgParse'
import { SAMPLE_TITLE, addSample, sampleOrg } from './sample'

describe('the sample outline (issue #10)', () => {
  it('is one top-level heading with dates relative to today', () => {
    const text = sampleOrg('2026-11-29')
    expect(text).not.toContain('{{')
    const doc = parseOrg(text)
    expect(doc.headlines.filter((h) => h.depth === 0).map((h) => h.title)).toEqual([SAMPLE_TITLE])
    expect(doc.headlines.some((h) => h.scheduled?.startsWith('2026-11-29'))).toBe(true)
    expect(doc.headlines.some((h) => h.deadline?.startsWith('2026-12-01'))).toBe(true)
    expect(doc.headlines.some((h) => h.todo === 'TODO' && h.priority === 'A')).toBe(true)
    expect(doc.headlines.some((h) => h.tags.length > 0)).toBe(true)
    expect(doc.headlines.some((h) => /- \[ \]/.test(h.body))).toBe(true)
  })

  it('says Alt for Opt off Apple keyboards (issue #33)', () => {
    expect(sampleOrg('2026-11-29', false)).not.toMatch(/\bOpt\b/)
    expect(sampleOrg('2026-11-29', false)).toContain('Alt+Enter zooms')
    expect(sampleOrg('2026-11-29', true)).toContain('Opt+Enter zooms')
  })

  it('imports under one heading as one undo step, beside what is there', async () => {
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'Mine' })
    const id = addSample(store, '2026-11-29')
    expect(id).not.toBeNull()
    const roots = store.tree.children(null).map((n) => n.title)
    expect(roots).toEqual(['Mine', SAMPLE_TITLE])
    expect(store.tree.nodes.get(id!)!.title).toBe(SAMPLE_TITLE)
    expect(store.tree.children(id!).length).toBeGreaterThan(3)
    store.undo()
    expect(store.tree.children(null).map((n) => n.title)).toEqual(['Mine'])
  })
})
