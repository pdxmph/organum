import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { Picker } from './Picker'

/** A store holding one TODO node (with the given scheduled), and the picker open on it. */
async function setup({ scheduled = null as string | null } = {}) {
  const store = await Store.boot(null)
  store.dispatch({ type: 'createChild', parentId: null, title: 'Errand' })
  const id = store.focus!.id
  store.dispatch({ type: 'setTodo', id, todo: 'TODO' })
  if (scheduled) store.dispatch({ type: 'setTaskField', id, field: 'scheduled', value: scheduled })
  const onClose = vi.fn()
  render(
    <StoreContext.Provider value={store}>
      <MemoryRouter>
        <Picker nodeId={id} onClose={onClose} />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
  const node = () => store.tree.nodes.get(id)!
  return { store, id, node, onClose }
}

const dialog = () => screen.getByRole('dialog', { name: 'Task' })
const group = (name: string) => within(dialog()).getByRole('group', { name })

const original = window.matchMedia
afterEach(() => {
  window.matchMedia = original
})

describe('Picker', () => {
  it('Archive files the row under the archive heading and closes; on an archived row it says where Restore goes', async () => {
    const { store, id, node, onClose } = await setup()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Archive' }))
    expect(onClose).toHaveBeenCalled()
    const parent = store.tree.nodes.get(store.tree.effectiveParent(id)!)!
    expect(parent.title).toBe('Archive')
    expect(node().properties.ARCHIVE_TIME).toBeDefined()
    // Issue #84: the same button restores, and names where to.
    act(() => store.setFocus({ id, field: 'title', offset: 0 }))
    const restore = await within(dialog()).findByRole('button', { name: 'Restore to the top level' })
    fireEvent.click(restore)
    expect(store.tree.effectiveParent(id)).toBeNull()
  })


  it('opens with the first state button focused and the current state pressed', async () => {
    await setup()
    const state = group('State')
    expect(within(state).getByRole('button', { name: 'None' })).toHaveFocus()
    expect(within(state).getByRole('button', { name: 'TODO' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(state).getByRole('button', { name: 'DONE' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('DONE sets the state and stamps closed, as one undo step', async () => {
    const { store, node } = await setup()
    fireEvent.click(within(group('State')).getByRole('button', { name: 'DONE' }))
    expect(node().todo).toBe('DONE')
    expect(node().closed).not.toBeNull()
    expect(within(group('State')).getByRole('button', { name: 'DONE' })).toHaveAttribute('aria-pressed', 'true')
    act(() => {
      store.undo()
    })
    expect(node().todo).toBe('TODO')
    expect(node().closed).toBeNull()
  })

  it('None clears the state', async () => {
    const { node } = await setup()
    fireEvent.click(within(group('State')).getByRole('button', { name: 'None' }))
    expect(node().todo).toBeNull()
  })

  it('a priority button sets the priority; None clears it', async () => {
    const { node } = await setup()
    fireEvent.click(within(group('Priority')).getByRole('button', { name: 'B' }))
    expect(node().priority).toBe('B')
    expect(within(group('Priority')).getByRole('button', { name: 'B' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(within(group('Priority')).getByRole('button', { name: 'None' }))
    expect(node().priority).toBeNull()
  })

  it('Tags commit on blur through parseTags', async () => {
    const { node } = await setup()
    const tags = screen.getByLabelText('Tags')
    fireEvent.change(tags, { target: { value: 'home errand' } })
    expect(node().tags).toEqual([])
    fireEvent.blur(tags)
    expect(node().tags).toEqual(['home', 'errand'])
    expect(tags).toHaveValue('home errand')
  })

  it('Tags commit on Enter', async () => {
    const { node } = await setup()
    const tags = screen.getByLabelText('Tags')
    fireEvent.change(tags, { target: { value: 'a, b' } })
    fireEvent.keyDown(tags, { key: 'Enter' })
    expect(node().tags).toEqual(['a', 'b'])
    expect(tags).toHaveValue('a b')
  })

  it('a new scheduled date keeps the time and the repeater (Review Focus 1)', async () => {
    const { node } = await setup({ scheduled: '2026-11-27 Thu 14:00 +1w' })
    const date = screen.getByLabelText('Scheduled date')
    expect(date).toHaveValue('2026-11-27')
    expect(screen.getByLabelText('Scheduled time')).toHaveValue('14:00')
    expect(within(group('Scheduled')).getByText('+1w')).toBeInTheDocument()
    fireEvent.change(date, { target: { value: '2026-12-04' } })
    expect(node().scheduled).toBe('2026-12-04 Fri 14:00 +1w')
  })

  it('a deadline date on a node without one sets a bare date', async () => {
    const { node } = await setup()
    expect(screen.getByLabelText('Deadline time')).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Deadline date'), { target: { value: '2026-11-30' } })
    expect(node().deadline).toBe('2026-11-30 Mon')
    fireEvent.change(screen.getByLabelText('Deadline time'), { target: { value: '09:30' } })
    expect(node().deadline).toBe('2026-11-30 Mon 09:30')
  })

  it('a partial year mid-entry dispatches nothing; a full date does', async () => {
    const { store, node } = await setup({ scheduled: '2026-11-20 Fri' })
    const dispatch = vi.spyOn(store, 'dispatch')
    const date = screen.getByLabelText('Scheduled date')
    fireEvent.change(date, { target: { value: '0002-11-27' } })
    expect(dispatch).not.toHaveBeenCalled()
    expect(node().scheduled).toBe('2026-11-20 Fri')
    // The partial value stays in the field while it is typed.
    expect(date).toHaveValue('0002-11-27')
    fireEvent.change(date, { target: { value: '2026-11-27' } })
    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(node().scheduled).toBe('2026-11-27 Fri')
  })

  it('blur leaves a partial date uncommitted and shows the stored one again', async () => {
    const { store, node } = await setup({ scheduled: '2026-11-20 Fri' })
    const dispatch = vi.spyOn(store, 'dispatch')
    const date = screen.getByLabelText('Scheduled date')
    fireEvent.change(date, { target: { value: '0202-11-27' } })
    fireEvent.blur(date)
    expect(dispatch).not.toHaveBeenCalled()
    expect(date).toHaveValue('2026-11-20')
    expect(node().scheduled).toBe('2026-11-20 Fri')
  })

  it('Clear sets the timestamp to null', async () => {
    const { node } = await setup({ scheduled: '2026-11-27 Fri 14:00 +1w' })
    fireEvent.click(within(group('Scheduled')).getByRole('button', { name: 'Clear' }))
    expect(node().scheduled).toBeNull()
    expect(screen.getByLabelText('Scheduled date')).toHaveValue('')
  })

  it('Escape anywhere in the picker calls onClose; so does Done', async () => {
    const { onClose } = await setup()
    fireEvent.keyDown(screen.getByLabelText('Tags'), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Done' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('is a bottom sheet on a coarse pointer and a popover otherwise', async () => {
    window.matchMedia = vi.fn(() => ({ matches: true, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList)
    await setup()
    expect(dialog()).toHaveClass('picker', 'picker--sheet')
  })

  it('is a popover on a fine pointer', async () => {
    await setup()
    expect(dialog()).toHaveClass('picker', 'picker--popover')
  })
})
