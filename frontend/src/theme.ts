import { createContext, useCallback, useContext, useEffect, useState } from 'react'

/**
 * The colour theme. Paper is the paper-and-ink look and follows the system's light/dark;
 * the others are fixed. A theme is only the eight colour tokens and a colour scheme, set in
 * index.css under :root[data-theme="…"]. Persisted per device.
 */
export type Theme =
  | 'paper'
  | 'monokai-ristretto'
  | 'things-light'
  | 'things-dark'
  | 'things-black'
  | 'catppuccin-mocha'
  | 'catppuccin-latte'

/** In display and Opt+Shift+H order (the Mac's). `background` feeds <meta name="theme-color">; Paper's is its light one. */
export const THEMES: Array<{ id: Theme; name: string; background: string; mode: 'system' | 'light' | 'dark' }> = [
  { id: 'paper', name: 'Paper', background: '#faf6ef', mode: 'system' },
  { id: 'monokai-ristretto', name: 'Monokai Ristretto', background: '#2c2525', mode: 'dark' },
  { id: 'things-light', name: 'Things Light', background: '#ffffff', mode: 'light' },
  { id: 'things-dark', name: 'Things Dark', background: '#1c1c1e', mode: 'dark' },
  { id: 'things-black', name: 'Things Black', background: '#000000', mode: 'dark' },
  { id: 'catppuccin-mocha', name: 'Catppuccin Mocha', background: '#1e1e2e', mode: 'dark' },
  { id: 'catppuccin-latte', name: 'Catppuccin Latte', background: '#eff1f5', mode: 'light' },
]

/** Paper's dark background, for the dark theme-color meta. */
const PAPER_DARK_BACKGROUND = '#202122'

const KEY = 'organon:theme'
export const DEFAULT_THEME: Theme = 'paper'

const isTheme = (v: unknown): v is Theme => THEMES.some((t) => t.id === v)

export function readTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY)
    return isTheme(v) ? v : DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}

export function nextTheme(t: Theme): Theme {
  const i = THEMES.findIndex((x) => x.id === t)
  return THEMES[(i + 1) % THEMES.length].id
}

export const ThemeContext = createContext<{ theme: Theme; setTheme: (t: Theme) => void; cycle: () => void }>({
  theme: DEFAULT_THEME,
  setTheme: () => {},
  cycle: () => {},
})

export const useTheme = () => useContext(ThemeContext)

/**
 * Puts a theme on the page: <html data-theme> (none for Paper) and every theme-color meta at
 * the theme's background; Paper keeps the light/dark split by each meta's media. main.tsx calls
 * it before the first render so a dark theme doesn't flash paper while the store boots.
 */
export function applyTheme(theme: Theme) {
  const root = document.documentElement
  if (theme === 'paper') delete root.dataset.theme
  else root.dataset.theme = theme
  const t = THEMES.find((x) => x.id === theme)!
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content =
      theme === 'paper' && meta.media.includes('dark') ? PAPER_DARK_BACKGROUND : t.background
  }
}

/** The theme state for the app shell: reads it once, mirrors it to <html data-theme> and the theme-color metas, persists changes. */
export function useThemeState() {
  const [theme, setTheme] = useState<Theme>(readTheme)
  useEffect(() => {
    applyTheme(theme)
    try {
      localStorage.setItem(KEY, theme)
    } catch {
      // No storage: the setting lasts the session.
    }
  }, [theme])
  const cycle = useCallback(() => setTheme(nextTheme), [])
  return { theme, setTheme, cycle }
}
