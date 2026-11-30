import { useStore, useStoreContext } from '@/store/useStore'
import { ServerStatus } from '@/server'
import { Link } from 'react-router-dom'
import { STANDALONE, currentBackend, everEditedLocally, exportOverdue } from '@/store/backend'

/** One muted word in the corner, no spinner: the sync state on the server backend, `local` on the browser-only one. */
export function SyncStatus() {
  if (currentBackend() === 'local') return <LocalStatus />
  return <ServerStatus />
}

/**
 * The browser-only backend's corner word: "local", or "not exported" (a link to Settings > Data)
 * when there are edits and no export for a week, since clearing the browser loses the outline.
 */
function LocalStatus() {
  const store = useStoreContext()
  // Re-checked on every change to the outline.
  useStore(store, (s) => s.tree)
  if (!exportOverdue()) return <div role="status" className="sync-status" title="Kept in this browser only">local</div>
  return (
    <div role="status" className="sync-status">
      <Link to="/settings" title="Nothing exported for a week: export a .org file in Settings > Data">
        not exported
      </Link>
    </div>
  )
}

/** The standalone build's first-run line, until the first edit: what this is and where the outline lives. */
export function WelcomeNotice() {
  const store = useStoreContext()
  useStore(store, (s) => s.tree)
  if (!STANDALONE || everEditedLocally()) return null
  return (
    <p role="status" className="notice">
      Organon is an outliner that keeps everything in this browser, with no account. Start in{' '}
      <Link to="/outline">Outline</Link>, or bring an org file in from <Link to="/settings">Settings</Link>. Opt+H lists the keys.
    </p>
  )
}
