import { useSyncExternalStore } from 'react'
import type { Tree } from '@/model/tree'

/**
 * Writing mode, remembered per heading on this device (the Mac's design): `{ [headingId]: true | false }`.
 * The nearest ancestor-or-self entry decides, so zooming into a subsection of an essay keeps the mode,
 * and turning it off there is an explicit `false` for that heading alone. Never at the root.
 */
const KEY = 'organon:writing'

type Entries = Record<string, boolean>

function load(): Entries {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return {}
    return Object.fromEntries(Object.entries(v).filter(([, on]) => typeof on === 'boolean')) as Entries
  } catch {
    return {}
  }
}

let entries: Entries = load()
const listeners = new Set<() => void>()

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries))
  } catch {
    // No storage: the mode lasts the session.
  }
  for (const l of listeners) l()
}

/** Re-reads storage (tests, and another tab's change). */
export function reloadWriting() {
  entries = load()
  for (const l of listeners) l()
}

/** Whether the view zoomed into `zoomId` is in Writing mode. */
export function writingAt(tree: Tree, zoomId: string | null, from: Entries = entries): boolean {
  if (zoomId === null || !tree.isLive(zoomId)) return false
  if (zoomId in from) return from[zoomId]
  for (const a of [...tree.ancestors(zoomId)].reverse()) if (a.id in from) return from[a.id]
  return false
}

/** Turns the mode on or off for this heading (an explicit entry, so it overrides an ancestor's). */
export function toggleWriting(tree: Tree, zoomId: string | null): boolean {
  if (zoomId === null || !tree.isLive(zoomId)) return false
  const on = !writingAt(tree, zoomId)
  // The same as what the ancestors say: drop this heading's entry rather than store a redundant one.
  const inherited = writingAt(tree, zoomId, Object.fromEntries(Object.entries(entries).filter(([id]) => id !== zoomId)))
  const next = { ...entries }
  if (on === inherited) delete next[zoomId]
  else next[zoomId] = on
  entries = next
  save()
  return true
}

function subscribe(l: () => void) {
  listeners.add(l)
  const onStorage = (e: StorageEvent) => e.key === KEY && reloadWriting()
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(l)
    window.removeEventListener('storage', onStorage)
  }
}

/** The mode for a view, re-rendering when any heading's entry changes. */
export function useWriting(tree: Tree, zoomId: string | null): boolean {
  const snapshot = useSyncExternalStore(subscribe, () => entries)
  return writingAt(tree, zoomId, snapshot)
}
