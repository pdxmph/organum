#!/usr/bin/env node
// Draws Organon's icon: a square of Paper's paper with a three-row outline, a root bullet and bar
// in Paper's heading sepia, then two indented child rows in its ink. The colours come from
// design/themes/paper.json, so the icon follows Paper.
//   node scripts/make-icons.mjs                       the PWA icons, into public/icons/
//   node scripts/make-icons.mjs --apple <organon-apple>  also the iOS and Mac app icon sets there
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Paper's light and dark colours for the icon, as `#rrggbb`. */
export function palettes() {
  const t = JSON.parse(readFileSync(join(root, 'design/themes/paper.json'), 'utf8'))
  const pick = (m) => ({ bg: m.background, ink: m.foreground, accent: m.heading })
  return { light: pick(t.light), dark: pick(t.dark) }
}

const rgb = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))

// The glyph, in fractions of the artwork's side: rows of a bullet and a bar. The root row is the accent.
export const ROWS = [
  { x: 0.2, y: 0.3, to: 0.8, accent: true },
  { x: 0.34, y: 0.5, to: 0.8 },
  { x: 0.34, y: 0.7, to: 0.8 },
]
const BULLET_R = 0.062
const BAR_H = 0.085
const BAR_GAP = 0.13

// `inset` is the fraction of the canvas kept clear around the artwork (the maskable safe zone);
// `bleed` fills the whole canvas with the background regardless;
// `radius` is the corner radius as a fraction of the square's side (0 = full bleed).
export function render(size, { inset, radius, bleed = false, palette }) {
  const BG = rgb(palette.bg)
  const INK = rgb(palette.ink)
  const ACCENT = rgb(palette.accent)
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
  const inRow = (row) => (x, y) => {
    const u = (x - x0) / side
    const v = (y - x0) / side
    return (u - row.x) ** 2 + (v - row.y) ** 2 <= BULLET_R ** 2 || inCapsule(u, v, row.x + BAR_GAP, row.to, row.y, BAR_H)
  }
  const rows = ROWS.map((row) => ({ inside: inRow(row), colour: row.accent ? ACCENT : INK }))
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (size * y + x) << 2
      // paper, then each row's colour over it; transparent outside the square
      const px = [...BG]
      for (const row of rows) {
        const a = coverage(x, y, row.inside)
        if (a) for (let c = 0; c < 3; c++) px[c] = px[c] * (1 - a) + row.colour[c] * a
      }
      for (let c = 0; c < 3; c++) png.data[i + c] = Math.round(px[c])
      png.data[i + 3] = Math.round(255 * coverage(x, y, inSquare))
    }
  }
  return PNG.sync.write(png)
}

// The Mac icon set's files and their pixel sizes (OrganonMac/Assets.xcassets/AppIcon.appiconset).
export const APPLE_MAC = {
  'icon-16.png': 16, 'icon-16@2x.png': 32, 'icon-32.png': 32, 'icon-32@2x.png': 64,
  'icon-128.png': 128, 'icon-128@2x.png': 256, 'icon-256.png': 256, 'icon-256@2x.png': 512,
  'icon-512.png': 512, 'icon-512@2x.png': 1024,
}

function main(argv) {
  const { light, dark } = palettes()
  const write = (dir, name, png) => {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, name), png)
    console.log('wrote', join(dir, name))
  }
  const pwa = join(root, 'public/icons')
  const files = {
    'icon-192.png': [192, { inset: 0, radius: 0.22, palette: light }],
    'icon-512.png': [512, { inset: 0, radius: 0.22, palette: light }],
    // Maskable: full-bleed background, content inside the central safe zone.
    'icon-512-maskable.png': [512, { inset: 0.1, radius: 0, bleed: true, palette: light }],
    // iOS rounds the corners itself and renders transparency as black: full bleed. Its dark and tinted
    // home-screen modes darken the icon and keep only light pixels as the glyph, so this one is dark Paper.
    'apple-touch-icon.png': [180, { inset: 0, radius: 0, bleed: true, palette: dark }],
  }
  for (const [name, [size, opts]] of Object.entries(files)) write(pwa, name, render(size, opts))

  const at = argv.indexOf('--apple')
  if (at < 0) return
  const apple = resolve(argv[at + 1] ?? '')
  // The App Store wants the iOS icon opaque and square; iOS and macOS frame it themselves.
  const full = (size) => render(size, { inset: 0, radius: 0, bleed: true, palette: light })
  write(join(apple, 'Organon/Assets.xcassets/AppIcon.appiconset'), 'icon-1024.png', full(1024))
  const mac = join(apple, 'OrganonMac/Assets.xcassets/AppIcon.appiconset')
  for (const [name, size] of Object.entries(APPLE_MAC)) write(mac, name, full(size))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
