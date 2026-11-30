import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { Tree } from '@/model/tree'
import { Highlight } from '@/search/SearchPalette'
import { jumpHits, jumpStart } from '@/search/jump'

type Props = {
  tree: Tree
  zoomId: string | null
  /** The row that had the caret when the bar opened: the first jump is at or after it. */
  fromId: string | null
  /** The current hit changed (null: none). */
  onHit: (id: string | null) => void
  /** Bring the hit's row into view (unfolding what hides it). */
  scrollTo: (id: string) => void
  /** Enter on a hit (zoom: Opt+Enter). */
  onLand: (id: string, zoom: boolean) => void
  /** Escape, the close button, or Enter with no hit. */
  onCancel: () => void
  /** DOM focus went somewhere outside the bar (a row clicked, the search palette). */
  onLeave: () => void
}

/**
 * Jump (Opt+/): a one-line bar over the outline. Typing moves the outline to
 * each matching heading live; Opt+/ or Down next, Up previous (wrapping),
 * Enter lands (and unfolds the hit), Opt+Enter lands and zooms (Cmd+Enter is a plain land), Escape
 * returns. Inside `.outline` as a dialog, so the
 * outline's blur guard keeps store.focus while the bar has DOM focus.
 */
export function JumpBar({ tree, zoomId, fromId, onHit, scrollTo, onLand, onCancel, onLeave }: Props) {
  const [query, setQuery] = useState('')
  /** The hit stepped to; null: the first at or after fromId (a new query starts there). */
  const [index, setIndex] = useState<number | null>(null)
  const hits = useMemo(() => jumpHits(tree, zoomId, query), [tree, zoomId, query])
  const start = useMemo(() => jumpStart(hits, tree, zoomId, fromId), [hits, tree, zoomId, fromId])
  const current = hits.length === 0 ? -1 : Math.min(index ?? start, hits.length - 1)
  const hit = current < 0 ? null : hits[current]
  const hitId = hit?.node.id ?? null

  useEffect(() => {
    onHit(hitId)
    if (hitId !== null) scrollTo(hitId)
  }, [hitId, onHit, scrollTo])

  // Focused after the outline's focus effect (a layout effect) has run, so the row never takes it back.
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => inputRef.current?.focus(), [])

  const onChange = (q: string) => {
    setQuery(q)
    setIndex(null)
  }

  // Checked a frame later, where focus has landed. A window losing focus keeps
  // the input as the active element, so switching apps leaves the bar open.
  const onBlur = () => {
    requestAnimationFrame(() => {
      const root = rootRef.current
      if (root && !root.contains(document.activeElement)) onLeave()
    })
  }

  const step = (by: 1 | -1) => {
    if (hits.length === 0) return
    setIndex((current + by + hits.length) % hits.length)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const optSlash = e.altKey && !e.metaKey && !e.shiftKey && !e.ctrlKey && e.code === 'Slash'
    if (e.key === 'ArrowDown' || optSlash) step(1)
    else if (e.key === 'ArrowUp') step(-1)
    else if (e.key === 'Enter') {
      if (hitId !== null) onLand(hitId, e.altKey)
      else onCancel()
    } else if (e.key === 'Escape') onCancel()
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div ref={rootRef} className="jump" role="dialog" aria-label="Jump" onBlur={onBlur}>
      <input
        ref={inputRef}
        type="search"
        aria-label="Jump"
        placeholder="Jump to a heading"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        value={query}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <span className="jump-count">
        {current + 1} / {hits.length}
      </span>
      {hit && (
        <span className="jump-hit">
          <Highlight text={hit.shown || 'untitled'} positions={hit.positions} />
        </span>
      )}
      <button type="button" className="jump-close" aria-label="Close" onClick={onCancel}>
        ×
      </button>
    </div>
  )
}
