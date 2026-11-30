import { createContext, useCallback, useContext, useEffect, useState } from 'react'

/**
 * Writing mode's text width and line spacing (the Mac's Settings > Writing), per device. Width is in
 * characters of the Notes font; Full is the outline's own width. Writing mode only.
 */
export type WritingWidth = 'full' | 'wide' | 'medium' | 'narrow'
export type WritingLayout = { width: WritingWidth; lineSpacing: number }

export const WIDTHS: Array<{ id: WritingWidth; name: string; ch: number | null }> = [
  { id: 'full', name: 'Full window', ch: null },
  { id: 'wide', name: 'Wide (90 characters)', ch: 90 },
  { id: 'medium', name: 'Medium (72 characters)', ch: 72 },
  { id: 'narrow', name: 'Narrow (60 characters)', ch: 60 },
]

export const LINE_SPACINGS: number[] = Array.from({ length: 11 }, (_, i) => Math.round((1 + i / 10) * 10) / 10)

const KEY = 'organon:writingLayout'
export const DEFAULT_LAYOUT: WritingLayout = { width: 'full', lineSpacing: 1 }

export function parseLayout(json: string | null): WritingLayout {
  try {
    const v = JSON.parse(json ?? 'null') as Partial<WritingLayout> | null
    const width = WIDTHS.some((w) => w.id === v?.width) ? (v!.width as WritingWidth) : DEFAULT_LAYOUT.width
    const raw = typeof v?.lineSpacing === 'number' ? v.lineSpacing : DEFAULT_LAYOUT.lineSpacing
    const lineSpacing = Math.round(Math.min(2, Math.max(1, raw)) * 10) / 10
    return { width, lineSpacing }
  } catch {
    return DEFAULT_LAYOUT
  }
}

export function readLayout(): WritingLayout {
  try {
    return parseLayout(localStorage.getItem(KEY))
  } catch {
    return DEFAULT_LAYOUT
  }
}

/**
 * The CSS for a layout, set on <html> and read by .outline--writing: the column's width in characters
 * (none for Full; index.css turns it into a width in the Notes font) and the prose's line height. Today's body line height is 1.5, so 1.0 spacing keeps it.
 */
export function layoutVars(l: WritingLayout): Record<string, string> {
  const ch = WIDTHS.find((w) => w.id === l.width)?.ch ?? null
  const vars: Record<string, string> = { '--writing-line-height': String(Math.round(1.5 * l.lineSpacing * 100) / 100) }
  // The Notes font's average lowercase advance is about 0.55em; the body's indent and the page gutters come on top.
  if (ch !== null) vars['--writing-width'] = `calc(${ch} * var(--type-notes-size, 0.8rem) * 0.55 + 1.5rem + 32px)`
  return vars
}

export function applyLayout(l: WritingLayout) {
  const style = document.documentElement.style
  const vars = layoutVars(l)
  for (const name of ['--writing-width', '--writing-line-height']) {
    if (vars[name]) style.setProperty(name, vars[name])
    else style.removeProperty(name)
  }
}

export const WritingLayoutContext = createContext<{ layout: WritingLayout; setLayout: (l: Partial<WritingLayout>) => void }>({
  layout: DEFAULT_LAYOUT,
  setLayout: () => {},
})

export const useWritingLayout = () => useContext(WritingLayoutContext)

export function useWritingLayoutState() {
  const [layout, set] = useState<WritingLayout>(readLayout)
  useEffect(() => {
    applyLayout(layout)
    try {
      localStorage.setItem(KEY, JSON.stringify(layout))
    } catch {
      // No storage: the setting lasts the session.
    }
  }, [layout])
  const setLayout = useCallback((l: Partial<WritingLayout>) => set((cur) => ({ ...cur, ...l })), [])
  return { layout, setLayout }
}
