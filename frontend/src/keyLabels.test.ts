import { describe, expect, it } from 'vitest'
import { isApple, keyLabel, optKeyNote } from './keyLabels'

describe('key labels for the keyboard in front of the user (issue #33)', () => {
  it('knows Apple keyboards from the rest', () => {
    expect(isApple({ platform: 'MacIntel', userAgent: '' })).toBe(true)
    expect(isApple({ platform: 'iPhone', userAgent: '' })).toBe(true)
    expect(isApple({ platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })).toBe(false)
    expect(isApple({ platform: 'Linux x86_64', userAgent: '' })).toBe(false)
    expect(isApple({ platform: '', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' })).toBe(true)
  })

  it('says Alt for Opt and Option off Apple, and leaves Apple alone', () => {
    expect(keyLabel('Opt+Shift+H cycles it; Ctrl+Opt+J; Option as Meta; M-SPC (Option-Space)', false)).toBe(
      'Alt+Shift+H cycles it; Ctrl+Alt+J; Alt as Meta; M-SPC (Alt-Space)',
    )
    expect(keyLabel('Opt+H', true)).toBe('Opt+H')
    // Whole words only.
    expect(keyLabel('Options, optional, Optics', false)).toBe('Options, optional, Optics')
  })

  it('says what the chord key is on either keyboard', () => {
    expect(optKeyNote(true)).toMatch(/Option.*Alt/)
    expect(optKeyNote(false)).toMatch(/^Alt .*Option \(Opt\).*Meta/)
  })
})
