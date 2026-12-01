/** First-run onboarding (issue #10): whether this device has been through the welcome, and when a launch shows it. */

const KEY = 'organon:onboarded'

export function isOnboarded(): boolean {
  try {
    return localStorage.getItem(KEY) !== null
  } catch {
    // No storage: never nag; the welcome is still in Settings.
    return true
  }
}

/** Finishing or skipping the welcome. */
export function markOnboarded(now = Date.now()) {
  try {
    localStorage.setItem(KEY, String(now))
  } catch {
    // No storage: nothing to remember.
  }
}

export function resetOnboarded() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // No storage.
  }
}

/**
 * Where a launch on `pathname` should go for the welcome, or null. Only a plain launch on `/`, only on
 * the browser-only backend (the server's outline arrives after the first sync, so an empty tree there
 * says nothing), only with an empty outline, and only once.
 */
export function welcomeRedirect(
  pathname: string,
  { onboarded, local, empty }: { onboarded: boolean; local: boolean; empty: boolean },
): string | null {
  if (pathname !== '/' || onboarded || !local || !empty) return null
  return '/welcome'
}
