import { act, fireEvent, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import App from '@/App'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'

// jsdom does no layout: give the scroll container a viewport and every row a height so rows render.
const patched = ['clientHeight', 'offsetHeight'] as const
const originals = patched.map((key) => Object.getOwnPropertyDescriptor(HTMLElement.prototype, key))
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('outline-scroll') ? 800 : 0
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 28 })
})
afterAll(() => {
  patched.forEach((key, i) => {
    const original = originals[i]
    if (original) Object.defineProperty(HTMLElement.prototype, key, original)
    else Reflect.deleteProperty(HTMLElement.prototype, key)
  })
})

/** A with child C ("Retention plan"), then B. B's body (and title, when asked) links to C. */
async function setup({ body = '', title = 'B' } = {}) {
  const store = await Store.boot(null)
  store.dispatch({ type: 'createChild', parentId: null, title: 'A' })
  const A = store.focus!.id
  store.dispatch({ type: 'createChild', parentId: A, title: 'Retention plan' })
  const C = store.focus!.id
  store.dispatch({ type: 'createSibling', afterId: A, title: 'B' })
  const B = store.focus!.id
  const fill = (s: string) => s.replaceAll('$C', C)
  store.dispatch({ type: 'setTitle', id: B, title: fill(title) })
  if (body) store.dispatch({ type: 'setBody', id: B, body: fill(body) })
  store.setFocus(null)
  const view = render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={['/outline']}>
        <App />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  return { store, A, B, C, ...view }
}

const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!
const links = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.md-heading-link')]

describe('heading links in a body', () => {
  it("draws the target's live title, not the stored label, and follows a rename", async () => {
    const { store, B, C } = await setup({ body: 'see [[id:$C][old name]] here' })
    const [link] = links(rowOf(B))
    expect(link.tagName).toBe('BUTTON')
    expect(link.textContent).toBe('Retention plan')
    expect(link.getAttribute('href')).toBeNull()
    act(() => store.dispatch({ type: 'setTitle', id: C, title: 'Retention *policy*' }))
    expect(links(rowOf(B))[0].textContent).toBe('Retention policy')
  })

  it('shows the stored label, muted and inert, for a missing or deleted target', async () => {
    const { store, B, C } = await setup({ body: '[[id:NOPE][gone]] and [[id:$C][kept]]' })
    const missing = rowOf(B).querySelector<HTMLElement>('.md-link--missing')!
    expect(missing.tagName).toBe('SPAN')
    expect(missing.textContent).toBe('gone')
    act(() => store.dispatch({ type: 'deleteNode', id: C }))
    const after = [...rowOf(B).querySelectorAll<HTMLElement>('.md-link--missing')].map((e) => e.textContent)
    expect(after).toEqual(['gone', 'kept'])
  })

  it('opens the target where it lives on a click: zoomed to its parent, caret on its title', async () => {
    const { store, A, B, C } = await setup({ body: '[[id:$C]]' })
    fireEvent.click(links(rowOf(B))[0])
    expect(store.focus).toMatchObject({ id: C, field: 'title', offset: 0 })
    expect(document.querySelector('.outline-header')?.getAttribute('data-zoom-id')).toBe(A)
  })
})

describe('heading links in a title', () => {
  it('draws the live title in a row title that does not hold the caret, the rest as source', async () => {
    const { B } = await setup({ title: 'Read *this* [[id:$C][x]]' })
    const row = rowOf(B)
    expect(row.querySelector('[data-field="title"]')).toBeNull()
    const view = row.querySelector<HTMLElement>('[data-title-view]')!
    expect(view.textContent).toBe('Read *this* Retention plan')
  })

  it('a press on the title gives the editable title, source text, caret placed', async () => {
    const { store, B, C } = await setup({ title: 'Read [[id:$C][x]]' })
    const source = `Read [[id:${C}][x]]`
    fireEvent.mouseDown(rowOf(B).querySelector<HTMLElement>('[data-title-view]')!, { button: 0 })
    // jsdom has no caret-from-point: the press lands at the end.
    expect(store.focus).toMatchObject({ id: B, field: 'title', offset: source.length })
    const field = rowOf(B).querySelector<HTMLElement>('[data-field="title"]')!
    expect(field.textContent).toBe(source)
  })

  it('a title without a heading link keeps the always-editable field', async () => {
    const { A } = await setup()
    expect(rowOf(A).querySelector('[data-field="title"]')).not.toBeNull()
    expect(rowOf(A).querySelector('[data-title-view]')).toBeNull()
  })

  it('breadcrumbs and the zoomed heading show a linked title by its live title', async () => {
    const { store, A, C } = await setup()
    act(() => store.dispatch({ type: 'setTitle', id: A, title: 'Under [[id:$C][x]]'.replace('$C', C) }))
    fireEvent.click(rowOf(C).querySelector<HTMLButtonElement>('.bullet')!)
    expect(document.querySelector('.breadcrumbs')!.textContent).toContain('Under Retention plan')
  })
})

describe('the [[ heading picker', () => {
  /** Types "[[" at the end of a field, as a browser would: the text, then an insertText input event for "[". */
  function typeBrackets(field: HTMLElement, before: string) {
    act(() => field.focus())
    field.textContent = `${before}[[`
    const sel = window.getSelection()!
    sel.collapse(field.firstChild, before.length + 2)
    fireEvent.input(field, { inputType: 'insertText', data: '[' })
  }

  const picker = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Link to heading"]')

  it('opens on [[ in a body, and Enter puts a link to the picked heading in place of the [[', async () => {
    const { store, B, C } = await setup({ body: 'x' })
    act(() => store.setFocus({ id: B, field: 'body', offset: 1 }))
    const body = rowOf(B).querySelector<HTMLElement>('[data-field="body"]')!
    typeBrackets(body, 'see ')
    expect(picker()).not.toBeNull()
    const input = picker()!.querySelector('input')!
    fireEvent.change(input, { target: { value: 'reten' } })
    expect(picker()!.querySelector('[role="option"]')!.textContent).toContain('Retention plan')
    // A real keypress: React renders after the handler, not inside an act() of the test's making.
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await act(async () => {})
    expect(picker()).toBeNull()
    const link = `[[id:${C}][Retention plan]]`
    expect(store.tree.nodes.get(B)!.body).toBe(`see ${link}`)
    expect(store.focus).toMatchObject({ id: B, field: 'body', offset: `see ${link}`.length })
    // The field on screen holds the link too, so the next keystroke doesn't write the "[[" back.
    expect(rowOf(B).querySelector<HTMLElement>('[data-field="body"]')!.textContent).toBe(`see ${link}`)
  })

  it('opens on [[ in a title; Escape leaves the [[ as typed with the caret after it', async () => {
    const { store, B } = await setup()
    act(() => store.setFocus({ id: B, field: 'title', offset: 1 }))
    const title = rowOf(B).querySelector<HTMLElement>('[data-field="title"]')!
    typeBrackets(title, 'B ')
    expect(picker()).not.toBeNull()
    fireEvent.keyDown(picker()!.querySelector('input')!, { key: 'Escape' })
    expect(picker()).toBeNull()
    expect(store.tree.nodes.get(B)!.title).toBe('B [[')
    expect(store.focus).toMatchObject({ id: B, field: 'title', offset: 4 })
  })

  it('does not open for a single [ or a paste', async () => {
    const { store, B } = await setup({ body: 'x' })
    act(() => store.setFocus({ id: B, field: 'body', offset: 1 }))
    const body = rowOf(B).querySelector<HTMLElement>('[data-field="body"]')!
    act(() => body.focus())
    body.textContent = 'a ['
    fireEvent.input(body, { inputType: 'insertText', data: '[' })
    body.textContent = 'a [['
    fireEvent.input(body, { inputType: 'insertFromPaste', data: null })
    expect(picker()).toBeNull()
  })
})
