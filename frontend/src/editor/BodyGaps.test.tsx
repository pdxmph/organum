import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { withGaps } from './BodyView'

const view = (text: string) => render(<div>{withGaps(text)}</div>).container.firstElementChild as HTMLElement

describe('withGaps', () => {
  it('puts each blank line between paragraphs in a short-break span, keeping every character', () => {
    const el = view('One.\n\nTwo.\n \n\nThree.')
    expect(el.textContent).toBe('One.\n\nTwo.\n \n\nThree.')
    expect([...el.querySelectorAll('.md-gap')].map((g) => g.textContent)).toEqual(['\n', ' \n', '\n'])
  })

  it('leaves text with no blank line alone', () => {
    const el = view('One.\nTwo.')
    expect(el.querySelector('.md-gap')).toBeNull()
    expect(el.textContent).toBe('One.\nTwo.')
  })
})

describe('the body editor', () => {
  it('holds each blank line in its own short-break span and reads back the same text', async () => {
    const { Editable } = await import('./Editable')
    const { readPlainText } = await import('./bodyText')
    const { container } = render(<Editable text={'One.\n\nTwo.'} field="body" label="Body" className="row-body" onFocus={() => {}} onText={() => {}} />)
    const el = container.querySelector<HTMLElement>('[data-field="body"]')!
    expect([...el.querySelectorAll('.md-gap')].map((g) => g.textContent)).toEqual(['\n'])
    expect(readPlainText(el)).toBe('One.\n\nTwo.')
  })

  it('keeps a title as one text node', async () => {
    const { Editable } = await import('./Editable')
    const { container } = render(<Editable text="A title" field="title" label="Title" className="row-title" onFocus={() => {}} onText={() => {}} />)
    expect(container.querySelector('[data-field="title"]')!.firstElementChild).toBeNull()
  })

  it('puts a caret just after a blank line on the line below it', async () => {
    const { setCaretOffset } = await import('./caret')
    const el = view('One.\n\nTwo.')
    setCaretOffset(el, 6)
    const sel = document.getSelection()!
    expect(sel.focusNode!.textContent).toBe('Two.')
    expect(sel.focusOffset).toBe(0)
    setCaretOffset(el, 5)
    expect(sel.focusNode!.parentElement!.className).toBe('md-gap')
  })
})
