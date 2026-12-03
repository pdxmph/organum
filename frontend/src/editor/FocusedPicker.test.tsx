import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { addDays, today } from '@/model/orgDate'
import { Store, type PickerKind } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { FocusedPicker, fromToday, longDate } from './FocusedPicker'

type Kind = Exclude<PickerKind, 'task'>

/** A store holding one TODO node named Errand (with the given fields), and a focused picker open on it. */
async function setup(kind: Kind, fields: { scheduled?: string; deadline?: string; tags?: string[] } = {}) {
  const store = await Store.boot(null)
  store.dispatch({ type: 'createChild', parentId: null, title: 'Other' })
  const other = store.focus!.id
  store.dispatch({ type: 'setTaskField', id: other, field: 'tags', value: ['work', 'home', 'errand'] })
  store.dispatch({ type: 'createSibling', afterId: other, title: 'Errand' })
  const id = store.focus!.id
  store.dispatch({ type: 'setTodo', id, todo: 'TODO' })
  for (const [field, value] of Object.entries(fields)) store.dispatch({ type: 'setTaskField', id, field: field as 'tags', value: value as string[] })
  const onClose = vi.fn()
  render(
    <StoreContext.Provider value={store}>
      <MemoryRouter>
        <FocusedPicker nodeId={id} kind={kind} onClose={onClose} />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  const node = () => store.tree.nodes.get(id)!
  return { store, id, node, onClose }
}

const field = () => document.activeElement as HTMLElement
const type = (text: string) => fireEvent.change(field(), { target: { value: text } })
const press = (key: string, extra: object = {}) => fireEvent.keyDown(field(), { key, ...extra })

describe('the date picker', () => {
  it('names the field and the row, and opens with the caret in the field', async () => {
    await setup('deadline')
    expect(screen.getByRole('dialog', { name: 'Deadline: Errand' })).toBeInTheDocument()
    expect(field()).toHaveAccessibleName('Deadline')
  })

  it('reads a typed phrase, previews it, and sets it on Enter as one undo step', async () => {
    const { store, node, onClose } = await setup('scheduled')
    type('tom 2pm')
    const tomorrow = addDays(today(), 1)
    expect(screen.getByText(`${longDate(tomorrow)}, 14:00 · tomorrow`)).toBeInTheDocument()
    expect(node().scheduled).toBeNull()
    press('Enter')
    expect(node().scheduled).toMatch(new RegExp(`^${tomorrow} \\w{3} 14:00$`))
    expect(onClose).toHaveBeenCalled()
    act(() => {
      store.undo()
    })
    expect(node().scheduled).toBeNull()
  })

  it('opens on the stored date, keeps its repeater, and Escape changes nothing', async () => {
    const { node, onClose } = await setup('deadline', { deadline: '2026-12-05 Sat +1w' })
    expect(field()).toHaveValue('2026-12-05')
    type('2026-12-12')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
    expect(node().deadline).toBe('2026-12-05 Sat +1w')
  })

  it('keeps the repeater when the date changes', async () => {
    const { node } = await setup('deadline', { deadline: '2026-12-05 Sat +1w' })
    type('2026-12-12')
    press('Enter')
    expect(node().deadline).toBe('2026-12-12 Sat +1w')
  })

  it('Shift+arrows step a day and a week from the date in the field', async () => {
    await setup('scheduled', { scheduled: '2026-12-05 Sat 09:30' })
    press('ArrowRight', { shiftKey: true })
    expect(field()).toHaveValue('2026-12-06 09:30')
    press('ArrowDown', { shiftKey: true })
    expect(field()).toHaveValue('2026-12-13 09:30')
  })

  it('Enter on an empty field removes the date', async () => {
    const { node } = await setup('scheduled', { scheduled: '2026-12-05 Sat' })
    type('')
    expect(screen.getByText('Enter removes the scheduled date')).toBeInTheDocument()
    press('Enter')
    expect(node().scheduled).toBeNull()
  })

  it('refuses text it cannot read: Enter leaves the picker open and the field alone', async () => {
    const { node, onClose } = await setup('scheduled')
    type('someday')
    expect(field()).toHaveAttribute('aria-invalid', 'true')
    press('Enter')
    expect(onClose).not.toHaveBeenCalled()
    expect(node().scheduled).toBeNull()
  })

  it('a day in the grid goes into the field; Enter sets it', async () => {
    const { node } = await setup('scheduled', { scheduled: '2026-12-05 Sat' })
    fireEvent.click(screen.getByRole('button', { name: 'Thu 17 Dec 2026' }))
    expect(field()).toHaveValue('2026-12-17')
    press('Enter')
    expect(node().scheduled).toBe('2026-12-17 Thu')
  })
})

describe('fromToday', () => {
  it.each([
    ['2026-12-03', 'today'],
    ['2026-12-04', 'tomorrow'],
    ['2026-12-02', 'yesterday'],
    ['2026-12-08', 'in 5 days'],
    ['2026-11-28', '5 days ago'],
    ['2026-12-31', 'in 4 weeks'],
  ])('%s', (date, words) => expect(fromToday(date, '2026-12-03')).toBe(words))
})

describe('the tag picker', () => {
  it('shows the tags as chips and offers the outline\'s tags', async () => {
    await setup('tags', { tags: ['work'] })
    expect(screen.getByText('work')).toBeInTheDocument()
    const offered = within(screen.getByRole('listbox', { name: 'Tags in the outline' }))
    expect(offered.queryByText('work')).toBeNull()
    expect(offered.getByText('home')).toBeInTheDocument()
  })

  it('Tab completes the typed text to a tag; Enter sets them all as one step', async () => {
    const { store, node, onClose } = await setup('tags', { tags: ['work'] })
    type('ho')
    press('Tab')
    expect(field()).toHaveValue('')
    type('new')
    press('Enter')
    expect(node().tags).toEqual(['work', 'home', 'new'])
    expect(onClose).toHaveBeenCalled()
    act(() => {
      store.undo()
    })
    expect(node().tags).toEqual(['work'])
  })

  it('Backspace in an empty field removes the last tag', async () => {
    const { node } = await setup('tags', { tags: ['work', 'home'] })
    press('Backspace')
    press('Enter')
    expect(node().tags).toEqual(['work'])
  })

  it('Down and Enter take a highlighted tag', async () => {
    const { node } = await setup('tags')
    type('e')
    press('ArrowDown')
    press('Enter')
    expect(node().tags).toEqual(['errand'])
  })

  it('Escape changes nothing', async () => {
    const { node } = await setup('tags', { tags: ['work'] })
    press('Backspace')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(node().tags).toEqual(['work'])
  })
})

describe('the state picker', () => {
  it('lists None and the states, each with its key, the current one marked', async () => {
    await setup('state')
    const list = screen.getByRole('listbox', { name: 'States' })
    expect(list).toHaveFocus()
    const options = within(list).getAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual([
      'SpaceNone',
      'tTODOcurrent',
      'nNEXT',
      'wWAITING',
      'dDONE',
      'cCANCELLED',
    ])
  })

  it('a state\'s letter sets it and closes', async () => {
    const { node, onClose } = await setup('state')
    press('w')
    expect(node().todo).toBe('WAITING')
    expect(onClose).toHaveBeenCalled()
  })

  it('Space clears the state', async () => {
    const { node } = await setup('state')
    press(' ')
    expect(node().todo).toBeNull()
  })

  it('arrows move and Enter sets', async () => {
    const { node } = await setup('state')
    press('ArrowDown')
    press('ArrowDown')
    press('ArrowDown')
    press('Enter')
    expect(node().todo).toBe('DONE')
    expect(node().closed).not.toBeNull()
  })
})
