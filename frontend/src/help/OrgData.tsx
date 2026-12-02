import { useState, type ChangeEvent } from 'react'
import { orgExport } from '@/model/orgExport'
import { importSummary } from '@/model/orgImport'
import { parseOrg } from '@/model/orgParse'
import { mergeStates, type TodoStates } from '@/model/todoStates'
import { today } from '@/model/orgDate'
import { useStoreContext } from '@/store/useStore'
import { recordExport } from '@/store/backend'
import { canKeepFile, downloadText, forgetSavedFile, useSavedFile } from '@/files/save'
import { requestSave } from '@/files/SaveKeys'

/** Export the outline as one .org file (built here, so it works offline), or import one: a single undoable edit. */
export function OrgData() {
  const store = useStoreContext()
  const [status, setStatus] = useState('')
  /** States an imported file declared (#+TODO) that the outline lacks, and the set with them added (issue #39). */
  const [offer, setOffer] = useState<{ added: string[]; states: TodoStates } | null>(null)

  const exportOrg = () => {
    downloadText(orgExport(store.tree), `organon-${today()}.org`)
    recordExport()
    setStatus('')
  }

  const importOrg = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget
    const file = input.files?.[0]
    if (!file) return
    const text = await file.text()
    input.value = ''
    const declared = parseOrg(text).todoStates
    const merged = declared ? mergeStates(store.todoStates, declared) : null
    setOffer(merged && merged.added.length > 0 ? merged : null)
    const result = store.dispatch({ type: 'importOrg', text })
    if (!result) {
      setStatus('Nothing to change.')
      return
    }
    const { created, changed } = importSummary(result.ops)
    setStatus(`Imported: ${created} new, ${changed} changed. Undo reverts it.`)
  }

  return (
    <>
      <SaveLine />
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
      {offer && (
        <p className="import-states">
          This file has states you don&rsquo;t: {offer.added.join(', ')}.{' '}
          <button
            type="button"
            onClick={() => {
              store.setStates(offer.states)
              setOffer(null)
              setStatus('Added to your states (Settings > States).')
            }}
          >
            Add {offer.added.length === 1 ? 'it' : 'them'}
          </button>{' '}
          <button type="button" onClick={() => setOffer(null)}>
            Not now
          </button>
        </p>
      )}
    </>
  )
}

/** Save and Save As (issue #31): where Cmd+S writes, and the buttons for both. */
function SaveLine() {
  const file = useSavedFile()
  const keep = canKeepFile()
  return (
    <p>
      <button type="button" onClick={() => requestSave(false)}>
        Save
      </button>{' '}
      <button type="button" onClick={() => requestSave(true)}>
        Save As…
      </button>{' '}
      {!keep && 'Cmd+S saves the outline as an .org file. This browser downloads a new copy each time.'}
      {keep &&
        file === null &&
        'Cmd+S saves the outline as an .org file. The first save asks where; later saves write the same file. Cmd+Shift+S saves to a new one.'}
      {keep && file !== null && (
        <>
          Cmd+S saves to <strong>{file}</strong>; Cmd+Shift+S saves to a new file.{' '}
          <button type="button" onClick={() => void forgetSavedFile()}>
            Forget file
          </button>
        </>
      )}
    </p>
  )
}
