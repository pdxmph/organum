import { useSyncExternalStore } from 'react'

/** The view the app opens on (issue #8), per device. The Agenda is the default and the `/` route. */
export type StartView = 'agenda' | 'open' | 'log' | 'outline'

export const START_VIEWS: Array<{ id: StartView; label: string; path: string }> = [
  { id: 'agenda', label: 'Agenda', path: '/' },
  { id: 'open', label: 'Open tasks', path: '/open' },
  { id: 'log', label: 'Log', path: '/log' },
  { id: 'outline', label: 'Outline', path: '/outline' },
]

const KEY = 'organon:start-view'
const listeners = new Set<() => void>()

export function readStartView(): StartView {
  try {
    const v = localStorage.getItem(KEY)
    return START_VIEWS.some((s) => s.id === v) ? (v as StartView) : 'agenda'
  } catch {
    return 'agenda'
  }
}

let current: StartView = readStartView()

export function setStartView(v: StartView) {
  current = v
  try {
    if (v === 'agenda') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, v)
  } catch {
    // No storage: the setting lasts the session.
  }
  for (const l of listeners) l()
}

/** Re-reads storage (tests). */
export function reloadStartView() {
  current = readStartView()
  for (const l of listeners) l()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

export const useStartView = () => useSyncExternalStore(subscribe, () => current)

/**
 * Where a launch on `pathname` should go instead, or null to stay. Only `/` (the manifest's start_url, or
 * a plain visit) is redirected; a deep link never is.
 */
export function launchRedirect(pathname: string, start: StartView = current): string | null {
  if (pathname !== '/' || start === 'agenda') return null
  return START_VIEWS.find((s) => s.id === start)!.path
}
