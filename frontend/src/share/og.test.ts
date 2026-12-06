import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ogTags, PAGES, pageOgTags, posters, SHARES, withShareTags } from './og'

describe('ogTags', () => {
  it("points the workshop build at organum and its own poster", () => {
    const html = ogTags('organum')
    expect(html).toContain('<meta property="og:image" content="https://organum.puddingtime.net/og/organum.png" />')
    expect(html).toContain('<meta property="og:url" content="https://organum.puddingtime.net/" />')
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />')
    expect(html).toContain('<meta property="og:title" content="Organum: Organon’s workshop, where new features are tried first" />')
    expect(html).not.toContain('organon.puddingtime.net')
  })

  it('gives the hosted build its own name, words and poster', () => {
    const html = ogTags('organon')
    expect(html).toContain('content="https://organon.puddingtime.net/og/organon.png"')
    expect(html).toContain(`content="${SHARES.organon.description}"`)
    expect(html).not.toContain('organum')
    expect(html).not.toContain('neatstats')
  })

  it("carries organum's NeatStats verification tag", () => {
    expect(ogTags('organum')).toContain('<meta name="neatstats_verification" content="NeatStats:47a51076f8f2f7ce" />')
  })

  it('escapes quotes and angle brackets in the copy', () => {
    const saved = SHARES.organum.description
    SHARES.organum.description = 'a "quoted" <b> & c'
    try {
      expect(ogTags('organum')).toContain('content="a &quot;quoted&quot; &lt;b&gt; &amp; c"')
    } finally {
      SHARES.organum.description = saved
    }
  })
})

describe('withShareTags', () => {
  const index = readFileSync(resolve(__dirname, '../../index.html'), 'utf8')

  it('fills the marker in index.html and names the page for the build', () => {
    const html = withShareTags(index, 'organum')
    expect(index).toContain('<!-- og-tags -->')
    expect(html).not.toContain('<!-- og-tags -->')
    expect(html).toContain('<title>Organum</title>')
    expect(html).toContain('<meta name="apple-mobile-web-app-title" content="Organum" />')
    expect(html).toContain('og:image')
    expect(html).toMatch(/<script src="https:\/\/neatstats\.net\/view\.js"><\/script>\n<\/body>/)
  })

  it('leaves the hosted build named Organon', () => {
    const html = withShareTags(index, 'organon')
    expect(html).toContain('<title>Organon</title>')
    expect(html).not.toContain('Organum')
    expect(html).not.toContain('neatstats')
  })
})

describe('page posters', () => {
  it('gives /apps/ its own Paper poster and URL', () => {
    const html = pageOgTags('apps')
    expect(PAGES.apps.theme).toBe('paper')
    expect(html).toContain('<meta property="og:url" content="https://organon.puddingtime.net/apps/" />')
    expect(html).toContain('<meta property="og:image" content="https://organon.puddingtime.net/og/apps.png" />')
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />')
    expect(html).not.toContain('name="description"')
  })

  it('keeps the static /apps/ page carrying exactly those tags', () => {
    const page = readFileSync(resolve(__dirname, '../../public/apps/index.html'), 'utf8')
    for (const line of pageOgTags('apps').split('\n')) expect(page).toContain(line.trim())
  })

  it('has a rendered poster for every page and variant', () => {
    for (const p of posters()) expect(existsSync(resolve(__dirname, '../../public' + p.file))).toBe(true)
  })
})
