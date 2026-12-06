import { afterEach, describe, expect, it } from 'vitest'
import { REMIND_AFTER_MS, SERVER_DATABASE, databaseName, exportOverdue, recordExport, recordLocalEdit, resolveBackend, startLocalClock } from './backend'

const DAY = 24 * 60 * 60 * 1000

describe('backend', () => {
  afterEach(() => {
    for (const k of ['organon:lastExport', 'organon:lastLocalEdit', 'organon:localSince']) localStorage.removeItem(k)
  })

  it('the browser is local unless iCloud was chosen; a server choice from before is local now', () => {
    expect(resolveBackend(null)).toBe('local')
    expect(resolveBackend('server')).toBe('local')
    expect(resolveBackend('garbage')).toBe('local')
    expect(resolveBackend('local')).toBe('local')
    expect(resolveBackend('icloud')).toBe('icloud')
  })

  it('each backend has its own database; the old server backend kept the one named organon', () => {
    expect(databaseName('local')).toBe('organon-local')
    expect(databaseName('icloud')).toBe('organon-icloud')
    expect(SERVER_DATABASE).toBe('organon')
  })

  it('reminds only with edits since an export more than a week old', () => {
    const t0 = 1_000_000_000_000
    startLocalClock(t0)
    expect(exportOverdue(t0 + 10 * DAY)).toBe(false) // no edits yet
    recordLocalEdit(t0 + DAY)
    expect(exportOverdue(t0 + 2 * DAY)).toBe(false) // not a week yet
    expect(exportOverdue(t0 + REMIND_AFTER_MS + 1)).toBe(true)
    recordExport(t0 + 8 * DAY)
    expect(exportOverdue(t0 + 20 * DAY)).toBe(false) // nothing edited since
    recordLocalEdit(t0 + 9 * DAY)
    expect(exportOverdue(t0 + 10 * DAY)).toBe(false)
    expect(exportOverdue(t0 + 16 * DAY)).toBe(true)
  })
})
