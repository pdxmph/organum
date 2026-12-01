import { useLayoutEffect } from 'react'
import { keyLabel } from '@/keyLabels'
import { useNavigate } from 'react-router-dom'
import { liveLog } from '@/model/log'
import { isNoteFocus } from '@/store/store'
import { useStore, useStoreContext } from '@/store/useStore'
import { closePanel } from './editorActions'
import { Entry } from './LogDrawer'
import { onNoteKeyDown } from './rowKeys'
import { ShownTitle } from '@/editor/useLinkTitles'

/**
 * Ctrl+Opt+J: one row's notes, docked beside the outline. The drawer, bigger:
 * while it shows row X, X's own drawer renders only its line, so each note has
 * one editable. The root carries data-node-id so the caret finds a note here.
 * Its notes run the drawer's keys, contained: Up and Down stop at the ends,
 * Escape and Ctrl+Opt+J close the panel.
 */
export function NotesPanel({ id }: { id: string }) {
  const store = useStoreContext()
  const node = useStore(store, (s) => s.tree.nodes.get(id))
  const focus = useStore(store, (s) => s.focus)
  const navigate = useNavigate()
  const focusedEntry = isNoteFocus(focus) && focus.id === id ? focus.entryId : null
  const vanished = !!node && focusedEntry !== null && !liveLog(node).some((n) => n.id === focusedEntry)

  // The note under the caret gone (a pulled delete, an undo): the caret goes to the row's title.
  useLayoutEffect(() => {
    if (!vanished) return
    const title = store.tree.nodes.get(id)?.title ?? ''
    store.setFocus({ id, field: 'title', offset: title.length })
  }, [store, id, vanished])

  if (!node) return null
  const notes = liveLog(node)
  return (
    <aside
      className="notes-panel side-panel"
      data-node-id={id}
      role="complementary"
      aria-label="Notes"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        const el = e.target as HTMLElement
        if (el.dataset.field !== 'note') return
        onNoteKeyDown(e, el, { store, navigate, node: store.tree.nodes.get(id) ?? node, depth: 0, contained: true })
      }}
    >
      <header className="notes-panel-head">
        <h2>
          <ShownTitle title={node.title} />
        </h2>
        <button type="button" className="notes-panel-close" aria-label="Close notes" onClick={() => closePanel(store, { toNote: false })}>
          ×
        </button>
      </header>
      {notes.length === 0 ? (
        <p className="notes-panel-empty">No notes yet. {keyLabel('Opt+J')} adds one.</p>
      ) : (
        <>
          <p className="notes-panel-count">{notes.length === 1 ? '1 note' : `${notes.length} notes`}</p>
          {notes.map((entry) => (
            <Entry
              key={entry.id}
              nodeId={id}
              entry={entry}
              focused={entry.id === focusedEntry}
              onFocus={(f) => {
                if (f.field !== 'note') return
                // Already the focus (a placed offset): setting it again would send the caret to the end.
                const cur = store.focus
                if (isNoteFocus(cur) && cur.id === id && cur.entryId === f.entryId) return
                store.setFocus({ kind: 'note', id, entryId: f.entryId })
              }}
            />
          ))}
        </>
      )}
    </aside>
  )
}
