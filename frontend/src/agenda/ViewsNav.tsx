import { useMemo } from 'react'
import { keyLabel } from '@/keyLabels'
import { NavLink, useLocation } from 'react-router-dom'
import { isOutlineRoute, OPEN_SEARCH_EVENT } from '@/App'
import { openFoldable } from '@/model/commands'
import { foldAllToggle } from '@/editor/editorActions'
import { useStore, useStoreContext } from '@/store/useStore'
import { Icon } from '@/icons'

/** The top-level views. NavLink marks the current one with aria-current="page". */
export function ViewsNav() {
  const { pathname } = useLocation()
  return (
    <nav className="views" aria-label="Views">
      <NavLink to="/" end>
        Agenda
      </NavLink>
      <NavLink to="/open" end>
        Open
      </NavLink>
      <NavLink to="/log" end>
        Log
      </NavLink>
      <NavLink to="/outline" end>
        Outline
      </NavLink>
      <button
        type="button"
        className="views-search"
        aria-label="Search"
        title={keyLabel('Search (Opt+Shift+/)')}
        onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT))}
      >
        <Icon name="search" />
      </button>
      {isOutlineRoute(pathname) && <FoldAllButton />}
      <NavLink to="/help" end className="views-help" aria-label="Keys" title={keyLabel('Keys (Opt+H)')}>
        <Icon name="help" />
      </NavLink>
      <NavLink to="/settings" end className="views-settings" aria-label="Settings" title={keyLabel('Settings (Opt+,)')}>
        <Icon name="settings" />
      </NavLink>
    </nav>
  )
}

/** Fold all, or unfold all when nothing in the view is open to fold; the label and glyph say which. */
function FoldAllButton() {
  const store = useStoreContext()
  const tree = useStore(store, (s) => s.tree)
  const zoomId = useStore(store, (s) => s.zoomId)
  // Walks the view: memoized on the tree (a new one per change, local or remote) and the zoom.
  const fold = useMemo(() => openFoldable(tree, zoomId).length > 0, [tree, zoomId])
  const label = fold ? 'Fold all' : 'Unfold all'
  return (
    <button
      type="button"
      className="views-fold"
      aria-label={label}
      title={`${label} (Cmd+Shift+${fold ? 'Up' : 'Down'})`}
      // Not from a focused row's caret: a press must not blur it first (the caret rule needs it).
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => foldAllToggle({ store })}
    >
      <Icon name={fold ? 'fold-all' : 'unfold-all'} />
    </button>
  )
}
