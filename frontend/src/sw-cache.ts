// Pure so it can be unit-tested without the service-worker globals.
// True when the service worker may cache this request's response: same-origin, not the API, and not
// the link-preview posters under /og/ (#17): opening one is a navigation, which would get the app shell.
export function shouldCache(url: URL, origin: string): boolean {
  if (url.origin !== origin) return false
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return false
  if (url.pathname === '/og' || url.pathname.startsWith('/og/')) return false
  return true
}
