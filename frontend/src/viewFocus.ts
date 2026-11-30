import { useEffect, useRef } from 'react'

/** Nothing holds focus: the body has it, or the focused element is gone (a row that unmounted). */
function nothingFocused(): boolean {
  const active = document.activeElement
  return active === null || active === document.body || !active.isConnected
}

/**
 * A page with no field of its own (Agenda, Open, Log, Help, Settings, Preview) takes focus on arrival and
 * when the window comes back, so keys reach the app without a click first (issue #11). Never over a field
 * or palette that already holds focus. Give the element `tabIndex={-1}`.
 */
export function useViewFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const take = () => {
      if (ref.current && nothingFocused()) ref.current.focus({ preventScroll: true })
    }
    take()
    window.addEventListener('focus', take)
    return () => window.removeEventListener('focus', take)
  }, [])
  return ref
}
