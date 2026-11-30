import { afterEach, describe, expect, it } from 'vitest'
import { getCaretOffset, isCaretAtEnd, isCaretAtStart, setCaretOffset } from './caret'

function editable(text: string): HTMLDivElement {
  const el = document.createElement('div')
  el.textContent = text
  document.body.append(el)
  return el
}

afterEach(() => {
  document.body.replaceChildren()
  document.getSelection()?.removeAllRanges()
})

describe('caret', () => {
  it('sets and reads an offset inside a single text node', () => {
    const el = editable('hello')
    setCaretOffset(el, 3)
    expect(getCaretOffset(el)).toBe(3)
    expect(isCaretAtStart(el)).toBe(false)
    expect(isCaretAtEnd(el)).toBe(false)
  })

  it('clamps the offset to the text length and to zero', () => {
    const el = editable('abc')
    setCaretOffset(el, 99)
    expect(getCaretOffset(el)).toBe(3)
    expect(isCaretAtEnd(el)).toBe(true)
    setCaretOffset(el, -5)
    expect(getCaretOffset(el)).toBe(0)
    expect(isCaretAtStart(el)).toBe(true)
  })

  it('handles an empty element: the caret is at both start and end', () => {
    const el = editable('')
    setCaretOffset(el, 4)
    expect(getCaretOffset(el)).toBe(0)
    expect(isCaretAtStart(el)).toBe(true)
    expect(isCaretAtEnd(el)).toBe(true)
  })

  it('counts across several text nodes', () => {
    const el = editable('ab')
    el.append(document.createTextNode('cde'))
    setCaretOffset(el, 4)
    expect(getCaretOffset(el)).toBe(4)
  })

  it('reports 0 and neither edge when the selection is elsewhere', () => {
    const el = editable('abc')
    const other = editable('xyz')
    setCaretOffset(other, 2)
    expect(getCaretOffset(el)).toBe(0)
    expect(isCaretAtStart(el)).toBe(false)
    expect(isCaretAtEnd(el)).toBe(false)
  })

  it('is at neither edge while a range is selected', () => {
    const el = editable('abc')
    const range = document.createRange()
    range.setStart(el.firstChild!, 0)
    range.setEnd(el.firstChild!, 3)
    document.getSelection()!.removeAllRanges()
    document.getSelection()!.addRange(range)
    expect(isCaretAtStart(el)).toBe(false)
    expect(isCaretAtEnd(el)).toBe(false)
  })
})
