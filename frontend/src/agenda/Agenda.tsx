import { useCallback, useMemo, useRef } from 'react'
import { agendaLabel } from './label'
import { useNavigate } from 'react-router-dom'
import { agendaView, openView, tagView, type AgendaItem, type Seen } from '@/model/agenda'
import { shortDate } from '@/model/orgDate'
import { isActive, type Node } from '@/model/types'
import { StateChip } from '@/editor/StateChip'
import { useStore, useStoreContext } from '@/store/useStore'
import { useToday } from './useToday'
import { ViewsNav } from './ViewsNav'
import { ShownTitle } from '@/editor/useLinkTitles'
import { useViewFocus } from '@/viewFocus'

type View = 'agenda' | 'open' | 'tag'

/**
 * The Agenda (`/`) and Open (`/open`) views: one list of sections, each a
 * heading and its rows. A row's chip cycles the state in place; its title
 * opens the row in the outline.
 */
export function Agenda({ view, tag }: { view: View; tag?: string }) {
  const store = useStoreContext()
  const navigate = useNavigate()
  const tree = useStore(store, (s) => s.tree)
  // Which states are open decides what the views hold (issue #39).
  const states = useStore(store, (s) => s.todoStates)
  const day = useToday()
  const pageRef = useViewFocus<HTMLElement>()

  // Rows seen since mount, so a row cycled to done (or none) stays put until the view is left.
  const seenAgenda = useRef(new Map<string, Seen<AgendaItem>>())
  const seenOpen = useRef(new Map<string, Seen<Node>>())
  // The nodes cycled here: only these stay once closed; a row closed elsewhere (a sync, another device) leaves.
  const cycled = useRef(new Set<string>())
  const seenDay = useRef(day)
  const seenView = useRef(view)

  const sections = useMemo(() => {
    // The router reuses this instance between `/` and `/open`: switching views is leaving one, so its kept rows go.
    if (seenView.current !== view) {
      seenAgenda.current.clear()
      seenOpen.current.clear()
      cycled.current.clear()
      seenView.current = view
    }
    if (view === 'open') return openView(tree, seenOpen.current, cycled.current)
    if (view === 'tag') return tagView(tree, tag ?? '')
    // A new day re-sections everything: yesterday's kept rows have no place in it.
    if (seenDay.current !== day) {
      seenAgenda.current.clear()
      cycled.current.clear()
      seenDay.current = day
    }
    return agendaView(tree, day, seenAgenda.current, cycled.current)
    // `states` is read through isActive's registry; listed so a change re-sections.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, tag, tree, day, states])

  /** As zoomIn does: navigate, then focus, so the outline places the caret once the row mounts. */
  const openRow = useCallback(
    (id: string) => {
      const parent = store.tree.effectiveParent(id)
      navigate(parent === null ? '/outline' : `/n/${parent}`)
      store.setFocus({ id, field: 'title', offset: 0 })
    },
    [store, navigate],
  )

  const cycle = useCallback(
    (id: string) => {
      cycled.current.add(id)
      store.dispatch({ type: 'cycleTodo', id })
    },
    [store],
  )

  return (
    <main className="agenda" ref={pageRef} tabIndex={-1} data-view-focus>
      <div className="agenda-page">
        <ViewsNav />
        {view === 'tag' && <h1 className="view-title">:{tag}:</h1>}
        {view === 'open' && sections.length === 0 && <p className="agenda-empty">No open tasks.</p>}
        {view === 'tag' && sections.length === 0 && <p className="agenda-empty">Nothing tagged {tag}.</p>}
        {sections.map((s) => (
          <section key={s.key}>
            <h2 className={s.head ? (isActive(s.head.todo) ? 'agenda-head' : 'agenda-head row--done') : undefined}>
              {s.head ? (
                <>
                  <StateChip todo={s.head.todo} label={s.head.todo ?? 'none'} onCycle={() => cycle(s.head!.id)} />
                  <button type="button" className="agenda-title" onClick={() => openRow(s.head!.id)}>
                    <ShownTitle title={s.title} />
                  </button>
                </>
              ) : (
                s.title
              )}
              {s.date && (
                <>
                  {' '}
                  <span className="agenda-date">{shortDate(s.date)}</span>
                </>
              )}
            </h2>
            {s.rows.length === 0 ? (
              !s.head && <p className="agenda-empty">Nothing scheduled.</p>
            ) : (
              <ul>
                {s.rows.map((row) => (
                  <li
                    key={row.key}
                    className={isActive(row.node.todo) ? 'agenda-row' : 'agenda-row row--done'}
                    data-node-id={row.node.id}
                    data-depth={row.depth}
                    style={row.depth > 0 ? { paddingLeft: `${row.depth * 1.25}rem` } : undefined}
                  >
                    <StateChip
                      todo={row.node.todo}
                      label={row.node.todo ?? 'none'}
                      onCycle={() => cycle(row.node.id)}
                    />
                    <button type="button" className="agenda-title" onClick={() => openRow(row.node.id)}>
                      <ShownTitle title={row.node.title} />
                    </button>
                    {row.crumb && <span className="agenda-crumb">{row.crumb}</span>}
                    {agendaLabel(row.note) && (
                      <span className="agenda-note" data-kind={row.kind} data-overdue={row.overdue || undefined}>
                        {agendaLabel(row.note)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </main>
  )
}
