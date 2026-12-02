import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Picker } from '@/editor/Picker'
import { Row } from '@/editor/Row'
import { DEFAULT_TODO_STATES, setTodoStates } from '@/model/todoStates'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { StatesSettings } from './StatesSettings'

afterEach(() => setTodoStates())

async function setup() {
  const store = await Store.boot(null)
  store.dispatch({ type: 'createChild', parentId: null, title: 'Errand' })
  const id = store.focus!.id
  store.dispatch({ type: 'setTodo', id, todo: 'WAITING' })
  render(
    <StoreContext.Provider value={store}>
      <MemoryRouter>
        <StatesSettings />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  return { store, id }
}

const list = (name: 'Active' | 'Closed') => screen.getByRole('group', { name })
const chips = (name: 'Active' | 'Closed') => within(list(name)).getAllByRole('listitem').map((li) => li.querySelector('.chip')!.textContent)
const message = () => document.querySelector('.states-message')!.textContent

describe('Settings > States (issue #39)', () => {
  it('shows the defaults as two lists of chips', async () => {
    await setup()
    expect(chips('Active')).toEqual(['TODO', 'NEXT', 'WAITING'])
    expect(chips('Closed')).toEqual(['DONE', 'CANCELLED'])
    expect(screen.getByRole('button', { name: 'Reset states' })).toBeDisabled()
  })

  it('adds a typed word, uppercased, and refuses a duplicate or a bad one', async () => {
    const { store } = await setup()
    const input = within(list('Active')).getByRole('textbox', { name: 'New active state' })
    fireEvent.change(input, { target: { value: 'delegated' } })
    expect(input).toHaveValue('DELEGATED')
    act(() => void fireEvent.submit(input.closest('form')!))
    expect(chips('Active')).toEqual(['TODO', 'NEXT', 'WAITING', 'DELEGATED'])
    expect(input).toHaveValue('')
    expect(store.todoStates.active).toContain('DELEGATED')

    fireEvent.change(input, { target: { value: 'DONE' } })
    act(() => void fireEvent.submit(input.closest('form')!))
    expect(message()).toBe('DONE is already a state.')
    expect(input).toHaveValue('DONE')

    fireEvent.change(input, { target: { value: '9LIVES' } })
    act(() => void fireEvent.submit(input.closest('form')!))
    expect(message()).toMatch(/starting with a letter/)
  })

  it('removes with ×, but not a state tasks carry, and not the last of a list', async () => {
    const { store, id } = await setup()
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Remove WAITING' })))
    expect(message()).toBe('1 task is WAITING. Give it another state first.')
    expect(chips('Active')).toContain('WAITING')
    act(() => void store.dispatch({ type: 'setTodo', id, todo: 'TODO' }))
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Remove WAITING' })))
    expect(chips('Active')).toEqual(['TODO', 'NEXT'])
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Remove CANCELLED' })))
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Remove DONE' })))
    expect(message()).toBe('Keep at least one closed state.')
    expect(chips('Closed')).toEqual(['DONE'])
  })

  it('reorders, switches lists and resets', async () => {
    const { store } = await setup()
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Move NEXT earlier' })))
    expect(chips('Active')).toEqual(['NEXT', 'TODO', 'WAITING'])
    expect(screen.getByRole('button', { name: 'Move NEXT earlier' })).toBeDisabled()
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Make TODO closed' })))
    expect(chips('Closed')).toEqual(['DONE', 'CANCELLED', 'TODO'])
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Reset states' })))
    expect(store.todoStates).toEqual(DEFAULT_TODO_STATES)
  })

  it('the picker and the row follow the states', async () => {
    const store = await Store.boot(null)
    store.dispatch({ type: 'createChild', parentId: null, title: 'Ask Sam' })
    const id = store.focus!.id
    store.setStates({ active: ['TODO', 'DELEGATED'], closed: ['DONE', 'WONTDO'] })
    store.dispatch({ type: 'setTodo', id, todo: 'DELEGATED' })
    render(
      <StoreContext.Provider value={store}>
        <MemoryRouter>
          <Row node={store.tree.nodes.get(id)!} depth={0} hasChildren={false} focused={null} focusedEntry={null} jumpHit={false} onFocus={vi.fn()} />
          <Picker nodeId={id} onClose={vi.fn()} />
        </MemoryRouter>
      </StoreContext.Provider>,
    )
    const state = within(screen.getByRole('dialog', { name: 'Task' })).getByRole('group', { name: 'State' })
    expect(within(state).getAllByRole('button').map((b) => b.textContent)).toEqual(['None', 'TODO', 'DELEGATED', 'DONE', 'WONTDO'])
    act(() => void fireEvent.click(within(state).getByRole('button', { name: 'WONTDO' })))
    expect(store.tree.nodes.get(id)!.closed).not.toBeNull()
    const chip = screen.getByRole('button', { name: 'State: DELEGATED. Cycle' })
    expect(chip.className).toBe('chip')
  })
})
