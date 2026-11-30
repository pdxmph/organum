import { afterEach, describe, expect, it } from 'vitest'
import { launchRedirect, readStartView, reloadStartView, setStartView } from './startView'

afterEach(() => setStartView('agenda'))

describe('start view (issue #8)', () => {
  it('defaults to the Agenda, which needs no redirect', () => {
    localStorage.clear()
    reloadStartView()
    expect(readStartView()).toBe('agenda')
    expect(launchRedirect('/')).toBeNull()
  })

  it('persists per device and redirects a launch on / only', () => {
    setStartView('outline')
    expect(localStorage.getItem('organon:start-view')).toBe('outline')
    expect(launchRedirect('/')).toBe('/outline')
    expect(launchRedirect('/n/abc')).toBeNull()
    expect(launchRedirect('/open')).toBeNull()
    setStartView('log')
    expect(launchRedirect('/')).toBe('/log')
  })

  it('ignores a stored value it does not know', () => {
    localStorage.setItem('organon:start-view', 'nonsense')
    reloadStartView()
    expect(readStartView()).toBe('agenda')
  })
})
