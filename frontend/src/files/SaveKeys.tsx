import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { flashEcho } from '@/editor/emacsMode'
import { orgExport } from '@/model/orgExport'
import { useStoreContext } from '@/store/useStore'
import { appDeps, needsSnapshotNotice, resultText, save, turnSnapshotNoticeOff } from './save'

/** Settings > Data's buttons ask the shell to save with this event (`detail.as`: Save As). */
export const SAVE_EVENT = 'organon:save'

export const requestSave = (as: boolean) => window.dispatchEvent(new CustomEvent(SAVE_EVENT, { detail: { as } }))

/** Cmd+S is Save, Cmd+Shift+S Save As, from anywhere (Emacs's C-x C-s and C-x C-w press them). */
export function isSaveKey(e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'altKey' | 'code' | 'key'>): boolean {
  return e.metaKey && !e.ctrlKey && !e.altKey && (e.code === 'KeyS' || e.key.toLowerCase() === 's')
}

/**
 * Save and Save As (issue #31), mounted once in the app shell: the keys, and on the server backend
 * the notice that a saved file is a snapshot, before the first save (until "Don't show this again").
 */
export function SaveKeys() {
  const store = useStoreContext()
  const [asking, setAsking] = useState<{ as: boolean } | null>(null)
  const [dontShow, setDontShow] = useState(false)
  const returnTo = useRef<Element | null>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const busy = useRef(false)

  const run = async (as: boolean) => {
    if (busy.current) return
    busy.current = true
    try {
      // The tree already holds buffered typing (only its IndexedDB write waits), and awaiting
      // nothing first keeps the key press's user activation for the file dialog.
      const text = resultText(await save(orgExport(store.tree), as, appDeps()))
      if (text) flashEcho(text)
    } finally {
      busy.current = false
    }
  }

  const start = (as: boolean) => {
    if (asking) return
    if (needsSnapshotNotice()) {
      returnTo.current = document.activeElement
      setDontShow(false)
      setAsking({ as })
      return
    }
    void run(as)
  }

  useEffect(() => {
    // Capture: before a row's own keys, and before the browser's Save Page As….
    const onKey = (e: KeyboardEvent) => {
      if (!isSaveKey(e)) return
      e.preventDefault()
      e.stopPropagation()
      if (e.repeat) return
      start(e.shiftKey)
    }
    const onEvent = (e: Event) => start(!!(e as CustomEvent<{ as?: boolean }>).detail?.as)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener(SAVE_EVENT, onEvent)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener(SAVE_EVENT, onEvent)
    }
  })

  useEffect(() => {
    if (asking) saveButton.current?.focus()
  }, [asking])

  if (!asking) return null

  const close = () => {
    setAsking(null)
    const back = returnTo.current
    if (back instanceof HTMLElement) back.focus()
  }
  // A click, so the browser lets the file dialog open.
  const confirm = () => {
    if (dontShow) turnSnapshotNoticeOff()
    const { as } = asking
    close()
    void run(as)
  }
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    }
  }

  return (
    <div className="search-backdrop" onMouseDown={close}>
      <div
        className="search save-notice"
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-notice-title"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <h2 id="save-notice-title">{asking.as ? 'Save As a snapshot' : 'Save a snapshot'}</h2>
        <p>
          This saves the outline as it is now, as an .org file. The server copy is the live one: the file won't change
          unless you save again.
        </p>
        <label>
          <input type="checkbox" checked={dontShow} onChange={(e) => setDontShow(e.target.checked)} /> Don't show this
          again
        </label>
        <div className="save-notice-buttons">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button ref={saveButton} type="button" onClick={confirm}>
            {asking.as ? 'Save As…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}
