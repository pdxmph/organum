/** Set by main.tsx on the dev server and in VITE_E2E=1 builds, for the Playwright specs. */
interface Window {
  __organon?: {
    flush: () => Promise<void>
    /** Each live node's body, keyed by title. */
    bodies: () => Record<string, string>
    /** Runs a sync now (set once the sync loop starts). */
    sync?: () => Promise<void>
  }
}
