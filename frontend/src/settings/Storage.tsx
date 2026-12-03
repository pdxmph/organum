import { useState } from 'react'
import { STANDALONE, chooseBackend, currentBackend, type Backend } from '@/store/backend'
import { useStoreContext } from '@/store/useStore'
import { orgExport } from '@/model/orgExport'
import { downloadText } from '@/files/save'
import { today } from '@/model/orgDate'
import { chooseImport } from '@/icloud/import'

const reload = () => window.location.reload()

/**
 * Settings > Storage: where the outline lives. Each backend keeps its own outline; switching
 * reloads. Switching to iCloud with an outline here first asks whether to bring it along
 * (organon-apple#76), with a .org backup on by default, as the Apple apps do.
 */
export function Storage() {
  const store = useStoreContext()
  const now = currentBackend()
  const [asking, setAsking] = useState(false)
  const [merge, setMerge] = useState(true)
  const [backup, setBackup] = useState(true)

  const live = () => [...store.tree.nodes.values()].filter((n) => n.deleted_at === null).length

  const pick = (b: Backend) => {
    if (b === now) return
    if (b === 'icloud' && live() > 0) return setAsking(true)
    chooseImport(null)
    chooseBackend(b)
    reload()
  }

  const join = async () => {
    // The download first, while the click is current (Safari lets a download through only then).
    if (backup) downloadText(orgExport(store.tree), `Organon backup ${today()}.org`)
    await store.flush()
    chooseImport(merge ? now : null)
    chooseBackend('icloud')
    reload()
  }

  return (
    <>
      <p>
        <select aria-label="Storage" value={asking ? 'icloud' : now} onChange={(e) => pick(e.target.value as Backend)}>
          {!STANDALONE && <option value="server">Organon server (sync)</option>}
          <option value="local">This browser only</option>
          <option value="icloud">iCloud (sign in with Apple ID)</option>
        </select>{' '}
        {now === 'icloud'
          ? 'Syncs with Organon on your iPhone, iPad and Mac through your own iCloud. A copy stays in this browser. Claude reaches it through Organon on a Mac (Settings > MCP there), not through this server.'
          : now === 'local'
            ? 'Your outline lives in this browser only. Export a .org file now and then (below): clearing this site’s data deletes it.'
            : 'Each keeps its own outline; switching reloads the app.'}
      </p>
      {asking && (
        <div role="group" aria-label="Bring this outline to iCloud" className="storage-join">
          <p>
            This browser has an outline ({live()} rows). iCloud may already have one from your iPhone or Mac.
          </p>
          <p>
            <label>
              <input type="radio" name="icloud-join" checked={merge} onChange={() => setMerge(true)} /> Merge this outline into iCloud
            </label>
            <br />
            <small>Where both have a row, the latest change to each field wins, so an older edit elsewhere can be replaced.</small>
          </p>
          <p>
            <label>
              <input type="radio" name="icloud-join" checked={!merge} onChange={() => setMerge(false)} /> Use only what’s in iCloud
            </label>
            <br />
            <small>This outline stays where it is, untouched, for a switch back.</small>
          </p>
          <p>
            <label>
              <input type="checkbox" checked={backup} onChange={(e) => setBackup(e.target.checked)} /> Save a backup first (.org)
            </label>
          </p>
          <p>
            <button type="button" onClick={() => void join()}>
              Turn on iCloud
            </button>{' '}
            <button type="button" onClick={() => setAsking(false)}>
              Cancel
            </button>
          </p>
        </div>
      )}
    </>
  )
}
