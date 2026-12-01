import { describe, expect, it } from 'vitest'
import { COPY, copyFor, parseCopy, parseInline } from './copy'

describe('welcome copy (issue #10)', () => {
  it('reads steps, titles, choices and what follows them', () => {
    const c = parseCopy(`<!-- a note -->
## keys
# Which keys?

Before.

### organon: Organon
Opt chords,
on two lines.

A second paragraph.

### emacs: Emacs
C-h b.

---

After.
`)
    expect(c.keys).toEqual({
      title: 'Which keys?',
      intro: ['Before.'],
      options: [
        { id: 'organon', label: 'Organon', note: ['Opt chords, on two lines.', 'A second paragraph.'] },
        { id: 'emacs', label: 'Emacs', note: ['C-h b.'] },
      ],
      footer: ['After.'],
    })
  })

  it('welcome.md has every step and choice the page needs', () => {
    for (const id of ['hello', 'density', 'keys', 'start', 'writing', 'install-ios', 'install-other', 'sample', 'done']) {
      expect(COPY[id]?.title, id).toBeTruthy()
    }
    const ids = (s: string) => COPY[s].options.map((o) => o.id)
    expect(ids('density')).toEqual(['calm', 'full'])
    expect(ids('keys')).toEqual(['organon', 'emacs', 'doom'])
    expect(ids('start').sort()).toEqual(['agenda', 'log', 'open', 'outline'])
    expect(ids('sample')).toEqual(['yes', 'no'])
  })

  it('marks keys, bold and links inline', () => {
    expect(parseInline('Press `Opt+M`, **now**, see [here](https://x.test).')).toEqual([
      { kind: 'text', text: 'Press ' },
      { kind: 'key', text: 'Opt+M' },
      { kind: 'text', text: ', ' },
      { kind: 'bold', text: 'now' },
      { kind: 'text', text: ', see ' },
      { kind: 'link', text: 'here', href: 'https://x.test' },
      { kind: 'text', text: '.' },
    ])
  })
})

describe('welcome copy for the keyboard (issue #33)', () => {
  it('says Alt off Apple, and shows each [mac] / [other] paragraph only where it belongs', () => {
    const mac = copyFor('hello', true)
    const pc = copyFor('hello', false)
    expect(mac.intro.some((p) => p.includes('`Opt` is the Option key'))).toBe(true)
    expect(mac.intro.some((p) => p.includes('[other]') || p.includes('`Alt` chords'))).toBe(false)
    expect(pc.intro.some((p) => p.includes('`Alt` chords'))).toBe(true)
    expect(pc.intro.some((p) => p.includes('[mac]') || p.includes('Option key (⌥)'))).toBe(false)
    expect(copyFor('density', false).footer).toEqual(['`Alt+M` flips it any time.'])
    expect(copyFor('density', true).footer).toEqual(['`Opt+M` flips it any time.'])
    expect(copyFor('keys', false).options.find((o) => o.id === 'emacs')!.note.join(' ')).toContain('Alt as Meta')
  })
})
