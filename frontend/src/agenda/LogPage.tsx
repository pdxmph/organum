import { useCallback, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { logDays } from '@/model/logView'
import { BodyView } from '@/editor/BodyView'
import { shortDate } from '@/model/orgDate'
import { useStore, useStoreContext } from '@/store/useStore'
import { ViewsNav } from './ViewsNav'
import { ShownTitle } from '@/editor/useLinkTitles'
import { useViewFocus } from '@/viewFocus'

const noop = () => {}

/**
 * The Log view (`/log`): every note, newest first, grouped by day under the
 * Agenda's headings. Each item is its time, its node's title, the node's
 * top-level head (muted, as Open names it) and the note's text with inline
 * markup. Read-only, rebuilt from the tree on every change; tapping a title
 * opens the row in the outline with its drawer open and the note focused.
 */
export function LogPage() {
  const store = useStoreContext()
  const navigate = useNavigate()
  const tree = useStore(store, (s) => s.tree)
  const days = useMemo(() => logDays(tree), [tree])
  const pageRef = useViewFocus<HTMLElement>()

  /** As the Agenda opens a row: navigate to its parent's view, then focus, so the outline places the caret once the row mounts. */
  const openNote = useCallback(
    (id: string, entryId: string) => {
      const parent = store.tree.effectiveParent(id)
      navigate(parent === null ? '/outline' : `/n/${parent}`)
      store.setFocus({ kind: 'note', id, entryId })
    },
    [store, navigate],
  )

  return (
    <main className="agenda" ref={pageRef} tabIndex={-1} data-view-focus>
      <div className="agenda-page">
        <ViewsNav />
        {days.length === 0 && <p className="agenda-empty">No notes.</p>}
        {days.map((day) => (
          <section key={day.date}>
            <h2>{shortDate(day.date)}</h2>
            <ul>
              {day.items.map(({ node, entry, time, head }) => (
                <li key={`${node.id}:${entry.id}`} className="agenda-row" data-node-id={node.id} data-entry-id={entry.id}>
                  {time && (
                    <time className="agenda-date" dateTime={`${day.date}T${time}`}>
                      {time}
                    </time>
                  )}
                  <button type="button" className="agenda-title" onClick={() => openNote(node.id, entry.id)}>
                    <ShownTitle title={node.title} />
                  </button>
                  {head && (
                    <span className="agenda-note">
                      <ShownTitle title={head.title} />
                    </span>
                  )}
                  <BodyView text={entry.text} onPlace={noop} onToggle={noop} className="log-item-text" />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  )
}
