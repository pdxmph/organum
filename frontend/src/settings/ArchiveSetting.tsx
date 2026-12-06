import { useState } from 'react'
import { archiveTarget, keepsStructure } from '@/model/archive'
import { teleportTargets } from '@/search/search'
import { useStore, useStoreContext } from '@/store/useStore'

/**
 * Settings > Archive (issue #38): which heading archived rows go under. The choice is a property
 * on that heading (ORGANON_ARCHIVE: target), so it is the outline's, shared by every device and by
 * Claude, unlike the rest of this page. Fuzzy search over headings; picking one is one undo step.
 */
export function ArchiveSetting() {
  const store = useStoreContext()
  const tree = useStore(store, (s) => s.tree)
  const [query, setQuery] = useState('')
  const target = archiveTarget(tree)
  const crumb = target ? [...tree.ancestors(target.id), target].map((n) => n.title || 'untitled').join(' / ') : null
  const hits = query.trim() ? teleportTargets(tree, query, '', 8).filter((t) => t.node && t.node.id !== target?.id) : []
  return (
    <>
      <p>
        Opt+Shift+A files a row under{' '}
        {crumb ? <strong data-testid="archive-target">{crumb}</strong> : 'a top-level Archive heading, made the first time'}, as
        org-mode's archive does; on an archived row it puts it back. This choice is kept in the outline, so every device uses it.
      </p>
      <p>
        <input
          type="search"
          aria-label="Archive heading"
          placeholder="Archive under another heading…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </p>
      <p>
        <label>
          <input
            type="checkbox"
            checked={keepsStructure(target)}
            onChange={(e) => store.dispatch({ type: 'setArchiveStructure', keep: e.target.checked })}
          />{' '}
          Keep outline structure: file an archived row under copies of the headings it sat under, so the archive mirrors the
          outline. Off, rows go straight under the archive heading, as org-mode files them.
        </label>
      </p>
      {hits.length > 0 && (
        <ul className="archive-hits">
          {hits.map((h) => (
            <li key={h.node!.id}>
              <button
                type="button"
                onClick={() => {
                  store.dispatch({ type: 'setArchiveTarget', id: h.node!.id })
                  setQuery('')
                }}
              >
                {h.shown}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
