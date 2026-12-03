import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script, no types
import { css, spec, swift } from '../scripts/gen-type.mjs'

describe('the type spec (design/type.json)', () => {
  it('src/type.css is generated from it: run `npm run gen:type` after a change', () => {
    expect(readFileSync(resolve(__dirname, 'type.css'), 'utf8')).toBe(css())
  })

  it('every size names a family the spec defines', () => {
    const t = spec()
    for (const s of Object.values(t.sizes) as Array<{ family: string }>) expect(Object.keys(t.families)).toContain(s.family)
  })

  it('index.css imports it and no longer hard-codes the reading or mono stacks', () => {
    const index = readFileSync(resolve(__dirname, 'index.css'), 'utf8')
    expect(index).toContain('@import "./type.css"')
    expect(index).not.toMatch(/font-family: "iA Writer Quattro"/)
    expect(index).not.toMatch(/font-family: ui-monospace/)
  })

  it('emits a Swift OrganonType with a case per size', () => {
    const out = swift()
    for (const k of Object.keys(spec().sizes)) expect(out).toContain(`case ${k}`)
  })

  it('gives Swift the ratios, the weights and the chip\'s capitals', () => {
    const out = swift()
    expect(out).toContain('case .title: 1.563')
    expect(out).toContain('case .chip: 0.68')
    expect(out).toContain('case .chip: true')
    expect(out).toContain('static let headingWeight: Font.Weight = .semibold')
    expect(out).toContain('static let chipWeight: Font.Weight = .semibold')
  })
})
