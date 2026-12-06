// Pure so it can be unit-tested without the service-worker globals.
// True when the service worker may cache this request's response: same-origin, not the API, and not
// the link-preview posters under /og/ (#17), the apps page under /apps/ (#74) or the privacy policy under
// /privacy/ (organon-apple#97): opening one is a navigation, which would get the app shell.
const NETWORK_ONLY = ['/api', '/og', '/apps', '/privacy']

export function shouldCache(url: URL, origin: string): boolean {
  if (url.origin !== origin) return false
  return !NETWORK_ONLY.some((p) => url.pathname === p || url.pathname.startsWith(p + '/'))
}
