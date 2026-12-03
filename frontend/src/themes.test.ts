import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a plain .mjs script, no types
import { css, paper, swift } from '../scripts/gen-themes.mjs'

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

describe('Paper (design/themes/paper.json)', () => {
  it('src/themes.css is generated from it: run `npm run gen:themes` after a change', () => {
    expect(readFileSync(resolve(__dirname, 'themes.css'), 'utf8')).toBe(css())
  })

  it('light and dark set the same tokens', () => {
    const t = paper()
    expect(Object.keys(t.dark).sort()).toEqual(Object.keys(t.light).sort())
  })

  it('text tokens clear 4.5:1 on the paper and on a chip, in both modes', () => {
    const t = paper()
    for (const mode of ['light', 'dark'] as const) {
      const p = t[mode] as Record<string, string>
      for (const k of ['foreground', 'muted', 'todo', 'next', 'waiting', 'done', 'scheduled', 'deadline', 'link', 'heading', 'priority-a']) {
        expect(contrast(p[k], p.background), `${mode} ${k} on paper`).toBeGreaterThanOrEqual(4.5)
      }
      for (const k of ['todo', 'next', 'waiting', 'done']) {
        expect(contrast(p[k], p[`${k}-fill`]), `${mode} ${k} on its chip`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('emits Swift tokens as 0xRRGGBB, transparent as nil', () => {
    const out = swift()
    expect(out).toContain('struct Tokens: Equatable, Sendable')
    expect(out).toContain('let todoFill: UInt32\n')
    expect(out).toContain('let chipBorder: UInt32?')
    expect(out).toMatch(/static let light = Tokens\(\n {8}background: 0xF7F2E8,/)
    expect(out).toMatch(/static let dark = Tokens\(\n {8}background: 0x1D1915,/)
    expect(out).toContain('chipBorder: nil')
    expect(out).not.toContain('Color')
  })
})
