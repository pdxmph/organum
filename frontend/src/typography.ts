import { createContext, useCallback, useContext, useEffect, useState } from 'react'

/**
 * Font settings, per device, as on the Mac (Settings > Text): three roles, each with a family and a
 * size. Headings are top-level row titles and the zoom heading; Lines every other row title and the
 * agenda's titles; Notes row bodies and log notes. A role left at its default keeps today's CSS
 * exactly: nothing is set for it, and index.css falls back to its own value.
 */
export type Role = 'headings' | 'lines' | 'notes'
export type Family = 'default' | 'system' | 'serif' | 'rounded' | 'mono' | 'quattro' | 'inter'
export type RoleType = { family: Family; size: number | null }
export type Typography = Record<Role, RoleType>

export const ROLES: Array<{ id: Role; name: string; hint: string }> = [
  { id: 'headings', name: 'Headings', hint: 'top-level rows and the zoomed heading' },
  { id: 'lines', name: 'Lines', hint: 'every other row, and the agenda' },
  { id: 'notes', name: 'Notes', hint: 'row notes and log notes' },
]

/** In menu order. `stack` is null for Default: the role's own CSS. */
export const FAMILIES: Array<{ id: Family; name: string; stack: string | null }> = [
  { id: 'default', name: 'Default', stack: null },
  { id: 'system', name: 'System', stack: 'system-ui, -apple-system, sans-serif' },
  { id: 'serif', name: 'Serif', stack: 'ui-serif, "New York", "Source Serif 4", Georgia, serif' },
  { id: 'rounded', name: 'Rounded', stack: 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif' },
  { id: 'mono', name: 'Monospaced', stack: 'ui-monospace, "SF Mono", Menlo, monospace' },
  { id: 'quattro', name: 'iA Writer Quattro', stack: '"iA Writer Quattro", ui-sans-serif, system-ui, sans-serif' },
  { id: 'inter', name: 'Inter', stack: 'Inter, ui-sans-serif, system-ui, sans-serif' },
]

export const MIN_SIZE = 12
export const MAX_SIZE = 32
export const SIZES: number[] = Array.from({ length: MAX_SIZE - MIN_SIZE + 1 }, (_, i) => MIN_SIZE + i)

/** The zoom heading is this much larger than a top-level row's title (today's 1.3rem over 1.12em). */
export const ZOOM_SCALE = 1.16

const KEY = 'organon:typography'

const role = (): RoleType => ({ family: 'default', size: null })
export const defaultTypography = (): Typography => ({ headings: role(), lines: role(), notes: role() })

const isFamily = (v: unknown): v is Family => FAMILIES.some((f) => f.id === v)
const isSize = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= MIN_SIZE && v <= MAX_SIZE

/** Reads one role from stored JSON; anything it doesn't recognise is that part's default. */
function readRole(v: unknown): RoleType {
  if (typeof v !== 'object' || v === null) return role()
  const r = v as Record<string, unknown>
  return { family: isFamily(r.family) ? r.family : 'default', size: isSize(r.size) ? r.size : null }
}

export function parseTypography(json: string | null): Typography {
  if (!json) return defaultTypography()
  try {
    const v = JSON.parse(json) as Record<string, unknown>
    if (typeof v !== 'object' || v === null) return defaultTypography()
    return { headings: readRole(v.headings), lines: readRole(v.lines), notes: readRole(v.notes) }
  } catch {
    return defaultTypography()
  }
}

export function readTypography(): Typography {
  try {
    return parseTypography(localStorage.getItem(KEY))
  } catch {
    return defaultTypography()
  }
}

export const isDefault = (t: Typography) =>
  (Object.keys(t) as Role[]).every((r) => t[r].family === 'default' && t[r].size === null)

/** The CSS custom properties a typography sets; a role at its default sets none. */
export function typographyVars(t: Typography): Record<string, string> {
  const vars: Record<string, string> = {}
  for (const r of ['headings', 'lines', 'notes'] as Role[]) {
    const stack = FAMILIES.find((f) => f.id === t[r].family)?.stack
    if (stack) vars[`--type-${r}-family`] = stack
    const size = t[r].size
    if (size !== null) vars[`--type-${r}-size`] = `${size}px`
  }
  const h = t.headings.size
  if (h !== null) vars['--type-zoom-size'] = `${Math.round(h * ZOOM_SCALE * 10) / 10}px`
  return vars
}

const ALL_VARS = [
  ...(['headings', 'lines', 'notes'] as Role[]).flatMap((r) => [`--type-${r}-family`, `--type-${r}-size`]),
  '--type-zoom-size',
]

/** Puts a typography on <html>; main.tsx calls it before the first render, as it does the theme. */
export function applyTypography(t: Typography) {
  const style = document.documentElement.style
  const vars = typographyVars(t)
  for (const name of ALL_VARS) {
    if (vars[name]) style.setProperty(name, vars[name])
    else style.removeProperty(name)
  }
}

export const TypographyContext = createContext<{
  typography: Typography
  setRole: (r: Role, v: Partial<RoleType>) => void
  reset: () => void
}>({ typography: defaultTypography(), setRole: () => {}, reset: () => {} })

export const useTypography = () => useContext(TypographyContext)

/** The typography state for the app shell: reads it once, mirrors it to <html>, persists changes. */
export function useTypographyState() {
  const [typography, setTypography] = useState<Typography>(readTypography)
  useEffect(() => {
    applyTypography(typography)
    try {
      if (isDefault(typography)) localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, JSON.stringify(typography))
    } catch {
      // No storage: the setting lasts the session.
    }
  }, [typography])
  const setRole = useCallback(
    (r: Role, v: Partial<RoleType>) => setTypography((t) => ({ ...t, [r]: { ...t[r], ...v } })),
    [],
  )
  const reset = useCallback(() => setTypography(defaultTypography()), [])
  return { typography, setRole, reset }
}
