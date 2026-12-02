// An in-memory CloudKit zone for the tests: change tags, a change log the sync tokens point into,
// conflicts on a stale or missing tag, and a zone that may not exist yet.
import { ZoneMissing, TokenExpired, type ChangesPage, type CloudClient, type CloudRecord, type SaveResult } from './client'

export class FakeCloud implements CloudClient {
  zone = true
  pageSize = 200
  /** Tokens before this sequence number are expired. */
  oldestToken = 0
  records = new Map<string, CloudRecord & { recordChangeTag: string; seq: number }>()
  saves: CloudRecord[][] = []
  private seq = 0
  private tag = 0

  constructor({ zone = true } = {}) {
    this.zone = zone
  }

  /** Writes a record as another device would. */
  put(record: Omit<CloudRecord, 'recordChangeTag'>): string {
    const recordChangeTag = `t${++this.tag}`
    this.records.set(record.recordName, { ...record, recordChangeTag, seq: ++this.seq })
    return recordChangeTag
  }

  async fetchChanges(token: string | null): Promise<ChangesPage> {
    if (!this.zone) throw new ZoneMissing()
    const after = token === null ? 0 : Number(token)
    if (token !== null && after < this.oldestToken) throw new TokenExpired()
    const changed = [...this.records.values()].filter((r) => r.seq > after).sort((a, b) => a.seq - b.seq)
    const page = changed.slice(0, this.pageSize)
    const last = page.at(-1)?.seq ?? Math.max(after, this.seq)
    return {
      records: page.map(({ seq: _s, ...r }) => structuredClone(r)),
      syncToken: String(last),
      moreComing: changed.length > page.length,
    }
  }

  async save(records: CloudRecord[]): Promise<SaveResult[]> {
    this.saves.push(structuredClone(records))
    return records.map((r) => {
      if (!this.zone) return { recordName: r.recordName, error: 'ZONE_NOT_FOUND' }
      const have = this.records.get(r.recordName)
      if (have && have.recordChangeTag !== r.recordChangeTag) return { recordName: r.recordName, error: 'CONFLICT' }
      if (!have && r.recordChangeTag) return { recordName: r.recordName, error: 'NOT_FOUND' }
      const { recordChangeTag: _t, ...rest } = r
      return { recordName: r.recordName, recordChangeTag: this.put(structuredClone(rest)) }
    })
  }

  async lookup(names: string[]): Promise<CloudRecord[]> {
    return names.flatMap((n) => {
      const r = this.records.get(n)
      if (!r) return []
      const { seq: _s, ...rest } = r
      return [structuredClone(rest)]
    })
  }

  async createZone(): Promise<void> {
    this.zone = true
  }
}
