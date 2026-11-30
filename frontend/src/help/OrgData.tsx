import { useState, type ChangeEvent } from 'react'
import { orgExport } from '@/model/orgExport'
import { importSummary } from '@/model/orgImport'
import { today } from '@/model/orgDate'
import { useStoreContext } from '@/store/useStore'
import { recordExport } from '@/store/backend'

/** Export the outline as one .org file (built here, so it works offline), or import one: a single undoable edit. */
export function OrgData() {
  const store = useStoreContext()
  const [status, setStatus] = useState('')

  const exportOrg = () => {
    const url = URL.createObjectURL(new Blob([orgExport(store.tree)], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `organon-${today()}.org`
    a.click()
    // Not at once: Safari (the iOS home-screen app above all) can drop a download whose URL is already gone.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    recordExport()
    setStatus('')
  }

  const importOrg = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget
    const file = input.files?.[0]
    if (!file) return
    const text = await file.text()
    input.value = ''
    const result = store.dispatch({ type: 'importOrg', text })
    if (!result) {
      setStatus('Nothing to change.')
      return
    }
    const { created, changed } = importSummary(result.ops)
    setStatus(`Imported: ${created} new, ${changed} changed. Undo reverts it.`)
  }

  return (
    <p>
      <button type="button" onClick={exportOrg}>
        Export .org
      </button>{' '}
      <label className="help-file">
        Import .org…
        <input type="file" accept=".org,text/plain" onChange={importOrg} />
      </label>{' '}
      Headings with an ID update their row; the rest are added. Rows missing from the file stay.{' '}
      <span aria-live="polite">{status}</span>
    </p>
  )
}
