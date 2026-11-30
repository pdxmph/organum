import type { Store } from '@/store/store'

/**
 * organum is the browser-only Organon: there is no server to sync with. This module stands in for
 * the server backend so the app builds without it; the build is always local only (HAS_SERVER).
 */
export { HAS_SERVER } from './flag'

export function startServer(_store: Store): { syncNow: () => Promise<void> } {
  throw new Error('organum has no server backend')
}

export function ServerStatus() {
  return null
}

export function SignedOutNotice() {
  return null
}
