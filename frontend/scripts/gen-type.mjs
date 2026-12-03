#!/usr/bin/env node
// Generates src/type.css (and, with --swift <file>, the Apple apps' OrganonType.swift) from design/type.json.
// `--check` exits 1 when src/type.css is out of date (the test runs the same comparison).
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
export const spec = () => JSON.parse(readFileSync(join(root, 'design/type.json'), 'utf8'))

const unit = (s) => (s.rem !== undefined ? `${s.rem}rem` : `${s.em}em`)

export function css(t = spec()) {
  const lines = ['/* Generated from design/type.json by scripts/gen-type.mjs; do not edit. */', ':root {']
  for (const [k, f] of Object.entries(t.families)) lines.push(`  --font-${k}: ${f.css};`)
  for (const [k, w] of Object.entries(t.weights)) lines.push(`  --weight-${k}: ${w};`)
  for (const [k, s] of Object.entries(t.sizes)) {
    lines.push(`  --text-${k}: ${unit(s)};`, `  --leading-${k}: ${s.leading};`, `  --tracking-${k}: ${s.tracking}em;`)
  }
  for (const [k, m] of Object.entries(t.measure)) lines.push(`  --measure-${k}: ${m};`)
  lines.push('}', '')
  return lines.join('\n')
}

const weight = (w) => ({ 400: '.regular', 500: '.medium', 600: '.semibold', 700: '.bold' })[w]

export function swift(t = spec()) {
  const out = [
    '// Generated from organon/frontend/design/type.json by scripts/gen-type.mjs; do not edit.',
    'import SwiftUI',
    '',
    '/// Organon\'s type roles. Sizes are relative to a 17pt base and scale with Dynamic Type.',
    'enum OrganonType: CaseIterable {',
    ...Object.keys(t.sizes).map((k) => `    case ${k}`),
    '',
    '    enum Family { case serif, read, system, monospaced }',
    '',
    '    static let base: CGFloat = 17',
    '',
    '    var family: Family {',
    '        switch self {',
    ...Object.entries(t.sizes).map(([k, s]) => `        case .${k}: .${{ heading: 'serif', read: 'read', ui: 'system', mono: 'monospaced' }[s.family]}`),
    '        }',
    '    }',
    '',
    '    /// Points at the base size; `em` roles are relative to their row, given here at the body size.',
    '    var size: CGFloat {',
    '        switch self {',
    ...Object.entries(t.sizes).map(([k, s]) => `        case .${k}: ${((s.rem ?? s.em) * 17).toFixed(1)}`),
    '        }',
    '    }',
    '',
    '    var leading: CGFloat {',
    '        switch self {',
    ...Object.entries(t.sizes).map(([k, s]) => `        case .${k}: ${s.leading}`),
    '        }',
    '    }',
    '',
    '    /// The size as a ratio: of the base for base-relative roles, of the row for row-relative ones.',
    '    var scale: CGFloat {',
    '        switch self {',
    ...Object.entries(t.sizes).map(([k, s]) => `        case .${k}: ${s.rem ?? s.em}`),
    '        }',
    '    }',
    '',
    '    /// True when the size is relative to the row it sits in (`em`), false when to the base (`rem`).',
    '    var rowRelative: Bool {',
    '        switch self {',
    ...Object.entries(t.sizes).map(([k, s]) => `        case .${k}: ${s.em !== undefined}`),
    '        }',
    '    }',
    '',
    '    /// Set in capitals (the chip).',
    '    var uppercase: Bool {',
    '        switch self {',
    ...Object.entries(t.sizes).map(([k, s]) => `        case .${k}: ${s.transform === 'uppercase'}`),
    '        }',
    '    }',
    '',
    '    /// Tracking in ems.',
    '    var tracking: CGFloat {',
    '        switch self {',
    ...Object.entries(t.sizes).map(([k, s]) => `        case .${k}: ${s.tracking}`),
    '        }',
    '    }',
    '',
    `    static let headingWeight: Font.Weight = ${weight(t.weights.heading)}`,
    `    static let chipWeight: Font.Weight = ${weight(t.weights.chip)}`,
    `    static let readFontName = "${t.families.read.swift}"`,
    `    static let proseMeasure = ${parseInt(t.measure.prose)} // characters`,
    '}',
    '',
  ]
  return out.join('\n')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const target = join(root, 'src/type.css')
  if (process.argv.includes('--check')) {
    process.exit(readFileSync(target, 'utf8') === css() ? 0 : 1)
  }
  writeFileSync(target, css())
  const i = process.argv.indexOf('--swift')
  if (i > 0) writeFileSync(process.argv[i + 1], swift())
  console.log('wrote src/type.css' + (i > 0 ? ` and ${process.argv[i + 1]}` : ''))
}
