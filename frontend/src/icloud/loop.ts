// Schedules iCloud sync runs, as the server's loop does (server/loop.ts): one run at a time, a
// second after a local edit, on `online`, on becoming visible or focused (switching back from
// another app to a window that never left the screen is only a focus), and every intervalMs while visible.
// Signed out, it waits: the signed-out line's Apple button calls syncNow once the person signs in.
import type { Store } from '@/store/store'
import { Offline, SignedOut, type CloudAuth, type CloudClient } from './client'
import { syncOnce } from './sync'

export type ICloudLoopOptions = {
  intervalMs?: number
  debounceMs?: number
  /** Runs once before the first sync, signed in (bringing an outline along). */
  beforeFirst?: () => Promise<void>
}

export type ICloudLoop = { syncNow: () => Promise<void>; stop: () => void }

export function startICloudLoop(
  store: Store,
  cloud: CloudClient,
  auth: CloudAuth,
  { intervalMs = 10_000, debounceMs = 1000, beforeFirst }: ICloudLoopOptions = {},
): ICloudLoop {
  let busy: Promise<void> | null = null
  let again = false
  let stopped = false
  let started = false
  let firstDone = false
  let interval: ReturnType<typeof setInterval> | null = null
  let debounce: ReturnType<typeof setTimeout> | null = null
  let seenLocal = store.localOpCount
  store.setFirstSyncSettled(false)

  const signedOut = () => store.auth === 'signed_out'
  const startInterval = () => {
    if (interval !== null || stopped) return
    interval = setInterval(() => {
      if (document.visibilityState === 'visible') void syncNow()
    }, intervalMs)
  }
  const stopInterval = () => {
    if (interval !== null) clearInterval(interval)
    interval = null
  }
  const markSignedOut = () => {
    store.setSync('signed_out')
    store.setAuth('signed_out')
    stopInterval()
    again = false
  }
  const watchSignOut = () =>
    void auth.whenSignedOut().then(() => {
      if (!stopped) markSignedOut()
    }, () => {})

  const run = async () => {
    store.setSync('syncing')
    try {
      if (!started) {
        if (!(await auth.start())) throw new SignedOut()
        started = true
        watchSignOut()
      }
      if (!firstDone) {
        await beforeFirst?.()
        firstDone = true
      }
      await syncOnce(store, cloud)
      store.setSync('synced')
      if (signedOut()) {
        store.setAuth('ok')
        startInterval()
      }
    } catch (err) {
      if (err instanceof SignedOut) {
        // A sign-in starts afresh: CloudKit checks for it again before the next run.
        started = false
        markSignedOut()
        return
      }
      if (!(err instanceof Offline)) console.warn('organon icloud:', err)
      store.setSync(signedOut() ? 'signed_out' : 'offline')
    }
  }

  const syncNow = (): Promise<void> => {
    if (stopped) return Promise.resolve()
    if (busy) {
      again = true
      return busy
    }
    busy = (async () => {
      do {
        again = false
        await run()
        store.setFirstSyncSettled(true)
      } while (again && !stopped)
    })().finally(() => {
      busy = null
    })
    return busy
  }

  const onOnline = () => void syncNow()
  const onVisibility = () => {
    if (document.visibilityState === 'visible' && !signedOut()) void syncNow()
  }
  const unsubscribe = store.subscribe(() => {
    if (store.localOpCount === seenLocal) return
    seenLocal = store.localOpCount
    if (signedOut() || stopped) return
    if (debounce !== null) clearTimeout(debounce)
    debounce = setTimeout(() => {
      debounce = null
      void store.flush().then(syncNow)
    }, debounceMs)
  })

  const onFocus = () => {
    if (!signedOut()) void syncNow()
  }
  window.addEventListener('online', onOnline)
  window.addEventListener('focus', onFocus)
  document.addEventListener('visibilitychange', onVisibility)
  startInterval()
  void syncNow()

  return {
    syncNow,
    stop() {
      stopped = true
      store.setFirstSyncSettled(true)
      stopInterval()
      if (debounce !== null) clearTimeout(debounce)
      unsubscribe()
      window.removeEventListener('online', onOnline)
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
    },
  }
}
