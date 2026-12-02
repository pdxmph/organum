// What the iCloud sync needs from CloudKit, as an interface: the real one is cloudkit.ts (CloudKit
// JS in the browser), the tests use fakeCloud.ts. Everything is in the private database's
// `Outline` zone, the Apple apps' zone (organon-apple#63).

/** A record as CloudKit Web Services spells it. */
export type CloudRecord = {
  recordName: string
  recordType: string
  /** The server's version of the record; a save without one is a create. */
  recordChangeTag?: string
  fields: Record<string, { value: unknown } | undefined>
  /** A deleted record, in a list of changes. */
  deleted?: boolean
}

export type ChangesPage = { records: CloudRecord[]; syncToken: string; moreComing: boolean }

/** Per record saved: its new change tag, or CloudKit's error code for it. */
export type SaveResult = { recordName: string; recordChangeTag?: string; error?: string }

export interface CloudClient {
  /** One page of the zone's changes after `token` (null: from the start). */
  fetchChanges(token: string | null): Promise<ChangesPage>
  /** Saves records, each on its own (not atomic). */
  save(records: CloudRecord[]): Promise<SaveResult[]>
  /** The server's copies of these records; ones that don't exist are left out. */
  lookup(names: string[]): Promise<CloudRecord[]>
  /** Creates the `Outline` zone (the first device to sync does it). */
  createZone(): Promise<void>
}

/** Signing in with an Apple ID: the part of the client the loop and the signed-out line use. */
export interface CloudAuth {
  /** Loads CloudKit and checks for a kept sign-in; true when signed in. */
  start(): Promise<boolean>
  /** Puts Apple's sign-in button in `el`; resolves when the person has signed in. */
  signIn(el: HTMLElement): Promise<void>
  /** Resolves when the person signs out (or the sign-in lapses). */
  whenSignedOut(): Promise<void>
}

/** No Apple ID signed in, or the sign-in lapsed. */
export class SignedOut extends Error {
  constructor() {
    super('not signed in to iCloud')
    this.name = 'SignedOut'
  }
}

/** CloudKit couldn't be reached. */
export class Offline extends Error {
  constructor(cause?: unknown) {
    super('offline', { cause })
    this.name = 'Offline'
  }
}

/** The `Outline` zone doesn't exist yet. */
export class ZoneMissing extends Error {
  constructor() {
    super('the Outline zone does not exist')
    this.name = 'ZoneMissing'
  }
}

/** The sync token is too old: fetch from the start. */
export class TokenExpired extends Error {
  constructor() {
    super('sync token expired')
    this.name = 'TokenExpired'
  }
}

/** Per-record error codes that mean the server's copy differs from the one this save was based on. */
export const CONFLICT_CODES = new Set(['CONFLICT', 'EXISTS', 'SERVER_RECORD_CHANGED'])
