import { afterEach, describe, expect, it } from 'vitest'
import { REMIND_AFTER_MS, databaseName, exportOverdue, recordExport, recordLocalEdit, resolveBackend, startLocalClock } from './backend'

const DAY = 24 * 60 * 60 * 1000

describe('backend', () => {
  afterEach(() => {
    for (const k of ['organon:lastExport', 'organon:lastLocalEdit', 'organon:localSince']) localStorage.removeItem(k)
  })

  it('the standalone build is always local; the hosted one is the server unless local was chosen', () => {
    expect(resolveBackend(null, true)).toBe('local')
    expect(resolveBackend('server', true)).toBe('local')
    expect(resolveBackend(null, false)).toBe('server')
    expect(resolveBackend('garbage', false)).toBe('server')
    expect(resolveBackend('local', false)).toBe('local')
  })

  it('iCloud, once chosen, holds in either build', () => {
    expect(resolveBackend('icloud', true)).toBe('icloud')
    expect(resolveBackend('icloud', false)).toBe('icloud')
  })

  it('each backend has its own database, the server keeping the one every device has today', () => {
    expect(databaseName('server')).toBe('organon')
    expect(databaseName('local')).toBe('organon-local')
    expect(databaseName('icloud')).toBe('organon-icloud')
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
