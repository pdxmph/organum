#!/usr/bin/env node
// Generates src/themes.css from design/themes/*.json (today Paper, the house theme, which follows the system's
// light and dark), and with --swift <file> the Apple apps' OrganonPaper.swift. The fixed themes are still
// hand-written in index.css; each can move to a JSON file here when the Apple apps need its values too.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
export const paper = () => JSON.parse(readFileSync(join(root, 'design/themes/paper.json'), 'utf8'))

const block = (sel, tokens, indent = '') =>
  [`${indent}${sel} {`, ...Object.entries(tokens).map(([k, v]) => `${indent}  --color-${k}: ${v};`), `${indent}}`]

export function css(t = paper()) {
  return [
    '/* Generated from design/themes/paper.json by scripts/gen-themes.mjs; do not edit. */',
    '/* Paper: :root, light by default and dark with the system. Fixed themes in index.css override it. */',
    ':root {',
    '  color-scheme: light dark;',
    '}',
    '',
    ...block(':root', t.light),
    '',
    '@media (prefers-color-scheme: dark) {',
    ...block(':root', t.dark, '  '),
    '}',
    '',
  ].join('\n')
}

const camel = (k) => k.replace(/-(\w)/g, (_, c) => c.toUpperCase())
// 0xRRGGBB, as the apps' Palette.Tokens hold their colours; `transparent` is no colour (nil).
const hex = (v) => (v === 'transparent' ? 'nil' : `0x${v.slice(1).toUpperCase()}`)

// The apps build every theme from 0xRRGGBB pairs (Theme.swift's Palette.Tokens): the light and dark
// dynamic colours and the contrast tests both need the numbers, so the Swift side gets hex, under the
// JSON's own token names, and Theme.swift maps them onto its fields in one place.
export function swift(t = paper()) {
  const keys = Object.keys(t.light)
  const optional = (k) => t.light[k] === 'transparent' || t.dark[k] === 'transparent'
  return [
    '// Generated from organon/frontend/design/themes/paper.json by scripts/gen-themes.mjs; do not edit.',
    '',
    '/// Paper, the house theme (Ink and sepia): its tokens as 0xRRGGBB, light and dark.',
    'enum OrganonPaper {',
    '    struct Tokens: Equatable, Sendable {',
    ...keys.map((k) => `        let ${camel(k)}: UInt32${optional(k) ? '?' : ''}`),
    '    }',
    '',
    ...['light', 'dark'].flatMap((mode) => [
      `    static let ${mode} = Tokens(`,
      ...keys.map((k, i) => `        ${camel(k)}: ${hex(t[mode][k])}${i < keys.length - 1 ? ',' : ''}`),
      '    )',
      '',
    ]),
    '}',
    '',
  ].join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(join(root, 'src/themes.css'), css())
  const i = process.argv.indexOf('--swift')
  if (i > 0) writeFileSync(process.argv[i + 1], swift())
  console.log('wrote src/themes.css' + (i > 0 ? ` and ${process.argv[i + 1]}` : ''))
}
