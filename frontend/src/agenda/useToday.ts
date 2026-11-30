import { useEffect, useRef, useState } from 'react'
import { today } from '@/model/orgDate'

/** How often an open view re-reads the date, so it rolls over at midnight. */
const TICK_MS = 60_000

/**
 * Today's local date (`YYYY-MM-DD`), re-read once a minute and whenever the
 * page becomes visible (a phone asleep across midnight runs no interval).
 * Re-renders only when the date has changed.
 */
export function useToday(): string {
  const [day, setDay] = useState(() => today())
  const current = useRef(day)

  useEffect(() => {
    const check = () => {
      const next = today()
      if (next === current.current) return
      current.current = next
      setDay(next)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') check()
    }
    const timer = setInterval(check, TICK_MS)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return day
}
