import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@/index.css'
import App from '@/App'
import { openDb } from '@/store/db'
import { Store } from '@/store/store'
import { StoreContext } from '@/store/useStore'
import { registerServiceWorker } from '@/sw-update'
import { applyTheme, readTheme } from '@/theme'
import { applyTypography, readTypography } from '@/typography'
import { applyLayout, readLayout } from '@/writing/layout'
import { startServer } from '@/server'
import { startICloud } from '@/icloud'
import { startLocal } from '@/sync/local'
import { databaseName, readBackend, setCurrentBackend } from '@/store/backend'
import { launchRedirect } from '@/startView'
import { isOnboarded, welcomeRedirect } from '@/onboarding/onboarded'

/**
 * The e2e test hook (window.__organon) is on in the dev server, and in a build
 * made with VITE_E2E=1 (the Playwright `sync` project's build, served by
 * the Worker's dev server). `npm run deploy` never sets VITE_E2E, so production has none.
 */
// Before anything renders, so a fixed theme doesn't flash paper while the store boots.
applyTheme(readTheme())
applyTypography(readTypography())
applyLayout(readLayout())

const TEST_HOOK = import.meta.env.DEV || import.meta.env.VITE_E2E === '1'

/** Test hook for the e2e specs: wait for buffered typing to reach IndexedDB, read bodies. */
function installTestHook(store: Store) {
  if (!TEST_HOOK) return
  window.__organon = {
    flush: () => store.flush(),
    bodies: () =>
      Object.fromEntries(
        [...store.tree.nodes.values()].filter((n) => n.deleted_at === null).map((n) => [n.title, n.body]),
      ),
  }
}

/** The view the app opens on (the welcome on a first run, else Settings > Start), in place of `/` only: before the first render, so the Agenda never flashes. */
function openOnStartView(store: Store) {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '')
  const path = location.pathname.slice(base.length) || '/'
  // A first launch on the browser-only backend with nothing in it opens the welcome (issue #10).
  const welcome = welcomeRedirect(path, { onboarded: isOnboarded(), local: backend === 'local', empty: store.tree.children(null).length === 0 })
  const to = welcome ?? launchRedirect(path)
  if (to) history.replaceState(null, '', base + to + location.search + location.hash)
}

/** Starts the app on store; boot() falls back to in-memory when db is null. */
function start(store: Store) {
  registerServiceWorker(() => store.flush())
  openOnStartView(store)
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <StoreContext.Provider value={store}>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <App />
        </BrowserRouter>
      </StoreContext.Provider>
    </StrictMode>,
  )
}

/**
 * Starts syncing, before the first render, so a deep link to a node this
 * device does not have yet waits for the first run. The loop's first run pushes,
 * bootstraps from the server's snapshot if this device has never synced, then
 * pulls; offline or signed out, it says so in store.sync. No storage, no
 * sync: the outbox lives in IndexedDB.
 */
function startSync(store: Store) {
  if (!store.database || store.storageUnavailable) return
  // The browser-only backend has no server: no loop, no sign-in, and the outbox drains locally.
  if (backend === 'local') return void startLocal(store)
  if (backend === 'icloud') {
    void startICloud(store).then(({ syncNow }) => {
      if (TEST_HOOK && window.__organon) window.__organon.sync = syncNow
    })
    return
  }
  const { syncNow } = startServer(store)
  if (TEST_HOOK && window.__organon) window.__organon.sync = syncNow
}

/** Asks the browser not to evict the outline under storage pressure (best effort; Safari may say no). */
function requestPersistentStorage() {
  try {
    void navigator.storage?.persist?.().catch(() => {})
  } catch {
    // Not offered here.
  }
}

const backend = readBackend()
setCurrentBackend(backend)
requestPersistentStorage()
openDb(databaseName(backend))
  .then((db) => Store.boot(db))
  // Whatever went wrong opening storage, the outline still starts, in memory.
  .catch(() => Store.boot(null))
  .then((store) => {
    installTestHook(store)
    startSync(store)
    start(store)
  })
