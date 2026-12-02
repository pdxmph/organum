import { useStore, useStoreContext } from '@/store/useStore'
import { ServerStatus } from '@/server'
import { ICloudStatus } from '@/icloud'
import { Link } from 'react-router-dom'
import { currentBackend, exportOverdue } from '@/store/backend'

/** One muted word in the corner, no spinner: the sync state on the server and iCloud backends, `local` on the browser-only one. */
export function SyncStatus() {
  if (currentBackend() === 'local') return <LocalStatus />
  if (currentBackend() === 'icloud') return <ICloudStatus />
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
