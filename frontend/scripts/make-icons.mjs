#!/usr/bin/env node
// Regenerates the PWA icons into public/icons/. Run: node scripts/make-icons.mjs
// A rounded square of the app's paper with a three-row outline in its ink: a
// root bullet and bar, then two indented child rows.
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PNG } from 'pngjs'

const PAPER = { bg: [0xfa, 0xf6, 0xef], ink: [0x20, 0x21, 0x22] } // --color-background / --color-foreground (light)
const NIGHT = { bg: [0x20, 0x21, 0x22], ink: [0xec, 0xe8, 0xe0] } // the same in dark
const out = resolve(import.meta.dirname, '../public/icons')
mkdirSync(out, { recursive: true })

// The glyph, in fractions of the artwork's side: rows of a bullet and a bar.
const ROWS = [
  { x: 0.2, y: 0.3, to: 0.8 },
  { x: 0.34, y: 0.5, to: 0.8 },
  { x: 0.34, y: 0.7, to: 0.8 },
]
const BULLET_R = 0.062
const BAR_H = 0.085
const BAR_GAP = 0.13

// `inset` is the fraction of the canvas kept clear around the artwork (the maskable safe zone);
// `bleed` fills the whole canvas with the background regardless;
// `radius` is the corner radius as a fraction of the square's side (0 = full bleed).
function render(size, { inset, radius, bleed = false, palette = PAPER }) {
  const { bg: BG, ink: INK } = palette
  const png = new PNG({ width: size, height: size })
  const side = size * (1 - 2 * inset)
  const x0 = size * inset
  const r = side * radius
  const coverage = (px, py, inside) => {
    // 4x4 supersampling for antialiased edges
    let n = 0
    for (let sy = 0; sy < 4; sy++)
      for (let sx = 0; sx < 4; sx++) if (inside(px + (sx + 0.5) / 4, py + (sy + 0.5) / 4)) n++
    return n / 16
  }
  const inSquare = (x, y) => {
    if (bleed) return true
    if (x < x0 || x > x0 + side || y < x0 || y > x0 + side) return false
    const cx = Math.min(Math.max(x, x0 + r), x0 + side - r)
    const cy = Math.min(Math.max(y, x0 + r), x0 + side - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
  }
  // A capsule from (ax, y) to (bx, y) of height h: a segment with round ends.
  const inCapsule = (x, y, ax, bx, cy, h) => {
    const cx = Math.min(Math.max(x, ax), bx)
    return (x - cx) ** 2 + (y - cy) ** 2 <= (h / 2) ** 2
  }
  const inGlyph = (x, y) => {
    const u = (x - x0) / side
    const v = (y - x0) / side
    for (const row of ROWS) {
      if ((u - row.x) ** 2 + (v - row.y) ** 2 <= BULLET_R ** 2) return true
      if (inCapsule(u, v, row.x + BAR_GAP, row.to, row.y, BAR_H)) return true
    }
    return false
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sq = coverage(x, y, inSquare)
      const ink = coverage(x, y, inGlyph)
      const i = (size * y + x) << 2
      // paper square, then the ink over it; transparent outside the square
      for (let c = 0; c < 3; c++) png.data[i + c] = Math.round(BG[c] * (1 - ink) + INK[c] * ink)
      png.data[i + 3] = Math.round(255 * sq)
    }
  }
  return PNG.sync.write(png)
}

const files = {
  'icon-192.png': [192, { inset: 0, radius: 0.22 }],
  'icon-512.png': [512, { inset: 0, radius: 0.22 }],
  // Maskable: full-bleed background, content inside the central safe zone.
  'icon-512-maskable.png': [512, { inset: 0.1, radius: 0, bleed: true }],
  // iOS rounds the corners itself and renders transparency as black: full bleed. Its dark and tinted
  // home-screen modes darken the icon and keep only light pixels as the glyph, so this one is ink on night.
  'apple-touch-icon.png': [180, { inset: 0, radius: 0, bleed: true, palette: NIGHT }],
}
for (const [name, [size, opts]] of Object.entries(files)) {
  writeFileSync(resolve(out, name), render(size, opts))
  console.log('wrote', name)
}
