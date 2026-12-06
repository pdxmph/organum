#!/usr/bin/env node
// Runs after the app build and the SW build: lists the built shell in dist/sw-manifest.json,
// which the service worker precaches on install.
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

// The output folder: dist, or the one given (dist-organum for the organum build).
const dist = resolve(import.meta.dirname, '..', process.argv[2] ?? 'dist')

for (const required of ['sw.js', 'index.html']) {
  if (!existsSync(join(dist, required))) {
    console.error(`post-build: ${dist}/${required} missing`)
    process.exit(1)
  }
}

const SKIP = new Set(['sw.js', 'sw-manifest.json', 'index.html'])
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    return statSync(full).isDirectory() ? walk(full) : [full]
  })
}

const urls = [
  '/', // index.html, served at the root
  ...walk(dist)
    .map((f) => '/' + relative(dist, f).split('\\').join('/'))
    .filter((u) => !SKIP.has(u.slice(1)))
    // The link-preview posters (for crawlers) and the apps page aren't the app: don't precache them.
    .filter((u) => !u.startsWith('/og/') && !u.startsWith('/apps/'))
    .sort(),
]
writeFileSync(join(dist, 'sw-manifest.json'), JSON.stringify(urls, null, 2) + '\n')
console.log(`post-build: sw-manifest.json lists ${urls.length} files`)
