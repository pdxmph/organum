/// <reference lib="WebWorker" />
import { shouldCache } from './sw-cache'

declare const __BUILD_HASH__: string

const sw = self as unknown as ServiceWorkerGlobalScope
const PREFIX = 'organon-'
const CACHE = `${PREFIX}${__BUILD_HASH__}`
const SHELL = '/' // the navigation fallback; "/" rather than "/index.html" so a host that redirects the latter can't poison the cache

// Always fetched fresh so a new deploy is noticed.
const NETWORK_FIRST = new Set(['/manifest.webmanifest', '/sw.js', '/sw-manifest.json'])

sw.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      // dist/sw-manifest.json is written by scripts/post-build.mjs: every file of the built shell.
      const res = await fetch('/sw-manifest.json', { cache: 'reload' })
      if (!res.ok) throw new Error(`sw-manifest.json: ${res.status}`)
      const urls: string[] = await res.json()
      const cache = await caches.open(CACHE)
      await cache.addAll(urls.map((u) => new Request(u, { cache: 'reload' })))
      await sw.skipWaiting()
    })(),
  )
})

sw.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n)))
      await sw.clients.claim()
    })(),
  )
})

// Only hashed build output is cached at runtime; everything else is precached or not cached at all.
// An unknown /assets/ path can come back as the SPA fallback HTML, which must never be stored.
function cacheable(url: URL, res: Response): boolean {
  return (
    res.ok &&
    !res.redirected &&
    url.pathname.startsWith('/assets/') &&
    !(res.headers.get('content-type') ?? '').includes('text/html')
  )
}

async function networkFirst(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE)
  try {
    const res = await fetch(request)
    // These few files are all in the precache, so refreshing them is always allowed.
    if (res.ok && !res.redirected) await cache.put(request, res.clone())
    return res
  } catch (err) {
    const cached = await cache.match(request)
    if (cached) return cached
    throw err
  }
}

async function cacheFirst(request: Request, key: Request | string = request): Promise<Response> {
  const cache = await caches.open(CACHE)
  const cached = await cache.match(key)
  if (cached) return cached
  const res = await fetch(request)
  if (cacheable(new URL(request.url), res)) await cache.put(request, res.clone())
  return res
}

sw.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  // Not ours (API, cross-origin): don't call respondWith, so the browser does a plain fetch and
  // failures reach the app exactly as they would without a service worker.
  if (!shouldCache(url, sw.location.origin)) return

  if (NETWORK_FIRST.has(url.pathname)) {
    event.respondWith(networkFirst(request))
  } else if (request.mode === 'navigate') {
    event.respondWith(cacheFirst(new Request(SHELL), SHELL).catch(() => fetch(request)))
  } else {
    event.respondWith(cacheFirst(request))
  }
})
