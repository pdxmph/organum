#!/usr/bin/env tsx
// Renders the link-preview posters (og:image) into public/og/, one per variant (issue #17).
// Run: npm run poster. Needs Playwright's Chromium (npx playwright install chromium).
// The words come from src/share/og.ts; the layout is scripts/poster.html.
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'
import { POSTER, SHARES, posterPath, type Variant } from '../src/share/og.ts'

const root = resolve(import.meta.dirname, '..')
const template = pathToFileURL(resolve(root, 'scripts/poster.html')).href
mkdirSync(resolve(root, 'public/og'), { recursive: true })

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: POSTER, deviceScaleFactor: 1 })
for (const variant of Object.keys(SHARES) as Variant[]) {
  const s = SHARES[variant]
  await page.goto(template)
  await page.evaluate((s) => {
    document.getElementById('name')!.textContent = s.name
    document.getElementById('tagline')!.textContent = s.tagline
    document.getElementById('points')!.replaceChildren(
      ...s.points.map((p) => Object.assign(document.createElement('li'), { textContent: p })),
    )
    document.getElementById('host')!.textContent = new URL(s.origin).host
  }, s)
  await page.evaluate(() => document.fonts.ready)
  const out = resolve(root, 'public' + posterPath(variant))
  await page.screenshot({ path: out, clip: { x: 0, y: 0, ...POSTER } })
  console.log(`make-poster: ${out}`)
}
await browser.close()
