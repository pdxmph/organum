import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { Editable } from './Editable'

const mount = (field: 'title' | 'body') => {
  const onText = vi.fn()
  const { container } = render(<Editable text="one" field={field} label="Field" className="f" onText={onText} onFocus={() => {}} />)
  return { el: container.querySelector<HTMLElement>('[data-field]')!, onText }
}

describe('Editable', () => {
  it('a title refuses the browser line break; a body takes it', () => {
    const title = mount('title')
    const refused = new InputEvent('beforeinput', { inputType: 'insertLineBreak', cancelable: true, bubbles: true })
    title.el.dispatchEvent(refused)
    expect(refused.defaultPrevented).toBe(true)
    const body = mount('body')
    const taken = new InputEvent('beforeinput', { inputType: 'insertLineBreak', cancelable: true, bubbles: true })
    body.el.dispatchEvent(taken)
    expect(taken.defaultPrevented).toBe(false)
  })

  it('a newline that lands in a title anyway becomes a space', () => {
    const { el, onText } = mount('title')
    el.textContent = 'one\ntwo'
    fireEvent.input(el)
    expect(onText).toHaveBeenLastCalledWith('one two')
    expect(el.textContent).toBe('one two')
  })
})
