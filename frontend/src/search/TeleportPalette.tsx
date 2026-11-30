import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import type { Focus } from '@/model/commands'
import type { Store } from '@/store/store'
import { useStore, useStoreContext } from '@/store/useStore'
import { shownCrumb, teleportTargets, type TeleportTarget } from './search'
import { Highlight } from './SearchPalette'

type Props = { id: string; onClose: () => void }

/** The node id a target stands for; null is the top level. */
const targetId = (t: TeleportTarget) => t.node?.id ?? null

/**
 * Where the caret goes once the row (with its subtree) has left its place in
 * the view: the row after it, else the row before, else nowhere. Read from
 * the view's rows before the move; the zoom never changes.
 */
function focusAfterMove(store: Store, id: string): Focus | null | undefined {
  const rows = store.tree.visibleRows(store.zoomId)
  const at = rows.findIndex((r) => r.node.id === id)
  // Not a row of this view: leave the focus alone.
  if (at < 0) return undefined
  const moving = new Set(store.tree.subtreeIds(id))
  const next = rows.slice(at + 1).find((r) => !moving.has(r.node.id)) ?? rows[at - 1]
  return next ? { id: next.node.id, field: 'title', offset: 0 } : null
}

/**
 * The teleport palette (Opt+Shift+K): fuzzy over headings, "Top level" too,
 * for a new parent of the row. Enter moves the row, with its children, to the
 * end of the picked heading's children; the caret holds its place (the row
 * after the moved one), since teleport is for triage, not travel. Escape
 * closes and returns the caret.
 */
export function TeleportPalette({ id, onClose }: Props) {
  const store = useStoreContext()
  const tree = useStore(store, (s) => s.tree)
  // Where the caret was when the palette opened, for Escape.
  const [opened] = useState(() => store.focus)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  // A target the row is already the last child of would be a no-op the command refuses.
  const hits = useMemo(
    () => teleportTargets(tree, query, id).filter((t) => tree.children(targetId(t)).at(-1)?.id !== id),
    [tree, query, id],
  )
  const current = Math.min(selected, Math.max(0, hits.length - 1))

  useEffect(() => inputRef.current?.focus(), [])
  useEffect(() => setSelected(0), [query])
  useEffect(() => {
    const el = listRef.current?.children[current]
    // jsdom has no scrollIntoView.
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
  }, [current])

  const cancel = () => {
    if (opened) store.setFocus(opened)
    onClose()
  }

  const go = (hit: TeleportTarget) => {
    const parentId = targetId(hit)
    // A remote pull may have taken the row or the heading since the list was drawn.
    const live = (nid: string) => {
      const n = store.tree.nodes.get(nid)
      return !!n && n.deleted_at === null
    }
    if (!live(id) || (parentId !== null && !live(parentId))) return onClose()
    const next = focusAfterMove(store, id)
    const moved = store.dispatch({ type: 'teleport', id, parentId }) !== null
    if (moved && next !== undefined) store.setFocus(next)
    else if (!moved && opened) store.setFocus(opened)
    onClose()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    switch (e.key) {
      case 'Escape':
        e.preventDefault()
        return cancel()
      case 'ArrowDown':
        e.preventDefault()
        return setSelected(Math.min(current + 1, hits.length - 1))
      case 'ArrowUp':
        e.preventDefault()
        return setSelected(Math.max(current - 1, 0))
      case 'Enter':
        e.preventDefault()
        if (hits[current]) go(hits[current])
        return
    }
  }

  const crumb = (nid: string) => shownCrumb(tree, nid)

  return (
    <div className="search-backdrop" onMouseDown={cancel}>
      <div className="search" role="dialog" aria-label="Teleport" onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <div className="search-bar">
          <input
            ref={inputRef}
            type="search"
            aria-label="Teleport to"
            placeholder="Teleport to…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
        </div>
        {query.trim() && hits.length === 0 && <p className="search-empty">No matches.</p>}
        <ul ref={listRef} className="search-hits" role="listbox" aria-label="Targets">
          {hits.map((hit, i) => {
            const nid = targetId(hit)
            const path = nid === null ? '' : crumb(nid)
            return (
              <li
                key={nid ?? ''}
                role="option"
                aria-selected={i === current}
                className={i === current ? 'search-hit search-hit--current' : 'search-hit'}
                onMouseEnter={() => setSelected(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(hit)}
              >
                <div className="search-hit-title">
                  {hit.node && (
                    <span className="teleport-level" role="img" aria-label={`level ${hit.level}`}>
                      {'*'.repeat(hit.level)}
                    </span>
                  )}
                  <span className="teleport-title">
                    <Highlight text={hit.shown || 'untitled'} positions={hit.positions} />
                  </span>
                </div>
                {path && <div className="search-hit-crumb">{path}</div>}
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
