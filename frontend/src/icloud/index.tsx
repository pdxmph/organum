// The iCloud backend's entry point (organon-apple#76): the loop, the corner word and the
// signed-out line with Apple's sign-in button. Outside src/server, so the public organum build
// has it too.
import { useEffect, useRef, useState } from 'react'
import type { Store } from '@/store/store'
import type { SyncState } from '@/store/store'
import { useStore, useStoreContext } from '@/store/useStore'
import type { CloudAuth, CloudClient } from './client'
import { startICloudLoop, type ICloudLoop } from './loop'
import { bringAlong } from './import'

let session: { loop: ICloudLoop; auth: CloudAuth } | null = null

/** Starts syncing with iCloud; CloudKit JS loads only now, on the iCloud backend. */
export async function startICloud(store: Store, deps?: { cloud: CloudClient; auth: CloudAuth }): Promise<ICloudLoop> {
  const { cloud, auth }: { cloud: CloudClient; auth: CloudAuth } =
    deps ?? (await import('./cloudkit').then((m) => ({ cloud: m.cloudKitClient, auth: m.cloudKitAuth })))
  const loop = startICloudLoop(store, cloud, auth, { beforeFirst: () => bringAlong(store) })
  session = { loop, auth }
  return loop
}

const WORDS: Record<SyncState, string> = { synced: 'iCloud', syncing: 'syncing', offline: 'offline', signed_out: 'signed out' }
const SYNCING_DELAY_MS = 400

/** The corner word on the iCloud backend: "iCloud" when synced; "syncing" only once it has lasted. */
export function ICloudStatus() {
  const store = useStoreContext()
  const sync = useStore(store, (s) => s.sync)
  const [shown, setShown] = useState<SyncState>(sync)
  useEffect(() => {
    if (sync !== 'syncing') return void setShown(sync)
    const t = setTimeout(() => setShown('syncing'), SYNCING_DELAY_MS)
    return () => clearTimeout(t)
  }, [sync])
  return (
    <div role="status" className="sync-status" title={shown === 'synced' ? 'Synced with iCloud' : undefined}>
      {WORDS[shown]}
    </div>
  )
}

/** One line at the top while no Apple ID is signed in, with Apple's button; signing in syncs at once. */
export function ICloudSignedOut() {
  const store = useStoreContext()
  const auth = useStore(store, (s) => s.auth)
  const button = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    if (auth !== 'signed_out' || !button.current || !session) return
    const { loop, auth: cloudAuth } = session
    let live = true
    cloudAuth.signIn(button.current).then(
      () => live && void loop.syncNow(),
      () => {},
    )
    return () => {
      live = false
    }
  }, [auth])
  if (auth !== 'signed_out') return null
  return (
    <p role="alert" className="notice icloud-signin">
      Not syncing: sign in with your Apple ID. Your outline stays in this browser. <span ref={button} />
    </p>
  )
}
