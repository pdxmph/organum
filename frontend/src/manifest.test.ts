import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const manifest = JSON.parse(readFileSync(resolve(__dirname, '../public/manifest.webmanifest'), 'utf8'))

describe('web app manifest', () => {
  it('names and scopes the app', () => {
    expect(manifest).toMatchObject({
      name: 'Organon',
      short_name: 'Organon',
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
    })
  })

  it('uses the light theme tokens for its colours', () => {
    // Paper's light background, from its generated tokens (design/themes/paper.json).
    const css = readFileSync(resolve(__dirname, 'themes.css'), 'utf8')
    const bg = /--color-background:\s*(#[0-9a-f]{6})/i.exec(css)![1]
    expect(manifest.background_color).toBe(bg)
    expect(manifest.theme_color).toBe(bg)
  })

  it('declares 192, 512 and 512 maskable icons that exist on disk', () => {
    const find = (sizes: string, purpose?: string) =>
      manifest.icons.find((i: { sizes: string; purpose?: string }) => i.sizes === sizes && i.purpose === purpose)
    for (const icon of [find('192x192'), find('512x512'), find('512x512', 'maskable')]) {
      expect(icon).toBeDefined()
      expect(icon.type).toBe('image/png')
      expect(() => readFileSync(resolve(__dirname, '../public', icon.src.replace(/^\//, '')))).not.toThrow()
    }
  })
})
