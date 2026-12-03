import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { THEMES, nextTheme, readTheme, useThemeState, type Theme } from '@/theme'

const KEY = 'organon:theme'

function addMetas() {
  for (const media of ['(prefers-color-scheme: light)', '(prefers-color-scheme: dark)']) {
    const m = document.createElement('meta')
    m.name = 'theme-color'
    m.media = media
    m.content = 'unset'
    document.head.appendChild(m)
  }
}
const metas = () => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')]

describe('theme', () => {
  beforeEach(() => {
    localStorage.removeItem(KEY)
    delete document.documentElement.dataset.theme
    metas().forEach((m) => m.remove())
  })
  afterEach(() => localStorage.removeItem(KEY))

  it('lists the seven themes in order', () => {
    expect(THEMES.map((t) => t.id)).toEqual([
      'paper',
      'monokai-ristretto',
      'things-light',
      'things-dark',
      'things-black',
      'catppuccin-mocha',
      'catppuccin-latte',
    ])
    expect(THEMES.map((t) => t.name)).toEqual([
      'Paper',
      'Monokai Ristretto',
      'Things Light',
      'Things Dark',
      'Things Black',
      'Catppuccin Mocha',
      'Catppuccin Latte',
    ])
  })

  it('readTheme is paper when missing or garbage, else the stored theme', () => {
    expect(readTheme()).toBe('paper')
    localStorage.setItem(KEY, 'neon')
    expect(readTheme()).toBe('paper')
    localStorage.setItem(KEY, 'things-black')
    expect(readTheme()).toBe('things-black')
  })

  it('nextTheme cycles in order and wraps', () => {
    let t: Theme = 'paper'
    const seen: Theme[] = []
    for (let i = 0; i < 7; i++) {
      t = nextTheme(t)
      seen.push(t)
    }
    expect(seen).toEqual([
      'monokai-ristretto',
      'things-light',
      'things-dark',
      'things-black',
      'catppuccin-mocha',
      'catppuccin-latte',
      'paper',
    ])
  })

  it('useThemeState mirrors <html data-theme> and theme-color, and persists', () => {
    addMetas()
    const { result } = renderHook(() => useThemeState())
    expect(result.current.theme).toBe('paper')
    expect(document.documentElement.dataset.theme).toBeUndefined()
    expect(metas().map((m) => m.content)).toEqual(['#f7f2e8', '#1d1915'])
    act(() => result.current.cycle())
    expect(result.current.theme).toBe('monokai-ristretto')
    expect(document.documentElement.dataset.theme).toBe('monokai-ristretto')
    expect(metas().map((m) => m.content)).toEqual(['#2c2525', '#2c2525'])
    expect(localStorage.getItem(KEY)).toBe('monokai-ristretto')
    act(() => result.current.setTheme('things-light'))
    expect(document.documentElement.dataset.theme).toBe('things-light')
    expect(metas().map((m) => m.content)).toEqual(['#ffffff', '#ffffff'])
    act(() => result.current.setTheme('paper'))
    expect(document.documentElement.dataset.theme).toBeUndefined()
    expect(metas().map((m) => m.content)).toEqual(['#f7f2e8', '#1d1915'])
    expect(localStorage.getItem(KEY)).toBe('paper')
  })
})

// --- Contrast, read from the real stylesheet ------------------------------------------------

/** WCAG 2 contrast ratio between two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const css = readFileSync(resolve(__dirname, 'index.css'), 'utf8')

/** The tokens in the first block whose selector line matches. */
function tokens(selector: RegExp): Record<string, string> {
  const m = selector.exec(css)
  if (!m) throw new Error(`no block for ${selector}`)
  const body = css.slice(m.index + m[0].length, css.indexOf('}', m.index + m[0].length))
  return Object.fromEntries([...body.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((t) => [t[1], t[2].toLowerCase()]))
}

const BASE = ['background', 'foreground', 'muted', 'bullet', 'bullet-ring', 'notice', 'priority-a', 'priority-b']
const ACCENTS = ['todo', 'next', 'waiting', 'done', 'tag', 'scheduled', 'deadline', 'link', 'cookie']

// Paper's tokens are generated from design/themes/paper.json (themes.css); themes.test.ts holds its own checks.
const paper = JSON.parse(readFileSync(resolve(__dirname, '..', 'design/themes/paper.json'), 'utf8')) as Record<'light' | 'dark', Record<string, string>>

const PAIRS: Array<[string, Record<string, string>]> = [
  ['paper (light)', paper.light],
  ['paper (dark)', paper.dark],
  ...THEMES.filter((t) => t.id !== 'paper').map(
    (t) => [t.id, tokens(new RegExp(`^:root\\[data-theme="${t.id}"\\] \\{`, 'm'))] as [string, Record<string, string>],
  ),
]

const FIXED = PAIRS.slice(2)

describe('contrast', () => {
  it('the contrast function matches known values', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2)
  })

  it.each(PAIRS)('%s: foreground, muted, priority A and B are at least 4.5:1 on the background', (_, t) => {
    for (const k of ['background', 'foreground', 'muted', 'bullet', 'bullet-ring', 'notice', 'priority-a', 'priority-b'])
      expect(t[k], k).toMatch(/^#[0-9a-f]{6}$/)
    for (const k of ['foreground', 'muted', 'priority-a', 'priority-b'])
      expect(contrast(t[k], t.background), `${k} ${t[k]} on ${t.background}`).toBeGreaterThanOrEqual(4.5)
  })

  it('each fixed theme sets its colour-scheme, and its background matches THEMES', () => {
    for (const t of THEMES.filter((t) => t.id !== 'paper')) {
      const block = new RegExp(`^:root\\[data-theme="${t.id}"\\] \\{([^}]*)\\}`, 'm').exec(css)![1]
      expect(block).toMatch(new RegExp(`color-scheme: ${t.mode};`))
      expect(tokens(new RegExp(`^:root\\[data-theme="${t.id}"\\] \\{`, 'm')).background).toBe(t.background)
    }
  })

  it.each(FIXED)('%s: sets all seventeen tokens, every accent at least 4.5:1 on the background', (_, t) => {
    for (const k of [...BASE, ...ACCENTS]) expect(t[k], k).toMatch(/^#[0-9a-f]{6}$/)
    for (const k of ACCENTS)
      expect(contrast(t[k], t.background), `${k} ${t[k]} on ${t.background}`).toBeGreaterThanOrEqual(4.5)
  })

  it('Paper sets every token a fixed theme sets, in light and dark', () => {
    for (const mode of [paper.light, paper.dark]) for (const k of [...BASE, ...ACCENTS, 'heading']) expect(mode[k], k).toMatch(/^#[0-9a-f]{6}$/)
  })

  it("index.html's pre-paint script knows exactly the fixed themes", () => {
    const html = readFileSync(resolve(__dirname, '..', 'index.html'), 'utf8')
    const list = /\[('[^\]]+')\]\.indexOf\(t\)/.exec(html)
    expect(list, 'the theme list in index.html').not.toBeNull()
    const ids = [...list![1].matchAll(/'([\w-]+)'/g)].map((m) => m[1])
    expect(ids).toEqual(THEMES.filter((t) => t.id !== 'paper').map((t) => t.id))
  })

  it('the fixed themes are :root[data-theme] blocks, so they win over Paper\'s :root and its dark media block', () => {
    for (const t of THEMES.filter((t) => t.id !== 'paper')) expect(css).toMatch(new RegExp(`^:root\\[data-theme="${t.id}"\\] \\{`, 'm'))
  })
})

describe('writing heading colour', () => {
  it.each(PAIRS)('%s: the heading colour is at least 4.5:1 on the background', (name, t) => {
    const heading = t.heading
    expect(heading, name).toMatch(/^#[0-9a-f]{6}$/)
    expect(contrast(heading!, t.background)).toBeGreaterThanOrEqual(4.5)
  })
})
