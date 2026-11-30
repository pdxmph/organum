import { useMemo } from 'react'
import { useStore, useStoreContext } from '@/store/useStore'
import { headingLinkIds, shownText, type TitleOf } from './bodyText'

// Separators that cannot appear in a title (one line, no control characters typed).
const MISSING = '\u0000'
const SEP = '\u0001'

/**
 * The live titles of the headings a text links to, as a lookup. Subscribes to those titles only (a primitive
 * key), so a row re-renders when a linked heading is renamed or deleted, not on every change to the tree.
 */
export function useLinkTitles(text: string): TitleOf {
  const store = useStoreContext()
  const ids = useMemo(() => headingLinkIds(text), [text])
  const key = useStore(store, (s) =>
    ids.map((id) => (s.tree.isLive(id) ? (s.tree.nodes.get(id)?.title ?? MISSING) : MISSING)).join(SEP),
  )
  return useMemo(() => {
    const titles = new Map<string, string>()
    if (ids.length > 0) key.split(SEP).forEach((t, i) => t !== MISSING && titles.set(ids[i], t))
    return (id: string) => titles.get(id) ?? null
  }, [ids, key])
}

/** A title as read-only spots show it: heading links by their live title, everything else as source. */
export function useShownTitle(title: string): string {
  const titleOf = useLinkTitles(title)
  return shownText(title, titleOf)
}

/** A title's text for a read-only spot (breadcrumbs, headings, lists): heading links by live title, or "untitled". */
export function ShownTitle({ title }: { title: string }) {
  const shown = useShownTitle(title)
  return shown || 'untitled'
}
