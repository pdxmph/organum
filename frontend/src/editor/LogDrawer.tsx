import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { liveLog, type StoredLogEntry } from '@/model/log'
import type { Node } from '@/model/types'
import { useDensity } from '@/density'
import { useStoreContext } from '@/store/useStore'
import { readPlainText, toggleCheckbox } from './bodyText'
import { BodyView } from './BodyView'
import { Editable } from './Editable'
import { closePanel, liveFocus } from './editorActions'
import type { RowFocus } from './Outline'
import { settleNote } from './rowKeys'

type Props = {
  node: Node
  /** Whether the drawer is open (store.openDrawers). */
  open: boolean
  /** Whether the row holds the caret, in any field or note. */
  rowFocused: boolean
  /** The note holding the caret, if one of this row's does. */
  focusedEntry: string | null
  onFocus: (focus: RowFocus) => void
  /** The notes panel shows this row's notes: render the line only, so each note has one editable. */
  entriesHidden?: boolean
}

/**
 * A row's log: the drawer line (`▸ Log · n`, live notes only) and, open, the
 * notes oldest first, each its stamp then its text. In Calm the line shows
 * only while the row holds the caret or the drawer is open; in Full, always.
 */
export function LogDrawer({ node, open, rowFocused, focusedEntry, onFocus, entriesHidden = false }: Props) {
  const store = useStoreContext()
  const { density } = useDensity()
  const notes = useMemo(() => liveLog(node), [node])
  if (!open && !rowFocused && density === 'calm') return null
  return (
    <div className={open ? 'log-drawer log-drawer--open' : 'log-drawer'}>
      <button type="button" className="log-line" aria-expanded={open} onClick={() => (store.notesPanel === node.id ? closePanel(store, { toNote: false }) : store.toggleDrawer(node.id))}>
        <span className="log-caret" aria-hidden="true">
          {open ? '▾' : '▸'}
        </span>
        Log · {notes.length}
      </button>
      {open &&
        !entriesHidden &&
        notes.map((entry) => (
          <Entry key={entry.id} nodeId={node.id} entry={entry} focused={entry.id === focusedEntry} onFocus={onFocus} />
        ))}
    </div>
  )
}

type EntryProps = {
  nodeId: string
  entry: StoredLogEntry
  focused: boolean
  onFocus: (focus: RowFocus) => void
}

/** One note: the stamp (not editable), then the text, editable while it holds the caret and rendered markup otherwise. */
export function Entry({ nodeId, entry, focused, onFocus }: EntryProps) {
  const store = useStoreContext()
  const ref = useRef<HTMLDivElement>(null)
  return (
    <div ref={ref} className="log-entry" data-entry-id={entry.id}>
      <span className="log-stamp">{entry.at}</span>
      {focused ? (
        <NoteText nodeId={nodeId} entry={entry} entryRef={ref} onFocus={onFocus} />
      ) : (
        <BodyView
          className="log-text"
          text={entry.text}
          onPlace={(offset) => store.setFocus({ kind: 'note', id: nodeId, entryId: entry.id, offset })}
          onToggle={(start) => store.setNoteText(nodeId, entry.id, toggleCheckbox(entry.text, start))}
        />
      )}
      <button
        type="button"
        className="log-delete"
        aria-label="Delete note"
        // The caret stays where it is until the note goes.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          // Typing not yet in the store goes in first, so one undo brings the note back as typed.
          if (focused) liveFocus(store)
          settleNote(store, nodeId, entry.id, '')
          if (focused) {
            const title = store.tree.nodes.get(nodeId)?.title ?? ''
            store.setFocus({ id: nodeId, field: 'title', offset: title.length })
          }
        }}
      >
        ×
      </button>
    </div>
  )
}

type NoteTextProps = {
  nodeId: string
  entry: StoredLogEntry
  entryRef: RefObject<HTMLDivElement | null>
  onFocus: (focus: RowFocus) => void
}

/**
 * A note's text while it holds the caret. The DOM owns the text, as in any
 * Editable; the store gets it when the caret leaves (settleNote: an empty
 * note goes). Leaving is a blur, or this field unmounting with the caret
 * still in it (the caret moved by a key, a route change), which fires no blur.
 */
function NoteText({ nodeId, entry, entryRef, onFocus }: NoteTextProps) {
  const store = useStoreContext()
  const hasFocus = useRef(false)

  useEffect(() => {
    const el = entryRef.current?.querySelector<HTMLElement>('[data-field="note"]')
    if (!el) return
    return () => {
      // Passive cleanup runs after the element left the page; a StrictMode re-run leaves it there.
      if (!hasFocus.current || el.isConnected) return
      hasFocus.current = false
      settleNote(store, nodeId, entry.id, readPlainText(el))
    }
  }, [store, nodeId, entry.id, entryRef])

  return (
    <Editable
      text={entry.text}
      field="note"
      label="Note"
      className="row-body log-text"
      // Written on leaving, not per keystroke.
      onText={() => {}}
      onFocus={() => {
        hasFocus.current = true
        onFocus({ id: nodeId, field: 'note', entryId: entry.id })
      }}
      onLeave={(text, el) => {
        // The window losing focus blurs the field but leaves it the active element: the caret has not
        // left, so the text is kept but an empty note stays.
        if (el.ownerDocument.activeElement === el) {
          if (text !== '') settleNote(store, nodeId, entry.id, text)
          return
        }
        hasFocus.current = false
        settleNote(store, nodeId, entry.id, text)
      }}
    />
  )
}
