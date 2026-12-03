import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { addDays, formatOrgTimestamp, today } from '@/model/orgDate'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { Agenda } from './Agenda'

function LocationProbe() {
  return <div data-testid="location">{useLocation().pathname}</div>
}

/** One top-level node `Project` holding a TODO child `Call the bank` with a deadline today. */
async function seeded() {
  const store = await Store.boot(null)
  store.dispatch({ type: 'createChild', parentId: null, title: 'Project' })
  const project = store.focus!.id
  store.dispatch({ type: 'createChild', parentId: project, title: 'Call the bank' })
  const task = store.focus!.id
  store.dispatch({ type: 'setTodo', id: task, todo: 'TODO' })
  store.dispatch({ type: 'setTaskField', id: task, field: 'deadline', value: formatOrgTimestamp({ date: today() }) })
  store.setFocus(null)
  return { store, project, task }
}

function TagRoute() {
  const { tag } = useParams()
  return <Agenda view="tag" tag={tag ?? ''} />
}

function renderAt(store: Store, path: string) {
  return render(
    <StoreContext.Provider value={store}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<Agenda view="agenda" />} />
          <Route path="/open" element={<Agenda view="open" />} />
          <Route path="/tag/:tag" element={<TagRoute />} />
          <Route path="*" element={null} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </StoreContext.Provider>,
  )
}

const section = (name: string | RegExp) => screen.getByRole('heading', { level: 2, name }).closest('section')!
const rowOf = (container: HTMLElement, id: string) => container.querySelector<HTMLElement>(`.agenda-row[data-node-id="${id}"]`)

describe('Agenda', () => {
  it('shows the Views nav with the current view marked', async () => {
    const { store } = await seeded()
    renderAt(store, '/')
    const nav = screen.getByRole('navigation', { name: 'Views' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((a) => [a.textContent || a.getAttribute('aria-label'), a.getAttribute('href')])).toEqual([
      ['Agenda', '/'],
      ['Open', '/open'],
      ['Log', '/log'],
      ['Outline', '/outline'],
      ['Keys', '/help'],
      ['Settings', '/settings'],
    ])
    expect(within(nav).getByRole('link', { name: 'Agenda' })).toHaveAttribute('aria-current', 'page')
    expect(within(nav).getByRole('link', { name: 'Open' })).not.toHaveAttribute('aria-current')
  })

  it('renders Today with the row: chip, title, crumb and note', async () => {
    const { store, task } = await seeded()
    const { container } = renderAt(store, '/')
    const todaySection = section(/^Today/)
    expect(within(todaySection).getByRole('heading', { level: 2 }).querySelector('.agenda-date')).not.toBeNull()
    const row = rowOf(container, task)!
    expect(todaySection).toContainElement(row)
    expect(within(row).getByRole('button', { name: /^State: TODO/ })).toHaveTextContent('TODO')
    expect(row.querySelector('.agenda-title')).toHaveTextContent('Call the bank')
    expect(row.querySelector('.agenda-crumb')).toHaveTextContent('Project')
    expect(row.querySelector('.agenda-note')).toHaveTextContent(/^Deadline$/)
    // Empty days other than Today are not rendered.
    expect(container.querySelectorAll('section')).toHaveLength(1)
  })

  it('annotates overdue and timed items', async () => {
    const { store, task } = await seeded()
    store.dispatch({ type: 'setTaskField', id: task, field: 'deadline', value: formatOrgTimestamp({ date: addDays(today(), -3) }) })
    store.dispatch({
      type: 'setTaskField',
      id: task,
      field: 'scheduled',
      value: formatOrgTimestamp({ date: addDays(today(), 1), time: '14:00' }),
    })
    renderAt(store, '/')
    const overdue = within(section('Overdue')).getByText('Due 3 days ago')
    expect(overdue).toHaveAttribute('data-kind', 'deadline')
    expect(overdue).toHaveAttribute('data-overdue')
    const tomorrow = within(section(/^Tomorrow/)).getByText('14:00')
    expect(tomorrow).toHaveAttribute('data-kind', 'scheduled')
    expect(tomorrow).not.toHaveAttribute('data-overdue')
    expect(within(section(/^Today/)).getByText('Nothing scheduled.')).toBeInTheDocument()
  })

  it('a cycled row stays where it is, done, and again when cycled to none (Review Focus 3)', async () => {
    const { store, task } = await seeded()
    const { container } = renderAt(store, '/')
    fireEvent.click(within(rowOf(container, task)!).getByRole('button', { name: /^State:/ }))
    expect(store.tree.nodes.get(task)!.todo).toBe('DONE')
    let row = rowOf(container, task)
    expect(row).not.toBeNull()
    expect(row).toHaveClass('row--done')
    expect(section(/^Today/)).toContainElement(row)
    expect(within(row!).getByRole('button', { name: /^State:/ })).toHaveTextContent('DONE')

    fireEvent.click(within(row!).getByRole('button', { name: /^State:/ }))
    expect(store.tree.nodes.get(task)!.todo).toBeNull()
    row = rowOf(container, task)
    expect(row).not.toBeNull()
    expect(row).toHaveClass('row--done')
    expect(screen.queryByText('Nothing scheduled.')).toBeNull()

    // Back to TODO: an ordinary row again, still once.
    fireEvent.click(within(row!).getByRole('button', { name: /^State:/ }))
    expect(store.tree.nodes.get(task)!.todo).toBe('TODO')
    expect(container.querySelectorAll(`.agenda-row[data-node-id="${task}"]`)).toHaveLength(1)
    expect(rowOf(container, task)).not.toHaveClass('row--done')
  })

  it('leaving the view drops its kept rows: / -> /open -> / (the router reuses the instance)', async () => {
    const { store, task } = await seeded()
    const { container } = renderAt(store, '/')
    fireEvent.click(within(rowOf(container, task)!).getByRole('button', { name: /^State:/ }))
    expect(rowOf(container, task)).toHaveClass('row--done')
    const nav = () => screen.getByRole('navigation', { name: 'Views' })
    fireEvent.click(within(nav()).getByRole('link', { name: 'Open' }))
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/open$/)
    expect(rowOf(container, task)).toBeNull()
    expect(screen.getByText('No open tasks.')).toBeInTheDocument()
    fireEvent.click(within(nav()).getByRole('link', { name: 'Agenda' }))
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/$/)
    expect(rowOf(container, task)).toBeNull()
    expect(within(section(/^Today/)).getByText('Nothing scheduled.')).toBeInTheDocument()
  })

  it('leaving the Open view drops its kept rows: /open -> / -> /open', async () => {
    const { store, task } = await seeded()
    const { container } = renderAt(store, '/open')
    fireEvent.click(within(rowOf(container, task)!).getByRole('button', { name: /^State:/ }))
    expect(rowOf(container, task)).toHaveClass('row--done')
    const nav = () => screen.getByRole('navigation', { name: 'Views' })
    fireEvent.click(within(nav()).getByRole('link', { name: 'Agenda' }))
    expect(rowOf(container, task)).toBeNull()
    fireEvent.click(within(nav()).getByRole('link', { name: 'Open' }))
    expect(rowOf(container, task)).toBeNull()
    expect(screen.getByText('No open tasks.')).toBeInTheDocument()
  })

  it('a sticky row goes when its node is deleted', async () => {
    const { store, task } = await seeded()
    const { container } = renderAt(store, '/')
    fireEvent.click(within(rowOf(container, task)!).getByRole('button', { name: /^State:/ }))
    expect(rowOf(container, task)).not.toBeNull()
    act(() => {
      store.dispatch({ type: 'deleteNode', id: task })
    })
    expect(store.tree.nodes.get(task)!.deleted_at).not.toBeNull()
    expect(rowOf(container, task)).toBeNull()
    expect(screen.getByText('Nothing scheduled.')).toBeInTheDocument()
  })

  it('a row closed elsewhere while the page is open leaves (a sync, another device, the MCP)', async () => {
    const { store, task } = await seeded()
    const { container } = renderAt(store, '/')
    expect(rowOf(container, task)).not.toBeNull()
    act(() => {
      store.dispatch({ type: 'setTodo', id: task, todo: 'DONE' })
    })
    expect(rowOf(container, task)).toBeNull()
    expect(screen.getByText('Nothing scheduled.')).toBeInTheDocument()
  })

  it('a done task not seen since mount is not shown', async () => {
    const { store, task } = await seeded()
    store.dispatch({ type: 'cycleTodo', id: task })
    const { container } = renderAt(store, '/')
    expect(rowOf(container, task)).toBeNull()
    expect(screen.getByText('Nothing scheduled.')).toBeInTheDocument()
  })

  it('tapping the title opens its parent with the row focused', async () => {
    const { store, project, task } = await seeded()
    const { container } = renderAt(store, '/')
    fireEvent.click(rowOf(container, task)!.querySelector('.agenda-title')!)
    expect(screen.getByTestId('location')).toHaveTextContent(`/n/${project}`)
    expect(store.focus).toEqual({ id: task, field: 'title', offset: 0 })
  })

  it('tapping a top-level task opens the root outline', async () => {
    const { store, project } = await seeded()
    store.dispatch({ type: 'setTodo', id: project, todo: 'NEXT' })
    store.dispatch({ type: 'setTaskField', id: project, field: 'scheduled', value: formatOrgTimestamp({ date: today() }) })
    store.setFocus(null)
    const { container } = renderAt(store, '/')
    const row = rowOf(container, project)!
    expect(row.querySelector('.agenda-crumb')).toBeNull()
    // Scheduled under its own day: the day heading says it, so no note.
    expect(row.querySelector('.agenda-note')).toBeNull()
    fireEvent.click(row.querySelector('.agenda-title')!)
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/outline$/)
    expect(store.focus).toEqual({ id: project, field: 'title', offset: 0 })
  })

  it('the Open view groups the row under Project', async () => {
    const { store, task } = await seeded()
    const { container } = renderAt(store, '/open')
    const group = section('Project')
    const row = rowOf(container, task)!
    expect(group).toContainElement(row)
    expect(row.querySelector('.agenda-title')).toHaveTextContent('Call the bank')
    // Ancestors below the head only: none here.
    expect(row.querySelector('.agenda-crumb')).toBeNull()
    expect(within(screen.getByRole('navigation', { name: 'Views' })).getByRole('link', { name: 'Open' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('a top-level task is its group’s heading, chip and all, not a row repeating it', async () => {
    const { store, project, task } = await seeded()
    store.dispatch({ type: 'setTodo', id: project, todo: 'NEXT' })
    const { container } = renderAt(store, '/open')
    const group = section(/Project$/)
    expect(rowOf(container, project)).toBeNull()
    const heading = within(group).getByRole('heading', { level: 2 })
    expect(within(heading).getByRole('button', { name: 'State: NEXT. Cycle' })).toBeInTheDocument()
    // Children of the heading sit flush under it, as under a plain heading.
    expect(rowOf(container, task)!.style.paddingLeft).toBe('')
    // The heading's chip cycles the project; it stays as the heading, done.
    fireEvent.click(within(heading).getByRole('button', { name: 'State: NEXT. Cycle' }))
    expect(store.tree.nodes.get(project)!.todo).toBeNull()
    expect(within(section(/Project$/)).getByRole('heading', { level: 2 })).toHaveClass('row--done')
    expect(container.querySelectorAll('section')).toHaveLength(1)
  })

  it('the Open view keeps a done row in its group, even the group’s last', async () => {
    const { store, task } = await seeded()
    const { container } = renderAt(store, '/open')
    fireEvent.click(within(rowOf(container, task)!).getByRole('button', { name: /^State:/ }))
    expect(store.tree.nodes.get(task)!.todo).toBe('DONE')
    expect(section('Project')).toContainElement(rowOf(container, task))
    expect(rowOf(container, task)).toHaveClass('row--done')
    expect(screen.queryByText('No open tasks.')).toBeNull()
  })

  it('the Open view crumbs ancestors below the head', async () => {
    const { store, project, task } = await seeded()
    store.dispatch({ type: 'createChild', parentId: task, title: 'Find the card' })
    const sub = store.focus!.id
    store.dispatch({ type: 'setTodo', id: sub, todo: 'WAITING' })
    store.setFocus(null)
    const { container } = renderAt(store, '/open')
    // The parent is a row above, so the sub-task indents under it instead of repeating it as a crumb.
    expect(rowOf(container, sub)!.querySelector('.agenda-crumb')).toBeNull()
    expect(rowOf(container, sub)!.style.paddingLeft).toBe('1.25rem')
    expect(rowOf(container, task)!.style.paddingLeft).toBe('')
    // Both rows in the one group headed by Project, in outline order.
    expect([...section('Project').querySelectorAll('.agenda-row')].map((li) => li.getAttribute('data-node-id'))).toEqual([
      task,
      sub,
    ])
    expect(container.querySelectorAll('section')).toHaveLength(1)
    expect(project).not.toBe(task)
  })

  it('the Open view crumbs a parent that is not a task, and indents below it', async () => {
    const { store, task } = await seeded()
    store.dispatch({ type: 'setTodo', id: task, todo: null })
    store.dispatch({ type: 'createChild', parentId: task, title: 'Find the card' })
    const sub = store.focus!.id
    store.dispatch({ type: 'setTodo', id: sub, todo: 'TODO' })
    store.setFocus(null)
    const { container } = renderAt(store, '/open')
    expect(rowOf(container, task)).toBeNull()
    expect(rowOf(container, sub)!.querySelector('.agenda-crumb')).toHaveTextContent(/^Call the bank$/)
    expect(rowOf(container, sub)!.style.paddingLeft).toBe('1.25rem')
  })

  it('an empty store reads Nothing scheduled. and No open tasks.', async () => {
    const store = await Store.boot(null)
    const { unmount } = renderAt(store, '/')
    expect(within(section(/^Today/)).getByText('Nothing scheduled.')).toBeInTheDocument()
    unmount()
    renderAt(store, '/open')
    expect(screen.getByText('No open tasks.')).toBeInTheDocument()
  })
})

describe('Tag page', () => {
  it('lists everything carrying the tag, tasks or not, grouped like Open; empty otherwise', async () => {
    const { store, project, task } = await seeded()
    store.dispatch({ type: 'setTaskField', id: task, field: 'tags', value: ['work'] })
    store.dispatch({ type: 'createChild', parentId: null, title: 'Prose' })
    const prose = store.focus!.id
    store.dispatch({ type: 'setTaskField', id: prose, field: 'tags', value: ['work', 'home'] })
    store.setFocus(null)
    const { container } = renderAt(store, '/tag/work')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(':work:')
    expect(rowOf(container, task)).not.toBeNull()
    expect(section('Project')).toContainElement(rowOf(container, task))
    expect(within(section(/Prose$/)).getByRole('heading', { level: 2 })).toBeInTheDocument()
    expect(rowOf(container, project)).toBeNull()
    cleanup()
    renderAt(store, '/tag/nothing')
    expect(screen.getByText('Nothing tagged nothing.')).toBeInTheDocument()
  })
})
