import { useEffect, useState } from 'react'
import { useStoreContext } from '@/store/useStore'
import { currentBackend, type Backend } from '@/store/backend'
import { orgExport } from '@/model/orgExport'
import { downloadText } from '@/files/save'
import { today } from '@/model/orgDate'
import { Store } from '@/store/store'
import { dismissLeftover, importLeftover, leftoverCount, leftoverRows } from './leftover'

/**
 * One line at the top while this browser still holds the retired server's outline (issue #74):
 * bring it into the outline in use now, save it as a .org file, or dismiss it. Once brought in or
 * dismissed it never shows again; the old database stays where it is either way.
 */
export function LeftoverNotice({ backend = currentBackend() }: { backend?: Backend }) {
  const store = useStoreContext()
  const [count, setCount] = useState(0)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    void leftoverCount().then((n) => live && setCount(n))
    return () => {
      live = false
    }
  }, [])

  if (count === 0) return null

  const bringIn = async () => {
    setBusy(true)
    try {
      await importLeftover(store, backend)
      setCount(0)
    } finally {
      setBusy(false)
    }
  }

  const save = async () => {
    // Rendered from a store of its own, so the file holds the server outline alone.
    const old = await Store.boot(null)
    old.mergeSnapshot(await leftoverRows())
    downloadText(orgExport(old.tree), `Organon server outline ${today()}.org`)
  }

  const dismiss = () => {
    dismissLeftover()
    setCount(0)
  }

  return (
    <p role="alert" className="notice">
      This browser still has the outline from the Organon server ({count} {count === 1 ? 'row' : 'rows'}). The server is
      gone; bring it into this outline, or save it as a .org file.{' '}
      <button type="button" className="notice-action" disabled={busy} onClick={() => void bringIn()}>
        Bring it in
      </button>{' '}
      <button type="button" className="notice-action" onClick={() => void save()}>
        Save .org
      </button>{' '}
      <button type="button" className="notice-action" onClick={dismiss}>
        Dismiss
      </button>
    </p>
  )
}
