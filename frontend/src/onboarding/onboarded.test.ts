import { afterEach, describe, expect, it } from 'vitest'
import { isOnboarded, markOnboarded, resetOnboarded, welcomeRedirect } from './onboarded'

afterEach(() => localStorage.clear())

describe('onboarding flag (issue #10)', () => {
  it('is off until marked, and reset clears it', () => {
    expect(isOnboarded()).toBe(false)
    markOnboarded()
    expect(isOnboarded()).toBe(true)
    expect(localStorage.getItem('organon:onboarded')).not.toBeNull()
    resetOnboarded()
    expect(isOnboarded()).toBe(false)
  })
})

describe('welcomeRedirect', () => {
  const fresh = { onboarded: false, local: true, empty: true }

  it('sends a first launch on / to the welcome', () => {
    expect(welcomeRedirect('/', fresh)).toBe('/welcome')
  })

  it('leaves deep links alone', () => {
    expect(welcomeRedirect('/outline', fresh)).toBeNull()
    expect(welcomeRedirect('/n/abc', fresh)).toBeNull()
  })

  it('never shows once onboarded, with an outline, or on the server backend', () => {
    expect(welcomeRedirect('/', { ...fresh, onboarded: true })).toBeNull()
    expect(welcomeRedirect('/', { ...fresh, empty: false })).toBeNull()
    expect(welcomeRedirect('/', { ...fresh, local: false })).toBeNull()
  })
})
