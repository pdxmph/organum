import { render as rtlRender } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { newNode, type Node } from '@/model/types'
import { HeadlineTags, PriorityCookie, TaskMeta } from './TaskMeta'

const node = (partial: Partial<Node>) => newNode({ id: 'n', ...partial })
const render = (ui: ReactElement) => rtlRender(<MemoryRouter>{ui}</MemoryRouter>)

describe('TaskMeta', () => {
  it('renders nothing for a prose node', () => {
    const { container } = render(<TaskMeta node={node({ title: 'prose' })} />)
    expect(container.innerHTML).toBe('')
  })

  it('renders nothing under a headline that has only a priority and tags', () => {
    const { container } = render(<TaskMeta node={node({ todo: 'TODO', priority: 'A', tags: ['work'] })} />)
    expect(container.innerHTML).toBe('')
  })

  it('renders the priority cookie and the tags for the headline', () => {
    const cookie = render(<PriorityCookie node={node({ priority: 'A' })} />)
    expect(cookie.container.textContent).toBe('[#A]')
    const tags = render(<HeadlineTags node={node({ tags: ['work', 'home'] })} />)
    expect([...tags.container.querySelectorAll('a.meta-tag')].map((el) => [el.textContent, el.getAttribute('href')])).toEqual([
      ['work', '/tag/work'],
      ['home', '/tag/home'],
    ])
    expect(render(<HeadlineTags node={node({})} />).container.innerHTML).toBe('')
  })

  it('renders scheduled and deadline, in order', () => {
    const { container } = render(
      <TaskMeta
        node={node({
          todo: 'TODO',
          priority: 'A',
          tags: ['work', 'home'],
          scheduled: '2026-11-27 Fri 14:00 +1w',
          deadline: '2026-11-30 Mon',
        })}
      />,
    )
    const meta = container.querySelector('.task-meta')!
    expect(meta).not.toBeNull()
    expect([...meta.children].map((el) => [el.className, el.textContent])).toEqual([
      ['meta-date meta-date--scheduled', 'SCHEDULED Fri 27 Nov 14:00 +1w'],
      ['meta-date meta-date--deadline', 'DEADLINE Mon 30 Nov'],
    ])
    const times = [...meta.querySelectorAll('time')].map((t) => t.getAttribute('datetime'))
    expect(times).toEqual(['2026-11-27', '2026-11-30'])
  })

  it('shows an unparseable timestamp verbatim', () => {
    const { container } = render(<TaskMeta node={node({ todo: 'TODO', deadline: 'whenever' })} />)
    expect(container.querySelector('.meta-date--deadline')!.textContent).toBe('DEADLINE whenever')
    expect(container.querySelector('time')).toBeNull()
  })

  it('shows CLOSED only when the todo is done', () => {
    const closed = '2026-11-20 Fri 09:30'
    const done = render(<TaskMeta node={node({ todo: 'DONE', closed })} />)
    expect(done.container.querySelector('.meta-date--closed')!.textContent).toBe('CLOSED Fri 20 Nov 09:30')
    done.unmount()
    const active = render(<TaskMeta node={node({ todo: 'TODO', closed })} />)
    expect(active.container.innerHTML).toBe('')
  })
})
