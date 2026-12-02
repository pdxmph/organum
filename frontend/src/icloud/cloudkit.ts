// The real CloudClient and CloudAuth: CloudKit JS in the browser, signed in with an Apple ID,
// against the Apple apps' container in Production. Loaded from Apple's CDN on first use, so the
// other backends never fetch it.
import { Offline, SignedOut, TokenExpired, ZoneMissing, type ChangesPage, type CloudAuth, type CloudClient, type CloudRecord, type SaveResult } from './client'
import { ZONE } from './row'

export const CONTAINER = 'iCloud.com.mph.Organon'
/**
 * The container's web API token (CloudKit Console > Tokens & Keys, Production). Public by design:
 * CloudKit accepts it only from the origins listed with it.
 */
export const API_TOKEN = 'd3054e22385445fdf285b8745598c89fcdf8c6ab8b616cbfacbfd3452ef83f7d'
export const SCRIPT_URL = 'https://cdn.apple-cloudkit.com/ck/2/cloudkit.js'
/** The element Apple's sign-in button is drawn in (CloudKit finds it by id). */
export const SIGN_IN_ID = 'organon-apple-sign-in'

// The little of CloudKit JS this uses.
type CKError = { ckErrorCode?: string; serverErrorCode?: string; recordName?: string; message?: string }
type CKResponse = { hasErrors?: boolean; errors?: CKError[]; records?: CloudRecord[]; zones?: Array<{ records: CloudRecord[]; syncToken: string; moreComing: boolean }> }
type CKDatabase = {
  fetchRecordZoneChanges(args: unknown): Promise<CKResponse>
  saveRecords(records: unknown[], options: unknown): Promise<CKResponse>
  fetchRecords(names: unknown[], options: unknown): Promise<CKResponse>
  saveRecordZones(zones: unknown[]): Promise<CKResponse>
}
type CKContainer = {
  privateCloudDatabase: CKDatabase
  setUpAuth(): Promise<unknown>
  whenUserSignsIn(): Promise<unknown>
  whenUserSignsOut(): Promise<unknown>
}
type CloudKitJS = { configure(config: unknown): void; getDefaultContainer(): CKContainer }

declare global {
  interface Window {
    CloudKit?: CloudKitJS
  }
}

let loading: Promise<CKContainer> | null = null

/** Loads CloudKit JS once and configures the container. */
function container(): Promise<CKContainer> {
  loading ??= new Promise<CloudKitJS>((resolve, reject) => {
    if (window.CloudKit) return resolve(window.CloudKit)
    const s = document.createElement('script')
    s.src = SCRIPT_URL
    s.async = true
    s.onload = () => (window.CloudKit ? resolve(window.CloudKit) : reject(new Offline()))
    s.onerror = () => reject(new Offline())
    document.head.appendChild(s)
  })
    .then((CK) => {
      CK.configure({
        containers: [
          {
            containerIdentifier: CONTAINER,
            apiTokenAuth: { apiToken: API_TOKEN, persist: true, signInButton: { id: SIGN_IN_ID, theme: 'black' } },
            environment: 'production',
          },
        ],
      })
      return CK.getDefaultContainer()
    })
    .catch((err) => {
      // A failed load tries again next time.
      loading = null
      throw err instanceof Offline ? err : new Offline(err)
    })
  return loading
}

const SIGNED_OUT = new Set(['AUTHENTICATION_REQUIRED', 'AUTHENTICATION_FAILED'])
const EXPIRED = new Set(['CHANGE_TOKEN_EXPIRED', 'SYNC_TOKEN_EXPIRED'])

/** Turns a CloudKit failure into the client's errors: signed out, no zone, an old token, else offline. */
function mapError(err: unknown): Error {
  const code = (err as CKError)?.ckErrorCode ?? (err as CKError)?.serverErrorCode
  if (code && SIGNED_OUT.has(code)) return new SignedOut()
  if (code === 'ZONE_NOT_FOUND') return new ZoneMissing()
  if (code && EXPIRED.has(code)) return new TokenExpired()
  if (!code || code === 'NETWORK_ERROR' || code === 'THROTTLED' || code === 'TRY_AGAIN_LATER' || code === 'SERVICE_UNAVAILABLE') return new Offline(err)
  return Object.assign(new Error(`CloudKit: ${code}`), { code })
}

/** Runs a CloudKit call; a rejection, or a response whose only errors are request-wide, throws mapped. */
async function call(fn: () => Promise<CKResponse>): Promise<CKResponse> {
  try {
    return await fn()
  } catch (err) {
    throw mapError(err)
  }
}

const zoneID = { zoneName: ZONE }

const tidy = (r: CloudRecord): CloudRecord => ({
  recordName: r.recordName,
  recordType: r.recordType,
  recordChangeTag: r.recordChangeTag,
  fields: r.fields ?? {},
  ...(r.deleted ? { deleted: true } : {}),
})

export const cloudKitClient: CloudClient = {
  async fetchChanges(token) {
    const db = (await container()).privateCloudDatabase
    const res = await call(() => db.fetchRecordZoneChanges([{ zoneID, ...(token ? { syncToken: token } : {}), resultsLimit: 200 }]))
    if (res.hasErrors && res.errors?.[0]) throw mapError(res.errors[0])
    const z = res.zones?.[0]
    if (!z) throw new Offline()
    return { records: z.records.map(tidy), syncToken: z.syncToken, moreComing: z.moreComing } satisfies ChangesPage
  },

  async save(records) {
    const db = (await container()).privateCloudDatabase
    const res = await call(() => db.saveRecords(records.map((r) => ({ ...r, zoneID })), { zoneID, atomic: false }))
    const out: SaveResult[] = (res.records ?? []).map((r) => ({ recordName: r.recordName, recordChangeTag: r.recordChangeTag }))
    for (const e of res.errors ?? []) {
      const code = e.ckErrorCode ?? e.serverErrorCode ?? 'UNKNOWN'
      if (SIGNED_OUT.has(code)) throw new SignedOut()
      if (e.recordName) out.push({ recordName: e.recordName, error: code })
      else throw mapError(e)
    }
    return out
  },

  async lookup(names) {
    const db = (await container()).privateCloudDatabase
    const res = await call(() => db.fetchRecords(names.map((recordName) => ({ recordName, zoneID })), { zoneID }))
    for (const e of res.errors ?? []) {
      const code = e.ckErrorCode ?? e.serverErrorCode
      if (code !== 'NOT_FOUND') throw mapError(e)
    }
    return (res.records ?? []).map(tidy)
  },

  async createZone() {
    const db = (await container()).privateCloudDatabase
    const res = await call(() => db.saveRecordZones([{ zoneID }]))
    if (res.hasErrors && res.errors?.[0]) throw mapError(res.errors[0])
  },
}

export const cloudKitAuth: CloudAuth = {
  async start() {
    const c = await container()
    try {
      return Boolean(await c.setUpAuth())
    } catch (err) {
      const e = mapError(err)
      if (e instanceof SignedOut) return false
      throw e
    }
  },

  async signIn(el) {
    el.id = SIGN_IN_ID
    const c = await container()
    // setUpAuth draws Apple's button in the element when no one is signed in.
    if (await c.setUpAuth().catch(() => null)) return
    await c.whenUserSignsIn()
  },

  async whenSignedOut() {
    await (await container()).whenUserSignsOut()
  },
}
