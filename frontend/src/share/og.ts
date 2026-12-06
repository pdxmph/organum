// What a shared link shows (issue #17): the og:/twitter: tags in index.html and the words on the
// poster (scripts/poster.html, rendered by scripts/make-poster.ts into public/og/). One variant per
// build: `organon` for organon.puddingtime.net, `organum` for organum.puddingtime.net, Organon's
// workshop (issue #96).

export type Variant = 'organon' | 'organum'

export type Share = {
  name: string
  origin: string
  /** One line: og:title after the name, and the poster's tagline. */
  tagline: string
  /** og:description. */
  description: string
  /** The poster's points, under the tagline. */
  points: string[]
  /** Other `<meta name content>` tags this site needs, such as a service's ownership check. */
  meta?: [string, string][]
  /** External scripts this site loads, at the end of <body> (organum's NeatStats counter). */
  scripts?: string[]
}

export const SHARES: Record<Variant, Share> = {
  organum: {
    name: 'Organum',
    origin: 'https://organum.puddingtime.net',
    tagline: 'Organon’s workshop, where new features are tried first.',
    description:
      'The org-mode outliner Organon, with the features still being tried: they may change or go away, and the ones that work move to Organon. In your browser with no account, or on your own iCloud. .org files in and out.',
    points: [
      'Organon, with the features still being tried',
      'They may change or go away; the good ones move to Organon',
      'No account; your outline stays in your browser or your iCloud',
    ],
    meta: [['neatstats_verification', 'NeatStats:47a51076f8f2f7ce']],
    scripts: ['https://neatstats.net/view.js'],
  },
  organon: {
    name: 'Organon',
    origin: 'https://organon.puddingtime.net',
    tagline: 'An org-mode outliner for the browser, the Mac and the iPhone.',
    description:
      'Outline, agenda and TODOs with dates, tags, priorities and dated notes. In your browser with no account, or synced with the Mac and iPhone apps through your own iCloud. .org files in and out.',
    points: [
      'Outline, agenda and TODOs, with dates, tags and notes',
      'No account; or sync with the Mac and iPhone through iCloud',
      'Emacs keys if you want them; .org files in and out',
    ],
  },
}

/** Poster palettes in scripts/poster.html: the app's Catppuccin Mocha, or Paper (the house theme, light). */
export type PosterTheme = 'mocha' | 'paper'

/**
 * Static pages outside the app shell that carry their own link card (issue #81). Their tags are
 * written into the page's HTML by hand; og.test.ts checks they match pageOgTags.
 */
export type PageShare = Share & { path: string; theme: PosterTheme }

export type Page = 'apps'

export const PAGES: Record<Page, PageShare> = {
  apps: {
    name: 'Organon',
    origin: 'https://organon.puddingtime.net',
    path: '/apps/',
    theme: 'paper',
    tagline: 'The org-mode outliner, native on the iPhone, iPad and Mac.',
    description:
      'Organon for Mac is ready to download, and Organon for iPhone and iPad is in public beta on TestFlight. The same outline, keys and look as the browser, synced through your own iCloud.',
    points: [
      'Mac: ready to download, and it updates itself',
      'iPhone and iPad: public beta on TestFlight',
      'Synced through your own iCloud, with no account of ours',
    ],
  },
}

export const POSTER = { width: 1200, height: 630 }

export function posterPath(variant: Variant | Page): string {
  return `/og/${variant}.png`
}

/** Every poster make-poster renders: the build variants (Mocha) and the static pages. */
export function posters(): { file: string; share: Share; host: string; theme: PosterTheme }[] {
  return [
    ...(Object.keys(SHARES) as Variant[]).map((v) => ({
      file: posterPath(v),
      share: SHARES[v],
      host: new URL(SHARES[v].origin).host,
      theme: 'mocha' as const,
    })),
    ...(Object.keys(PAGES) as Page[]).map((p) => ({
      file: posterPath(p),
      share: PAGES[p],
      host: new URL(PAGES[p].origin).host + PAGES[p].path.replace(/\/$/, ''),
      theme: PAGES[p].theme,
    })),
  ]
}

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The <head> tags for a variant, one per line. */
export function ogTags(variant: Variant): string {
  return tagsFor(SHARES[variant], '/', posterPath(variant), true)
}

/** The og:/twitter: tags for a static page (its own <meta name="description"> stays as written). */
export function pageOgTags(page: Page): string {
  return tagsFor(PAGES[page], PAGES[page].path, posterPath(page), false)
}

function tagsFor(s: Share, path: string, poster: string, withDescription: boolean): string {
  const title = `${s.name}: ${s.tagline.replace(/\.$/, '')}`
  const image = s.origin + poster
  const tags: [string, string, string][] = [
    ...(withDescription ? [['name', 'description', s.description] as [string, string, string]] : []),
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', s.name],
    ['property', 'og:title', title],
    ['property', 'og:description', s.description],
    ['property', 'og:url', s.origin + path],
    ['property', 'og:image', image],
    ['property', 'og:image:width', String(POSTER.width)],
    ['property', 'og:image:height', String(POSTER.height)],
    ['property', 'og:image:alt', `${s.name}: ${s.tagline}`],
    ['name', 'twitter:card', 'summary_large_image'],
    ['name', 'twitter:title', title],
    ['name', 'twitter:description', s.description],
    ['name', 'twitter:image', image],
    ...(s.meta ?? []).map(([n, v]): [string, string, string] => ['name', n, v]),
  ]
  return tags.map(([k, n, v]) => `<meta ${k}="${n}" content="${escape(v)}" />`).join('\n    ')
}

/** index.html with the variant's tags in place of `<!-- og-tags -->`, and its name as the title. */
export function withShareTags(html: string, variant: Variant): string {
  const { name, scripts = [] } = SHARES[variant]
  const tail = scripts.map((src) => `    <script src="${escape(src)}"></script>\n`).join('')
  return html
    .replace('</body>', `${tail}</body>`)
    .replace('<!-- og-tags -->', ogTags(variant))
    .replace(/<title>[^<]*<\/title>/, `<title>${name}</title>`)
    .replace(/(name="apple-mobile-web-app-title" content=")[^"]*"/, `$1${name}"`)
}
