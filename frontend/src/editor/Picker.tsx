import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { parseOrgTimestamp, setDatePart } from '@/model/orgDate'
import { allStates } from '@/model/todoStates'
import { PRIORITIES, type Node } from '@/model/types'
import { useStore, useStoreContext } from '@/store/useStore'
import { wasArchived } from '@/model/archive'
import { useCoarsePointer } from './coarsePointer'
import { archive } from './editorActions'
import { parseTags } from './tags'

/** Space kept between the popover and the row, and between it and the viewport's edges, in px. */
const GAP = 4
const MARGIN = 8

type Props = { nodeId: string; onClose: () => void }

/**
 * The task picker: state, priority, tags, scheduled and deadline for one
 * node. Every change dispatches at once, one undo step each; Escape or Done closes it.
 * A bottom sheet above the mobile toolbar on a coarse pointer, a popover under the row otherwise.
 */
export function Picker({ nodeId, onClose }: Props) {
  const store = useStoreContext()
  const node = useStore(store, (s) => s.tree.nodes.get(nodeId))
  const states = useStore(store, (s) => s.todoStates)
  const coarse = useCoarsePointer()
  // The mobile toolbar shows while a row is focused, and it already clears the home indicator.
  const overToolbar = useStore(store, (s) => s.focus !== null)
  const ref = useRef<HTMLDivElement>(null)

  // Under the row's line, read once on open, kept inside the viewport (above
  // the row when there is no room below). Written to the element before the
  // first paint, not through state: a hidden first render could not take focus.
  useLayoutEffect(() => {
    const el = ref.current
    if (coarse || !el) return
    // The row's line, or the zoomed heading's when the picker is for the zoomed node.
    const line = document.querySelector(`[data-node-id="${nodeId}"] .row-line, [data-zoom-id="${nodeId}"] .row-line`)
    if (!line) return
    const row = line.getBoundingClientRect()
    const { width, height } = el.getBoundingClientRect()
    let top = row.bottom + GAP
    if (top + height > window.innerHeight - MARGIN) top = Math.max(MARGIN, row.top - GAP - height)
    const left = Math.max(MARGIN, Math.min(row.left, window.innerWidth - MARGIN - width))
    el.style.top = `${top}px`
    el.style.left = `${left}px`
    // Once on open (Outline keys the picker by its node); the popover does not follow scrolling.
  }, [coarse, nodeId])

  // Focus comes into the picker (store.focus stays on the row), so Escape and Tab work here.
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
  }, [])

  if (!node || node.deleted_at !== null) return null

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    onClose()
  }

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Task"
      // Focusable itself: WebKit does not focus a clicked button, and a press
      // inside must keep focus in the dialog (or the outline would let go of the row).
      tabIndex={-1}
      className={coarse ? `picker picker--sheet${overToolbar ? '' : ' picker--bare'}` : 'picker picker--popover'}
      onKeyDown={onKeyDown}
    >
      <div role="group" aria-label="State" className="picker-buttons">
        {/* A state no longer in the list still shows while the node carries it. */}
        {[null, ...allStates(states), ...(node.todo !== null && !allStates(states).includes(node.todo) ? [node.todo] : [])].map((todo) => (
          <button
            key={todo ?? 'none'}
            type="button"
            aria-pressed={node.todo === todo}
            onClick={() => store.dispatch({ type: 'setTodo', id: node.id, todo })}
          >
            {todo ?? 'None'}
          </button>
        ))}
      </div>
      <div role="group" aria-label="Priority" className="picker-buttons">
        <span className="picker-label" aria-hidden="true">
          Priority
        </span>
        {[null, ...PRIORITIES].map((priority) => (
          <button
            key={priority ?? 'none'}
            type="button"
            aria-pressed={node.priority === priority}
            onClick={() => store.dispatch({ type: 'setTaskField', id: node.id, field: 'priority', value: priority })}
          >
            {priority ?? 'None'}
          </button>
        ))}
      </div>
      <TagsField node={node} />
      <DateField node={node} field="scheduled" label="Scheduled" />
      <DateField node={node} field="deadline" label="Deadline" />
      <div className="picker-footer">
        <button
          type="button"
          className="picker-archive"
          onClick={() => {
            onClose()
            archive({ store, focus: { id: node.id, field: 'title', offset: 0 } })
          }}
        >
          {wasArchived(node) ? 'Dearchive' : 'Archive'}
        </button>
        <button type="button" className="picker-done" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  )
}

/** The tags as text; committed (through parseTags) on blur and Enter, not per keystroke. */
function TagsField({ node }: { node: Node }) {
  const store = useStoreContext()
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    setDraft(null)
    store.dispatch({ type: 'setTaskField', id: node.id, field: 'tags', value: parseTags(draft) })
  }
  return (
    <label className="picker-row">
      <span className="picker-label">Tags</span>
      <input
        type="text"
        className="picker-tags"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        value={draft ?? node.tags.join(' ')}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          commit()
        }}
      />
    </label>
  )
}

/** A date whose year has all four digits typed (no year below 1000 is one a person means). */
const fullYear = (date: string): boolean => parseInt(date.slice(0, 4), 10) >= 1000

type DateFieldProps = { node: Node; field: 'scheduled' | 'deadline'; label: string }

/** A native date and time for one timestamp, a Clear, and its rest (a repeater) shown as it is. */
function DateField({ node, field, label }: DateFieldProps) {
  const store = useStoreContext()
  const value = node[field]
  const parsed = value === null ? null : parseOrgTimestamp(value)
  const set = (date: string | null, time: string | null) =>
    store.dispatch({ type: 'setTaskField', id: node.id, field, value: setDatePart(value, date, time) })
  // The date as typed, while it is not one to store. Some engines report each
  // keystroke of the year (0002-11-27): those stay in the field, uncommitted.
  const [draft, setDraft] = useState<string | null>(null)
  const onDateChange = (date: string) => {
    if (date !== '' && !fullYear(date)) return setDraft(date)
    setDraft(null)
    set(date || null, parsed?.time ?? null)
  }
  // Blur commits a full date the field still holds; a partial one goes back to the stored date.
  const onDateBlur = () => {
    if (draft === null) return
    setDraft(null)
    if (fullYear(draft) && draft !== parsed?.date) set(draft, parsed?.time ?? null)
  }
  // An unparseable timestamp is shown as it is; a date set over it replaces it.
  const rest = parsed ? parsed.rest : (value ?? '')
  return (
    <div role="group" aria-label={label} className="picker-row">
      <span className="picker-label" aria-hidden="true">
        {label}
      </span>
      <label>
        <span className="visually-hidden">{label} date</span>
        <input
          type="date"
          value={draft ?? parsed?.date ?? ''}
          onChange={(e) => onDateChange(e.target.value)}
          onBlur={onDateBlur}
        />
      </label>
      <label>
        <span className="visually-hidden">{label} time</span>
        <input
          type="time"
          value={parsed?.time ?? ''}
          disabled={!parsed}
          onChange={(e) => parsed && set(parsed.date, e.target.value || null)}
        />
      </label>
      <button type="button" disabled={value === null} onClick={() => set(null, null)}>
        Clear
      </button>
      {rest !== '' && <span className="picker-rest">{rest}</span>}
    </div>
  )
}
