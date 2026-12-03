// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { palettes, render, ROWS, APPLE_MAC } from './make-icons.mjs'

const hex = (s: string) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))
const pixel = (png: PNG, u: number, v: number) => {
  const x = Math.round(u * png.width)
  const y = Math.round(v * png.height)
  const i = (png.width * y + x) << 2
  return [png.data[i], png.data[i + 1], png.data[i + 2], png.data[i + 3]]
}
// The middle of a row's bar, away from antialiased edges.
const barMid = (row: { x: number; y: number; to: number }) => [(row.x + 0.13 + row.to) / 2, row.y] as const

describe('make-icons', () => {
  const { light, dark } = palettes()

  it('takes its colours from Paper', () => {
    expect(light).toEqual({ bg: '#f7f2e8', ink: '#24201b', accent: '#8a4b2f' })
    expect(dark).toEqual({ bg: '#1d1915', ink: '#ece3d3', accent: '#d9a27e' })
  })

  it('draws the root row in the accent and the child rows in ink, on paper', () => {
    const png = PNG.sync.read(render(256, { inset: 0, radius: 0, bleed: true, palette: light }))
    expect(pixel(png, 0.05, 0.05)).toEqual([...hex(light.bg), 255])
    expect(pixel(png, ...barMid(ROWS[0]))).toEqual([...hex(light.accent), 255])
    expect(pixel(png, ROWS[0].x, ROWS[0].y)).toEqual([...hex(light.accent), 255])
    expect(pixel(png, ...barMid(ROWS[1]))).toEqual([...hex(light.ink), 255])
    expect(pixel(png, ...barMid(ROWS[2]))).toEqual([...hex(light.ink), 255])
  })

  it('uses the dark accent in the dark palette', () => {
    const png = PNG.sync.read(render(128, { inset: 0, radius: 0, bleed: true, palette: dark }))
    expect(pixel(png, ...barMid(ROWS[0]))).toEqual([...hex(dark.accent), 255])
    expect(pixel(png, ...barMid(ROWS[1]))).toEqual([...hex(dark.ink), 255])
  })

  it('lists every size the Mac icon set names', () => {
    expect(Object.keys(APPLE_MAC)).toHaveLength(10)
    expect(APPLE_MAC['icon-512@2x.png']).toBe(1024)
    expect(APPLE_MAC['icon-16.png']).toBe(16)
  })
})
