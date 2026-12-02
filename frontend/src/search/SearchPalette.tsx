import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { isArchived } from '@/model/archive'
import { useStore, useStoreContext } from '@/store/useStore'
import { openHeading } from '@/editor/editorActions'
import { chipClass } from '@/editor/StateChip'
import { searchNodes, shownCrumb, type SearchHit, type SearchMode } from './search'

type Props = { onClose: () => void }

/** A body line cut to a window around its first match, so the hit is visible in one line. */
const EXCERPT_LEAD = 24
function excerpt(line: { text: string; positions: number[] }): { text: string; positions: number[] } {
  const first = line.positions[0] ?? 0
  if (first <= EXCERPT_LEAD) return line
  const cut = line.text.lastIndexOf(' ', first - EXCERPT_LEAD)
  const start = (cut > 0 ? cut + 1 : first - EXCERPT_LEAD)
  return { text: '…' + line.text.slice(start), positions: line.positions.map((p) => p - start + 1) }
}

/** Text with the matched characters wrapped in <mark>. */
export function Highlight({ text, positions }: { text: string; positions: number[] }) {
  if (positions.length === 0) return <>{text}</>
  const set = new Set(positions)
  const out: ReactNode[] = []
  let run = ''
  let marked = false
  const flush = () => {
    if (!run) return
    out.push(marked ? <mark key={out.length}>{run}</mark> : run)
    run = ''
  }
  for (let i = 0; i < text.length; i++) {
    const m = set.has(i)
    if (m !== marked) {
      flush()
      marked = m
    }
    run += text[i]
  }
  flush()
  return <>{out}</>
}

/**
 * The search palette (Cmd+/): fuzzy over headings, or over headings and body
 * lines with Tab, body hits listed under their heading. Enter opens the hit in
 * the outline with the caret on it; Escape closes.
 */
export function SearchPalette({ onClose }: Props) {
  const store = useStoreContext()
  const navigate = useNavigate()
  const tree = useStore(store, (s) => s.tree)
  const [query, setQuery] = useState('')
  const [mode, setMode] = useState<SearchMode>('headings')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const hits = useMemo(() => searchNodes(tree, query, mode), [tree, query, mode])
  const current = Math.min(selected, Math.max(0, hits.length - 1))

  useEffect(() => inputRef.current?.focus(), [])
  useEffect(() => setSelected(0), [query, mode])
  useEffect(() => {
    const el = listRef.current?.children[current]
    // jsdom has no scrollIntoView.
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
  }, [current])

  const open = (hit: SearchHit) => {
    onClose()
    openHeading(store, navigate, hit.node.id)
  }

  const onKeyDown = (e: KeyboardEvent) => {
    switch (e.key) {
      case 'Escape':
        e.preventDefault()
        return onClose()
      case 'Tab':
        e.preventDefault()
        return setMode((m) => (m === 'headings' ? 'everything' : 'headings'))
      case 'ArrowDown':
        e.preventDefault()
        return setSelected(Math.min(current + 1, hits.length - 1))
      case 'ArrowUp':
        e.preventDefault()
        return setSelected(Math.max(current - 1, 0))
      case 'Enter':
        e.preventDefault()
        if (hits[current]) open(hits[current])
        return
    }
  }

  const crumb = (id: string) => shownCrumb(tree, id)

  return (
    <div className="search-backdrop" onMouseDown={onClose}>
      <div className="search" role="dialog" aria-label="Search" onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <div className="search-bar">
          <input
            ref={inputRef}
            type="search"
            aria-label="Search"
            placeholder={mode === 'headings' ? 'Search headings…' : 'Search everything…'}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          <div className="search-modes" role="radiogroup" aria-label="Search in">
            {(['headings', 'everything'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setMode(m)}
              >
                {m === 'headings' ? 'Headings' : 'Everything'}
              </button>
            ))}
            <span className="search-hint">Tab</span>
          </div>
        </div>
        {query.trim() && hits.length === 0 && <p className="search-empty">No matches.</p>}
        <ul ref={listRef} className="search-hits" role="listbox" aria-label="Results">
          {hits.map((hit, i) => (
            <li
              key={hit.node.id}
              role="option"
              aria-selected={i === current}
              className={i === current ? 'search-hit search-hit--current' : 'search-hit'}
              onMouseEnter={() => setSelected(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => open(hit)}
            >
              <div className="search-hit-title">
                {hit.node.todo && <span className={chipClass(hit.node.todo)}>{hit.node.todo}</span>}
                <Highlight text={hit.shown || 'untitled'} positions={hit.title?.positions ?? []} />
                {isArchived(tree, hit.node.id) && <span className="search-hit-archived">archived</span>}
              </div>
              {crumb(hit.node.id) && <div className="search-hit-crumb">{crumb(hit.node.id)}</div>}
              {hit.lines.map((line, j) => (
                <div key={j} className="search-hit-line">
                  <Highlight {...excerpt(line)} />
                </div>
              ))}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
