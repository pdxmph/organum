import { useEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'
import { addDays, daysBetween, parseOrgTimestamp, setDatePart, today } from '@/model/orgDate'
import { readDate, type ReadDate } from '@/model/readDate'
import { completeTags, outlineTags, parseTags } from '@/model/tags'
import { allStates, fastKeys } from '@/model/todoStates'
import { plainMarkupText, shownText } from '@/model/markup'
import type { Node } from '@/model/types'
import type { PickerKind } from '@/store/store'
import { useStore, useStoreContext } from '@/store/useStore'
import { useRowAnchor } from './anchor'
import { useCoarsePointer } from './coarsePointer'
import { chipClass } from './StateChip'

/**
 * The focused pickers (issue #72): one field each, opened by its own key.
 * One grammar for all of them: a small popover under the row (a sheet on a
 * coarse pointer) naming the field and the row; typing goes straight in;
 * Enter sets the field (one undo step) and closes; Escape, or a click
 * elsewhere, closes without a change.
 */
type Kind = Exclude<PickerKind, 'task'>
type Props = { nodeId: string; kind: Kind; onClose: () => void }

const LABELS: Record<Kind, string> = { scheduled: 'Scheduled', deadline: 'Deadline', tags: 'Tags', state: 'State' }

export function FocusedPicker({ nodeId, kind, onClose }: Props) {
  const store = useStoreContext()
  const node = useStore(store, (s) => s.tree.nodes.get(nodeId))
  if (!node || node.deleted_at !== null) return null
  const title = plainMarkupText(shownText(node.title, store.tree.liveTitle)).trim() || 'Untitled'
  return (
    <Shell nodeId={nodeId} label={LABELS[kind]} title={title} onClose={onClose}>
      {kind === 'state' ? (
        <StatePanel node={node} onClose={onClose} />
      ) : kind === 'tags' ? (
        <TagsPanel node={node} onClose={onClose} />
      ) : (
        <DatePanel node={node} field={kind} onClose={onClose} />
      )}
    </Shell>
  )
}

type ShellProps = { nodeId: string; label: string; title: string; onClose: () => void; children: ReactNode }

function Shell({ nodeId, label, title, onClose, children }: ShellProps) {
  const coarse = useCoarsePointer()
  const overToolbar = useStore(useStoreContext(), (s) => s.focus !== null)
  const ref = useRef<HTMLDivElement>(null)
  useRowAnchor(ref, nodeId, coarse)

  // The panel's own control takes focus (store.focus stays on the row, so closing puts the caret back).
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true })
  }, [])

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    e.stopPropagation()
    onClose()
  }
  // A click outside is a cancel, as Escape is.
  const onBlur = (e: FocusEvent) => {
    const next = e.relatedTarget as globalThis.Node | null
    if (next && ref.current?.contains(next)) return
    onClose()
  }

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`${label}: ${title}`}
      tabIndex={-1}
      className={
        coarse
          ? `picker picker--focused picker--sheet${overToolbar ? '' : ' picker--bare'}`
          : 'picker picker--focused picker--popover'
      }
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    >
      <div className="picker-head">
        <span className="picker-kind">{label}</span>
        <span className="picker-of">{title}</span>
      </div>
      {children}
    </div>
  )
}

/** The hint line: the keys this panel takes, quietly. */
function Hint({ children }: { children: ReactNode }) {
  return (
    <p className="picker-hint" aria-hidden="true">
      {children}
    </p>
  )
}

// ---------------------------------------------------------------------------
// Scheduled and deadline

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const at = (date: string) => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

/** `Fri 5 Dec 2026`. */
export function longDate(date: string): string {
  const d = at(date)
  return `${WEEKDAY_NAMES[d.getDay()]} ${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`
}

/** How far a date is from today, in words: today, tomorrow, in 3 days, 2 weeks ago. */
export function fromToday(date: string, now: string): string {
  const n = daysBetween(now, date)
  if (n === 0) return 'today'
  if (n === 1) return 'tomorrow'
  if (n === -1) return 'yesterday'
  const abs = Math.abs(n)
  const span = abs < 14 ? `${abs} days` : `${Math.round(abs / 7)} weeks`
  return n > 0 ? `in ${span}` : `${span} ago`
}

/** The field's text for a date: `2026-12-05`, or `2026-12-05 14:00`. */
const asText = (r: ReadDate): string => (r.time ? `${r.date} ${r.time}` : r.date)

/** The first of a date's month, YYYY-MM-01. */
const monthOf = (date: string): string => `${date.slice(0, 7)}-01`

function shiftMonth(first: string, n: number): string {
  const d = at(first)
  d.setMonth(d.getMonth() + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}

type DateProps = { node: Node; field: 'scheduled' | 'deadline'; onClose: () => void }

function DatePanel({ node, field, onClose }: DateProps) {
  const store = useStoreContext()
  const existing = node[field]
  const stored = existing === null ? null : parseOrgTimestamp(existing)
  const now = today()
  const [text, setText] = useState(stored ? asText(stored) : '')
  const read = readDate(text, now)
  const empty = text.trim() === ''
  const [month, setMonth] = useState(monthOf(read?.date ?? stored?.date ?? now))
  const inputRef = useRef<HTMLInputElement>(null)

  // The grid follows the date as it is typed.
  const shown = read?.date
  useEffect(() => {
    if (shown) setMonth(monthOf(shown))
  }, [shown])

  // Opens with the stored date selected, so typing replaces it.
  useEffect(() => inputRef.current?.select(), [])

  const commit = () => {
    if (!empty && !read) return
    const value = empty ? null : setDatePart(existing, read!.date, read!.time)
    if (value !== existing) store.dispatch({ type: 'setTaskField', id: node.id, field, value })
    onClose()
  }

  const step = (days: number) => {
    const base = read ?? (stored ? { date: stored.date, time: stored.time } : { date: now, time: null })
    setText(asText({ date: addDays(base.date, days), time: base.time }))
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      return commit()
    }
    const arrows: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    if (e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && arrows[e.key] !== undefined) {
      e.preventDefault()
      return step(arrows[e.key])
    }
    if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault()
      setMonth((m) => shiftMonth(m, e.key === 'PageUp' ? -1 : 1))
    }
  }

  const label = field === 'scheduled' ? 'scheduled date' : 'deadline'
  const preview = empty
    ? existing === null
      ? 'Type a date: fri, +3d, dec 15, 2pm'
      : `Enter removes the ${label}`
    : read
      ? `${longDate(read.date)}${read.time ? `, ${read.time}` : ''} · ${fromToday(read.date, now)}`
      : 'Not a date Organon can read'
  const rest = stored?.rest ?? ''

  return (
    <>
      <input
        ref={inputRef}
        data-autofocus
        type="text"
        className="picker-input"
        aria-label={field === 'scheduled' ? 'Scheduled date' : 'Deadline'}
        aria-invalid={!empty && !read}
        aria-describedby={`picker-preview-${node.id}`}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <p id={`picker-preview-${node.id}`} className={`picker-preview${!empty && !read ? ' picker-preview--bad' : ''}`} aria-live="polite">
        {preview}
        {rest !== '' && !empty && <span className="picker-rest"> {rest}</span>}
      </p>
      <MonthGrid
        month={month}
        selected={read?.date ?? null}
        now={now}
        onMonth={(n) => setMonth((m) => shiftMonth(m, n))}
        onPick={(date) => {
          setText(asText({ date, time: read?.time ?? null }))
          inputRef.current?.focus({ preventScroll: true })
        }}
      />
      <Hint>
        <kbd>Enter</kbd> set · <kbd>Esc</kbd> cancel · <kbd>⇧</kbd>+arrows step
      </Hint>
    </>
  )
}

type GridProps = { month: string; selected: string | null; now: string; onMonth: (n: number) => void; onPick: (date: string) => void }

/** A month of days, Sunday first; a press puts the day in the field (Enter still sets it). */
function MonthGrid({ month, selected, now, onMonth, onPick }: GridProps) {
  const first = at(month)
  const lead = first.getDay()
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const cells: Array<string | null> = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: days }, (_, i) => addDays(month, i)),
  ]
  // Buttons that do not take focus: the caret stays in the field.
  const keep = (e: { preventDefault: () => void }) => e.preventDefault()
  return (
    <div className="picker-month">
      <div className="picker-month-head">
        <button type="button" tabIndex={-1} aria-label="Previous month" onMouseDown={keep} onClick={() => onMonth(-1)}>
          ‹
        </button>
        <span>
          {MONTH_NAMES[first.getMonth()]} {first.getFullYear()}
        </span>
        <button type="button" tabIndex={-1} aria-label="Next month" onMouseDown={keep} onClick={() => onMonth(1)}>
          ›
        </button>
      </div>
      <div className="picker-days" role="group" aria-label={`${MONTH_NAMES[first.getMonth()]} ${first.getFullYear()}`}>
        {WEEKDAY_NAMES.map((w) => (
          <span key={w} className="picker-weekday" aria-hidden="true">
            {w.slice(0, 2)}
          </span>
        ))}
        {cells.map((date, i) =>
          date === null ? (
            <span key={`blank${i}`} />
          ) : (
            <button
              key={date}
              type="button"
              tabIndex={-1}
              className={`picker-day${date === now ? ' picker-day--today' : ''}`}
              aria-pressed={date === selected}
              aria-label={longDate(date)}
              onMouseDown={keep}
              onClick={() => onPick(date)}
            >
              {Number(date.slice(8))}
            </button>
          ),
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tags

function TagsPanel({ node, onClose }: { node: Node; onClose: () => void }) {
  const store = useStoreContext()
  const all = useMemo(() => outlineTags(store.tree.nodes.values()), [store])
  const [chosen, setChosen] = useState<string[]>(node.tags)
  const [text, setText] = useState('')
  const [hi, setHi] = useState(-1)
  const offered = completeTags(all, text, chosen, 6)
  const inputRef = useRef<HTMLInputElement>(null)

  const add = (tags: string[]) => {
    setChosen((c) => [...c, ...tags.filter((t) => !c.includes(t))])
    setText('')
    setHi(-1)
  }

  const commit = () => {
    const typed = hi >= 0 && offered[hi] ? [offered[hi]] : parseTags(text)
    const tags = [...chosen, ...typed.filter((t) => !chosen.includes(t))]
    const same = tags.length === node.tags.length && tags.every((t, i) => t === node.tags[i])
    if (!same) store.dispatch({ type: 'setTaskField', id: node.id, field: 'tags', value: tags })
    onClose()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    switch (e.key) {
      case 'Enter':
        e.preventDefault()
        return commit()
      case 'Tab': {
        // Completes: the highlighted tag, else the first offered, else the text as typed. Focus stays.
        if (e.shiftKey) return e.preventDefault()
        e.preventDefault()
        const pick = offered[hi] ?? (text.trim() !== '' ? offered[0] : undefined)
        if (pick) return add([pick])
        if (text.trim() !== '') add(parseTags(text))
        return
      }
      case ' ':
      case ',':
        // A tag has no spaces or commas: either ends the one being typed, as typed.
        e.preventDefault()
        if (text.trim() !== '') add(parseTags(text))
        return
      case 'Backspace':
        if (text !== '') return
        e.preventDefault()
        setChosen((c) => c.slice(0, -1))
        return
      case 'ArrowDown':
        e.preventDefault()
        setHi((h) => Math.min(h + 1, offered.length - 1))
        return
      case 'ArrowUp':
        e.preventDefault()
        setHi((h) => Math.max(h - 1, -1))
        return
    }
  }

  const keep = (e: { preventDefault: () => void }) => e.preventDefault()
  return (
    <>
      <div className="picker-tagline">
        {chosen.map((t) => (
          <span key={t} className="picker-tag">
            {t}
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Remove ${t}`}
              onMouseDown={keep}
              onClick={() => {
                setChosen((c) => c.filter((x) => x !== t))
                inputRef.current?.focus({ preventScroll: true })
              }}
            >
              ×
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          data-autofocus
          type="text"
          className="picker-input picker-input--tags"
          aria-label="Add a tag"
          aria-autocomplete="list"
          aria-controls={`picker-tags-${node.id}`}
          aria-activedescendant={hi >= 0 ? `picker-tag-${node.id}-${hi}` : undefined}
          placeholder={chosen.length === 0 ? 'Add a tag' : ''}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setHi(-1)
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      {offered.length > 0 && (
        <ul id={`picker-tags-${node.id}`} className="picker-options" role="listbox" aria-label="Tags in the outline">
          {offered.map((t, i) => (
            <li
              key={t}
              id={`picker-tag-${node.id}-${i}`}
              role="option"
              aria-selected={i === hi}
              onMouseDown={keep}
              onClick={() => {
                add([t])
                inputRef.current?.focus({ preventScroll: true })
              }}
            >
              {t}
            </li>
          ))}
        </ul>
      )}
      <Hint>
        <kbd>Enter</kbd> set · <kbd>Tab</kbd> complete · <kbd>Esc</kbd> cancel
      </Hint>
    </>
  )
}

// ---------------------------------------------------------------------------
// State

function StatePanel({ node, onClose }: { node: Node; onClose: () => void }) {
  const store = useStoreContext()
  const states = useStore(store, (s) => s.todoStates)
  const names = allStates(states)
  // A state no longer in the list still shows while the node carries it.
  const options: Array<string | null> = [null, ...names, ...(node.todo !== null && !names.includes(node.todo) ? [node.todo] : [])]
  const keys = [' ', ...fastKeys(options.slice(1) as string[])]
  const [hi, setHi] = useState(Math.max(0, options.indexOf(node.todo)))

  const pick = (todo: string | null) => {
    if (todo !== node.todo) store.dispatch({ type: 'setTodo', id: node.id, todo })
    onClose()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === 'Enter') {
      e.preventDefault()
      return pick(options[hi])
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const n = options.length
      return setHi((h) => (h + (e.key === 'ArrowDown' ? 1 : n - 1)) % n)
    }
    const i = keys.indexOf(e.key.toLowerCase())
    if (i >= 0 && e.key !== '') {
      e.preventDefault()
      pick(options[i])
    }
  }

  return (
    <>
      <ul
        data-autofocus
        tabIndex={0}
        className="picker-options picker-options--states"
        role="listbox"
        aria-label="States"
        aria-activedescendant={`picker-state-${node.id}-${hi}`}
        onKeyDown={onKeyDown}
      >
        {options.map((todo, i) => (
          <li
            key={todo ?? 'none'}
            id={`picker-state-${node.id}-${i}`}
            role="option"
            aria-selected={i === hi}
            aria-current={todo === node.todo ? 'true' : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => pick(todo)}
          >
            <kbd className="picker-key">{keys[i] === ' ' ? 'Space' : keys[i]}</kbd>
            {todo === null ? <span className="picker-none">None</span> : <span className={chipClass(todo, states)}>{todo}</span>}
            {todo === node.todo && <span className="picker-current">current</span>}
          </li>
        ))}
      </ul>
      <Hint>
        A key sets it · <kbd>↑↓</kbd> <kbd>Enter</kbd> · <kbd>Esc</kbd> cancel
      </Hint>
    </>
  )
}
