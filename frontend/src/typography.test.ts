import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  FAMILIES,
  SIZES,
  defaultTypography,
  parseTypography,
  readTypography,
  typographyVars,
  useTypographyState,
} from '@/typography'

const KEY = 'organon:typography'
const prop = (name: string) => document.documentElement.style.getPropertyValue(name)

describe('typography', () => {
  beforeEach(() => {
    localStorage.removeItem(KEY)
    document.documentElement.removeAttribute('style')
  })
  afterEach(() => localStorage.removeItem(KEY))

  it('sizes run 12 to 32px and Default is the first family', () => {
    expect(SIZES[0]).toBe(12)
    expect(SIZES.at(-1)).toBe(32)
    expect(FAMILIES[0]).toEqual({ id: 'default', name: 'Default', stack: null })
  })

  it('reads the default when missing, garbage or partly unknown', () => {
    expect(readTypography()).toEqual(defaultTypography())
    expect(parseTypography('not json')).toEqual(defaultTypography())
    expect(parseTypography('[1]')).toEqual(defaultTypography())
    expect(
      parseTypography(JSON.stringify({ headings: { family: 'comic', size: 99 }, lines: { family: 'serif', size: 20 } })),
    ).toEqual({
      headings: { family: 'default', size: null },
      lines: { family: 'serif', size: 20 },
      notes: { family: 'default', size: null },
    })
  })

  it('the default sets no CSS variables, so index.css keeps its own values', () => {
    expect(typographyVars(defaultTypography())).toEqual({})
  })

  it('a chosen role sets its family and size; a headings size also sizes the zoom heading', () => {
    const t = defaultTypography()
    t.headings = { family: 'serif', size: 24 }
    t.notes = { family: 'default', size: 15 }
    expect(typographyVars(t)).toEqual({
      '--type-headings-family': 'ui-serif, "New York", "Source Serif 4", Georgia, serif',
      '--type-headings-size': '24px',
      '--type-zoom-size': '27.8px',
      '--type-notes-size': '15px',
    })
  })

  it('useTypographyState mirrors to <html>, persists, and Reset clears both', () => {
    const { result } = renderHook(() => useTypographyState())
    act(() => result.current.setRole('lines', { size: 20 }))
    expect(prop('--type-lines-size')).toBe('20px')
    expect(JSON.parse(localStorage.getItem(KEY)!).lines).toEqual({ family: 'default', size: 20 })
    act(() => result.current.setRole('lines', { family: 'mono' }))
    expect(prop('--type-lines-family')).toContain('ui-monospace')
    expect(prop('--type-lines-size')).toBe('20px')
    act(() => result.current.reset())
    expect(prop('--type-lines-size')).toBe('')
    expect(prop('--type-lines-family')).toBe('')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('index.css reads every variable the settings set', () => {
    const css = readFileSync(resolve(__dirname, 'index.css'), 'utf8')
    for (const r of ['headings', 'lines', 'notes'])
      for (const k of ['family', 'size']) expect(css, `--type-${r}-${k}`).toContain(`var(--type-${r}-${k}`)
    expect(css).toContain('var(--type-zoom-size')
  })
})
