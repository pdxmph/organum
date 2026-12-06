import { createContext, useCallback, useContext, useEffect, useState } from 'react'

/**
 * How the outline is drawn (issue #89). Clean: bullets, chips and words. Org: org-mode's own text, for people
 * used to it: stars for bullets, the bare keyword, `[#A]`, `[2/3]`, `:tags:`, a raw planning line and ` ...` on
 * a folded heading. Drawing only: the outline, the keys and editing are the same in both. Writing mode stays
 * Clean. Independent of Calm/Full and the theme. Persisted per device.
 */
export type Look = 'clean' | 'org'

const KEY = 'organon:look'
export const DEFAULT_LOOK: Look = 'clean'

export function readLook(): Look {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'org' || v === 'clean' ? v : DEFAULT_LOOK
  } catch {
    return DEFAULT_LOOK
  }
}

export const LookContext = createContext<{ look: Look; toggle: () => void; set: (l: Look) => void }>({
  look: DEFAULT_LOOK,
  toggle: () => {},
  set: () => {},
})

export const useLook = () => useContext(LookContext)

/** The look state for the app shell: reads it once, mirrors it to <html data-look>, persists changes. */
export function useLookState() {
  const [look, setLook] = useState<Look>(readLook)
  useEffect(() => {
    document.documentElement.dataset.look = look
    try {
      localStorage.setItem(KEY, look)
    } catch {
      // No storage: the setting lasts the session.
    }
  }, [look])
  const toggle = useCallback(() => setLook((l) => (l === 'clean' ? 'org' : 'clean')), [])
  return { look, toggle, set: setLook }
}

/** A heading's stars at an org level (1 for a top-level heading): the leading ones, drawn faint, and the last. */
export function orgStars(level: number): { lead: string; last: string } {
  return { lead: '*'.repeat(Math.max(0, level - 1)), last: '*' }
}

/** Org's planning line for a node's stored stamps, in the order the org export writes them. */
export function orgPlanning(n: { deadline: string | null; scheduled: string | null; closed: string | null }): string[] {
  const out: string[] = []
  if (n.deadline !== null) out.push(`DEADLINE: <${n.deadline}>`)
  if (n.scheduled !== null) out.push(`SCHEDULED: <${n.scheduled}>`)
  if (n.closed !== null) out.push(`CLOSED: [${n.closed}]`)
  return out
}
