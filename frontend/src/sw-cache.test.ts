import { shouldCache } from '@/sw-cache'

const origin = 'https://organon.example'
const u = (path: string) => new URL(path, origin)

describe('shouldCache', () => {
  it('never caches the API', () => {
    expect(shouldCache(u('/api/sync'), origin)).toBe(false)
    expect(shouldCache(u('/api/'), origin)).toBe(false)
  })

  it('never caches cross-origin requests', () => {
    expect(shouldCache(new URL('https://other.example/assets/app.js'), origin)).toBe(false)
  })

  it('caches same-origin assets and fonts', () => {
    expect(shouldCache(u('/assets/index-abc123.js'), origin)).toBe(true)
    expect(shouldCache(u('/assets/quattro-latin-400-normal-xyz.woff2'), origin)).toBe(true)
    expect(shouldCache(u('/icons/icon-192.png'), origin)).toBe(true)
  })

  it('does not treat a lookalike path as the API', () => {
    expect(shouldCache(u('/apiary/x.js'), origin)).toBe(true)
  })
  it('leaves the link-preview posters to the network, so opening one shows the image, not the app', () => {
    expect(shouldCache(u('/og/organum.png'), origin)).toBe(false)
    expect(shouldCache(u('/og'), origin)).toBe(false)
    expect(shouldCache(u('/ogham'), origin)).toBe(true)
  })
  it('leaves the apps page to the network, so opening it shows the page, not the app', () => {
    expect(shouldCache(u('/apps/'), origin)).toBe(false)
    expect(shouldCache(u('/apps'), origin)).toBe(false)
    expect(shouldCache(u('/appsy'), origin)).toBe(true)
  })
  it('leaves the privacy policy to the network, so TestFlight testers reach the page, not the app', () => {
    expect(shouldCache(u('/privacy/'), origin)).toBe(false)
    expect(shouldCache(u('/privacy'), origin)).toBe(false)
    expect(shouldCache(u('/privacyx'), origin)).toBe(true)
  })
})
