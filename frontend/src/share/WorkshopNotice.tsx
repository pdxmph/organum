import { useState } from 'react'
import { IS_ORGANUM } from '@/experiments'

// A new key on purpose: people who dismissed the old "Organum is now Organon" notice see this once.
const KEY = 'organon:workshopNoticeOff'

function off(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

/**
 * One line at the top of organum (issue #96): it is Organon's workshop, where features are tried
 * first. They may change or go away, so export now and then; Organon itself is at organon.puddingtime.net.
 */
export function WorkshopNotice({ organum = IS_ORGANUM }: { organum?: boolean }) {
  const [hidden, setHidden] = useState(off)
  if (!organum || hidden) return null
  const dismiss = () => {
    try {
      localStorage.setItem(KEY, '1')
    } catch {
      // No storage: it shows again next launch.
    }
    setHidden(true)
  }
  return (
    <p role="status" className="notice">
      Organum is Organon’s workshop: new features are tried here first, and may change or go away. Export now and then
      (Settings &gt; Data). Organon is at <a href="https://organon.puddingtime.net/">organon.puddingtime.net</a>.{' '}
      <button type="button" className="notice-action" onClick={dismiss}>
        Dismiss
      </button>
    </p>
  )
}
