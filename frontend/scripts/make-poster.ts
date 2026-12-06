#!/usr/bin/env tsx
// Renders the link-preview posters (og:image) into public/og/: one per build variant (issue #17)
// and one per static page, such as /apps/ in Paper (issue #81).
// Run: npm run poster. Needs Playwright's Chromium (npx playwright install chromium).
// The words come from src/share/og.ts; the layout is scripts/poster.html.
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'
import { POSTER, posters } from '../src/share/og.ts'

const root = resolve(import.meta.dirname, '..')
const template = pathToFileURL(resolve(root, 'scripts/poster.html')).href
mkdirSync(resolve(root, 'public/og'), { recursive: true })

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: POSTER, deviceScaleFactor: 1 })
for (const { file, share: s, host, theme } of posters()) {
  await page.goto(template)
  await page.evaluate(
    ({ s, host, theme }) => {
      document.body.classList.toggle('paper', theme === 'paper')
      document.getElementById('name')!.textContent = s.name
      document.getElementById('tagline')!.textContent = s.tagline
      document.getElementById('points')!.replaceChildren(
        ...s.points.map((p) => Object.assign(document.createElement('li'), { textContent: p })),
      )
      document.getElementById('host')!.textContent = host
    },
    { s, host, theme },
  )
  await page.evaluate(() => document.fonts.ready)
  const out = resolve(root, 'public' + file)
  await page.screenshot({ path: out, clip: { x: 0, y: 0, ...POSTER } })
  console.log(`make-poster: ${out}`)
}
await browser.close()
