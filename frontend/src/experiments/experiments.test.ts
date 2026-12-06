import { afterEach, describe, expect, it, vi } from 'vitest'
import { createExperiments, type Experiment } from './experiments'

const REGISTRY = [
  { id: 'a', title: 'A', summary: 'Tried.', status: 'trying', data: 'none', spec: 'docs/experiments/a.md' },
  { id: 'b', title: 'B', summary: 'Done.', status: 'graduated', data: 'org', spec: 'docs/experiments/b.md' },
  { id: 'c', title: 'C', summary: 'Gone.', status: 'dropped', data: 'none', spec: 'docs/experiments/c.md' },
] as const satisfies readonly Experiment[]

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('experiments', () => {
  it('on organon, only graduated experiments are on', () => {
    const x = createExperiments(REGISTRY, 'organon')
    expect(x.isOn('a')).toBe(false)
    expect(x.isOn('b')).toBe(true)
    expect(x.isOn('c')).toBe(false)
  })

  it('on organum, trying and graduated are on; dropped is off', () => {
    const x = createExperiments(REGISTRY, 'organum')
    expect(x.isOn('a')).toBe(true)
    expect(x.isOn('b')).toBe(true)
    expect(x.isOn('c')).toBe(false)
  })

  it('on organum, a trying experiment can be switched off and back, and the switch is kept', () => {
    const x = createExperiments(REGISTRY, 'organum')
    x.set('a', false)
    expect(x.isOn('a')).toBe(false)
    expect(createExperiments(REGISTRY, 'organum').isOn('a')).toBe(false)
    x.set('a', true)
    expect(createExperiments(REGISTRY, 'organum').isOn('a')).toBe(true)
  })

  it('a switch kept on the device never turns anything on for organon, nor off once graduated', () => {
    localStorage.setItem('organon:experiments', JSON.stringify({ a: true, b: false }))
    const x = createExperiments(REGISTRY, 'organon')
    expect(x.isOn('a')).toBe(false)
    expect(x.isOn('b')).toBe(true)
  })

  it('lists what organum is trying, for Settings', () => {
    expect(createExperiments(REGISTRY, 'organum').trying().map((e) => e.id)).toEqual(['a'])
    expect(createExperiments(REGISTRY, 'organon').trying()).toEqual([])
  })

  it('tells subscribers when a switch changes', () => {
    const x = createExperiments(REGISTRY, 'organum')
    const seen = vi.fn()
    const off = x.subscribe(seen)
    x.set('a', false)
    expect(seen).toHaveBeenCalledTimes(1)
    off()
    x.set('a', true)
    expect(seen).toHaveBeenCalledTimes(1)
  })

  it('storage that throws or holds junk means the defaults', () => {
    localStorage.setItem('organon:experiments', 'not json')
    expect(createExperiments(REGISTRY, 'organum').isOn('a')).toBe(true)
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const x = createExperiments(REGISTRY, 'organum')
    expect(x.isOn('a')).toBe(true)
    x.set('a', false)
    expect(x.isOn('a')).toBe(false)
  })
})
