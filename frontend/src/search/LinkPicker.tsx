import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { headingLinkSource } from '@/model/markup'
import type { LinkPickerState } from '@/store/store'
import { useStore, useStoreContext } from '@/store/useStore'
import { linkTargets, shownCrumb, type LinkTarget } from './search'
import { Highlight } from './SearchPalette'

type Props = { state: LinkPickerState; onClose: () => void }

/**
 * The [[ heading picker ("Link to heading"): opened by typing "[[" in a title or body, fuzzy over every live
 * heading. Enter replaces the "[[" with [[id:X][Title]] and puts the caret after it; Escape (or a click
 * outside) leaves the "[[" as typed, caret after it. As the Mac's.
 */
export function LinkPicker({ state, onClose }: Props) {
  const store = useStoreContext()
  const tree = useStore(store, (s) => s.tree)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const hits = useMemo(() => linkTargets(tree, query, state.id), [tree, query, state.id])
  const current = Math.min(selected, Math.max(0, hits.length - 1))

  useEffect(() => inputRef.current?.focus(), [])
  useEffect(() => setSelected(0), [query])
  useEffect(() => {
    const el = listRef.current?.children[current]
    // jsdom has no scrollIntoView.
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' })
  }, [current])

  const { id, field, start } = state
  const cancel = () => {
    store.setFocus({ id, field, offset: start + 2 })
    onClose()
  }

  const go = (hit: LinkTarget) => {
    const node = store.tree.nodes.get(id)
    const text = node ? node[field] : ''
    // The "[[" may have gone since the picker opened (a remote pull): leave the text alone.
    if (!node || !store.tree.isLive(hit.node.id) || text.slice(start, start + 2) !== '[[') return cancel()
    const link = headingLinkSource(hit.node.id, hit.node.title)
    const next = text.slice(0, start) + link + text.slice(start + 2)
    // Rendered now, while this input still has DOM focus: the field writes in the store's text only when it is
    // not focused, and closing puts the caret straight back into it.
    flushSync(() => {
      store.dispatch(field === 'title' ? { type: 'setTitle', id, title: next } : { type: 'setBody', id, body: next })
    })
    store.setFocus({ id, field, offset: start + link.length })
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
      <div className="search" role="dialog" aria-label="Link to heading" onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
        <div className="search-bar">
          <input
            ref={inputRef}
            type="search"
            aria-label="Link to heading"
            placeholder="Link to heading…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
        </div>
        {query.trim() && hits.length === 0 && <p className="search-empty">No matches.</p>}
        <ul ref={listRef} className="search-hits" role="listbox" aria-label="Headings">
          {hits.map((hit, i) => {
            const path = crumb(hit.node.id)
            return (
              <li
                key={hit.node.id}
                role="option"
                aria-selected={i === current}
                className={i === current ? 'search-hit search-hit--current' : 'search-hit'}
                onMouseEnter={() => setSelected(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(hit)}
              >
                <div className="search-hit-title">
                  <span className="teleport-level" role="img" aria-label={`level ${hit.level}`}>
                    {'*'.repeat(hit.level)}
                  </span>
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
