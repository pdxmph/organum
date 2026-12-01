// What a shared link shows (issue #17): the og:/twitter: tags in index.html and the words on the
// poster (scripts/poster.html, rendered by scripts/make-poster.ts into public/og/). One variant per
// build: `organum` for the standalone build (organum.puddingtime.net), `organon` for the hosted one.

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
    tagline: 'An org-mode outliner that lives in your browser.',
    description:
      'Outline, agenda and TODOs with dates, tags, priorities and dated notes. Emacs keys if you want them, .org files in and out. No account: your outline stays on your device.',
    points: [
      'Outline, agenda and TODOs, with dates, tags and notes',
      'Emacs keys if you want them; .org files in and out',
      'No account: your outline stays on your device',
    ],
    meta: [['neatstats_verification', 'NeatStats:47a51076f8f2f7ce']],
    scripts: ['https://neatstats.net/view.js'],
  },
  organon: {
    name: 'Organon',
    origin: 'https://organon.puddingtime.net',
    tagline: 'An org-mode outliner, synced across your devices.',
    description:
      'Outline, agenda and TODOs with dates, tags, priorities and dated notes, the same on the web, the phone and the terminal. Works offline; .org files in and out.',
    points: [
      'Outline, agenda and TODOs, with dates, tags and notes',
      'Web, iPhone and terminal, synced; works offline',
      'Emacs keys if you want them; .org files in and out',
    ],
  },
}

export const POSTER = { width: 1200, height: 630 }

export function posterPath(variant: Variant): string {
  return `/og/${variant}.png`
}

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The <head> tags for a variant, one per line. */
export function ogTags(variant: Variant): string {
  const s = SHARES[variant]
  const title = `${s.name}: ${s.tagline.replace(/\.$/, '')}`
  const image = s.origin + posterPath(variant)
  const tags: [string, string, string][] = [
    ['name', 'description', s.description],
    ['property', 'og:type', 'website'],
    ['property', 'og:site_name', s.name],
    ['property', 'og:title', title],
    ['property', 'og:description', s.description],
    ['property', 'og:url', s.origin + '/'],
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
