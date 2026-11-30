// Pure so it can be unit-tested without the service-worker globals.
// True when the service worker may cache this request's response: same-origin, and not the API.
export function shouldCache(url: URL, origin: string): boolean {
  if (url.origin !== origin) return false
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return false
  return true
}
