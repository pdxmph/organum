import { describe, expect, it } from 'vitest'
import { checkboxLineAt, checkboxTally, parseMarkup, plainOffset, readPlainText, sourceOffset, toDomText, toggleCheckbox } from './bodyText'

function el(html: string): HTMLElement {
  const div = document.createElement('div')
  div.innerHTML = html
  return div
}

describe('readPlainText', () => {
  it('reads plain text as is', () => {
    expect(readPlainText(el('one\ntwo'))).toBe('one\ntwo')
    expect(readPlainText(el(''))).toBe('')
  })

  it('drops the trailing "\\n" a browser keeps so an empty last line shows', () => {
    // WebKit plaintext-only after Enter at the end of "one".
    expect(readPlainText(el('one\n\n'))).toBe('one\n')
    expect(readPlainText(el('one\n'))).toBe('one')
  })

  it('reads <br> as a newline, ignoring a trailing placeholder <br>', () => {
    expect(readPlainText(el('a<br>b'))).toBe('a\nb')
    expect(readPlainText(el('a<br><br>'))).toBe('a\n')
    expect(readPlainText(el('<br>'))).toBe('')
  })

  it('reads <div> children as lines', () => {
    expect(readPlainText(el('p<div>q</div>'))).toBe('p\nq')
    expect(readPlainText(el('p<div><br></div>'))).toBe('p\n')
    expect(readPlainText(el('<div>a</div><div>b</div>'))).toBe('a\nb')
    expect(readPlainText(el('a<div>b</div><div><br></div><div>c</div>'))).toBe('a\nb\n\nc')
  })

  it('never carries markup into the text', () => {
    expect(readPlainText(el('<b>bo</b>ld <span>x</span>'))).toBe('bold x')
  })
})

describe('plainOffset', () => {
  it('counts the plain text before a point, <br> and <div> lines included', () => {
    const flat = el('ab\ncd')
    expect(plainOffset(flat, flat.firstChild!, 4)).toBe(4)
    const br = el('a<br><br>')
    expect(plainOffset(br, br, 2)).toBe(2)
    const div = el('p<div>q</div>')
    expect(plainOffset(div, div.childNodes[1].firstChild!, 0)).toBe(2)
    expect(plainOffset(div, div.childNodes[1].firstChild!, 1)).toBe(3)
  })
})

describe('toDomText', () => {
  it('adds the placeholder "\\n" that shows a trailing empty line, and round-trips', () => {
    expect(toDomText('one\n')).toBe('one\n\n')
    expect(toDomText('one')).toBe('one')
    for (const text of ['', 'a', 'a\n', 'a\n\n', '\nb', 'a\nb']) {
      expect(readPlainText(el(toDomText(text)))).toBe(text)
    }
  })
})

describe('parseMarkup', () => {
  it('keeps plain text as one text segment', () => {
    expect(parseMarkup('just words')).toEqual([{ kind: 'text', start: 0, end: 10, text: 'just words' }])
  })

  it('marks *bold*, /italic/, =code= and ~code~, keeping their markers', () => {
    expect(parseMarkup('a *b* /i/ =c= ~d~').filter((s) => s.kind !== 'text')).toEqual([
      { kind: 'bold', start: 2, end: 5, text: 'b' },
      { kind: 'italic', start: 6, end: 9, text: 'i' },
      { kind: 'code', start: 10, end: 13, text: 'c' },
      { kind: 'code', start: 14, end: 17, text: 'd' },
    ])
  })

  it('segments cover the source exactly', () => {
    const text = 'x *b* and [[https://a.example][A]] end'
    const segs = parseMarkup(text)
    expect(segs.map((s) => text.slice(s.start, s.end)).join('')).toBe(text)
    segs.forEach((s, i) => expect(s.start).toBe(i === 0 ? 0 : segs[i - 1].end))
  })

  it('needs a word boundary outside and no space inside the markers', () => {
    expect(parseMarkup('2*3*4').map((s) => s.kind)).toEqual(['text'])
    expect(parseMarkup('a/b/c and /usr/ and * not bold *').filter((s) => s.kind !== 'text')).toEqual([
      { kind: 'italic', start: 10, end: 15, text: 'usr' },
    ])
    expect(parseMarkup('(*b*), *c*.').filter((s) => s.kind === 'bold').map((s) => s.text)).toEqual(['b', 'c'])
  })

  it('does not span lines', () => {
    expect(parseMarkup('*a\nb*').map((s) => s.kind)).toEqual(['text'])
  })

  it('reads code verbatim, so markers inside it stay text', () => {
    expect(parseMarkup('=*not bold*=')).toEqual([{ kind: 'code', start: 0, end: 12, text: '*not bold*' }])
  })

  it('reads [[url][label]] and [[url]] links', () => {
    expect(parseMarkup('see [[https://a.example/x][the page]]')[1]).toEqual({
      kind: 'link',
      start: 4,
      end: 37,
      text: 'the page',
      href: 'https://a.example/x',
    })
    expect(parseMarkup('[[https://b.example]]')).toEqual([
      { kind: 'link', start: 0, end: 21, text: 'https://b.example', href: 'https://b.example' },
    ])
  })

  it('gives a link no href unless it is http(s) or mailto', () => {
    expect(parseMarkup('[[javascript:alert(1)][x]]')[0]).toMatchObject({ kind: 'link', text: 'x', href: null })
    expect(parseMarkup('[[mailto:a@b.example]]')[0]).toMatchObject({ href: 'mailto:a@b.example' })
    expect(parseMarkup('[[file:notes.org][notes]]')[0]).toMatchObject({ href: null })
  })
})

describe('checkboxes', () => {
  it('reads "- [ ] " and "- [x] " at a line start as a checkbox segment', () => {
    expect(parseMarkup('- [ ] milk\n  + [X] eggs')).toEqual([
      { kind: 'checkbox', start: 0, end: 6, text: '- [ ] ', checked: false },
      { kind: 'text', start: 6, end: 11, text: 'milk\n' },
      { kind: 'checkbox', start: 11, end: 19, text: '  + [X] ', checked: true },
      { kind: 'text', start: 19, end: 23, text: 'eggs' },
    ])
  })

  it('leaves a box that is not at a line start, or has no bullet, as text', () => {
    expect(parseMarkup('a - [ ] b').every((s) => s.kind === 'text')).toBe(true)
    expect(parseMarkup('[ ] b').every((s) => s.kind === 'text')).toBe(true)
    expect(parseMarkup('-[ ] b').every((s) => s.kind === 'text')).toBe(true)
  })

  it('toggles the item starting at an offset and nothing else', () => {
    expect(toggleCheckbox('- [ ] a\n- [x] b', 0)).toBe('- [x] a\n- [x] b')
    expect(toggleCheckbox('- [ ] a\n- [x] b', 8)).toBe('- [ ] a\n- [ ] b')
    expect(toggleCheckbox('plain', 0)).toBe('plain')
  })

  it('tallies ticked items for the cookie, null without any', () => {
    expect(checkboxTally('- [x] a\n- [ ] b\n- [x] c')).toEqual({ done: 2, total: 3 })
    expect(checkboxTally('a *b*')).toBeNull()
  })

  it('finds the item holding a caret and whether it is empty', () => {
    expect(checkboxLineAt('- [ ] a\n- [x] ', 10)).toEqual({ start: 8, prefix: '- [x] ', empty: true })
    expect(checkboxLineAt('- [ ] a\n- [x] ', 3)).toEqual({ start: 0, prefix: '- [ ] ', empty: false })
    expect(checkboxLineAt('x\n- [ ] a', 0)).toBeNull()
  })

  it('maps any offset in a checkbox to the end of its prefix', () => {
    expect(sourceOffset(parseMarkup('- [ ] a')[0], 0)).toBe(6)
  })
})

describe('sourceOffset', () => {
  const segs = parseMarkup('ab *cd* [[https://x.example][L]] z')

  it('maps an offset inside a verbatim segment one to one', () => {
    expect(sourceOffset(segs[0], 1)).toBe(1)
    expect(sourceOffset(segs[1], 2)).toBe(5)
  })

  it('maps any offset in a link to the end of its source', () => {
    expect(sourceOffset(segs[3], 0)).toBe(segs[3].end)
  })
})
