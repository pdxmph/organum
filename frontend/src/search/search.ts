import type { Tree } from '../model/tree'
import type { Node } from '../model/types'
import { shownText } from '../model/markup'
import { fuzzyMatch, type Match } from './fuzzy'

/** A title (or body line) as the palettes match and show it: heading links by their live title. */
export const shownTitle = (tree: Tree, text: string) => shownText(text, tree.liveTitle)

/** A node's ancestors by their live titles, root first, joined as the palettes' crumbs. */
export function shownCrumb(tree: Tree, id: string): string {
  return tree
    .ancestors(id)
    .map((n) => shownTitle(tree, n.title) || 'untitled')
    .join(' › ')
}

export type SearchMode = 'headings' | 'everything'

/** A matched body line, with where the query's characters fell. */
export type LineHit = { text: string; positions: number[] }

export type SearchHit = {
  node: Node
  /** The title as shown (heading links by live title); title's positions index it. */
  shown: string
  score: number
  /** Where the query matched in the title; null when only body lines matched. */
  title: Match | null
  /** Matched body lines (Everything mode), at most LINES_PER_HIT, best first. */
  lines: LineHit[]
}

export const LINES_PER_HIT = 3
export const MAX_HITS = 50

/**
 * Live nodes matching the query. Headings: titles only. Everything: titles and
 * body lines; a node whose body matches shows under its heading with the lines.
 */
export function searchNodes(tree: Tree, query: string, mode: SearchMode, limit = MAX_HITS): SearchHit[] {
  const q = query.trim()
  if (!q) return []
  const hits: SearchHit[] = []
  for (const node of tree.nodes.values()) {
    if (node.deleted_at !== null) continue
    const shown = shownTitle(tree, node.title)
    const title = fuzzyMatch(q, shown)
    let score = title ? title.score + 1 : -Infinity
    const lines: Array<LineHit & { score: number }> = []
    if (mode === 'everything' && node.body) {
      for (const source of node.body.split('\n')) {
        const text = shownTitle(tree, source)
        const m = fuzzyMatch(q, text)
        if (m) lines.push({ text, positions: m.positions, score: m.score })
      }
      lines.sort((a, b) => b.score - a.score)
      if (lines.length) score = Math.max(score, lines[0].score)
    }
    if (!title && lines.length === 0) continue
    hits.push({ node, shown, score, title, lines: lines.slice(0, LINES_PER_HIT).map(({ text, positions }) => ({ text, positions })) })
  }
  hits.sort((a, b) => b.score - a.score || a.shown.localeCompare(b.shown) || a.node.id.localeCompare(b.node.id))
  return hits.slice(0, limit)
}

/** A place to teleport a row to; node null is the top level. */
/** A heading the [[ picker can link to, with its level (1 = top) and the query's matched positions. */
export type LinkTarget = { node: Node; shown: string; level: number; positions: number[] }

/** Live headings matching query for the [[ picker, best first; every heading but fromId's own. None for a blank query. */
export function linkTargets(tree: Tree, query: string, fromId: string, limit = MAX_HITS): LinkTarget[] {
  const q = query.trim()
  if (!q) return []
  const hits: Array<{ node: Node; shown: string; score: number; positions: number[] }> = []
  for (const node of tree.nodes.values()) {
    if (node.id === fromId || !tree.isLive(node.id)) continue
    const shown = shownTitle(tree, node.title)
    const m = fuzzyMatch(q, shown)
    if (m) hits.push({ node, shown, score: m.score, positions: m.positions })
  }
  hits.sort((a, b) => b.score - a.score || a.shown.localeCompare(b.shown) || a.node.id.localeCompare(b.node.id))
  return hits.slice(0, limit).map((h) => ({ node: h.node, shown: h.shown, level: tree.ancestors(h.node.id).length + 1, positions: h.positions }))
}

/** shown is the title as shown (heading links by live title), "Top level" for the top level; positions index it. */
export type TeleportTarget = { node: Node | null; shown: string; level: number; positions: number[] }

const TOP_LEVEL = 'Top level'

/**
 * Headings the row can move under, fuzzy-matched on title, best first. "Top
 * level" leads when listed (never for a top-level row, which is already there).
 * An empty query lists only "Top level". The limit counts real headings.
 */
export function teleportTargets(tree: Tree, query: string, excludeId: string, limit = MAX_HITS): TeleportTarget[] {
  const q = query.trim()
  const out: TeleportTarget[] = []
  const row = tree.nodes.get(excludeId)
  const rowIsTop = !row || tree.effectiveParent(excludeId) === null
  if (!rowIsTop) {
    if (!q) out.push({ node: null, shown: TOP_LEVEL, level: 0, positions: [] })
    else {
      const m = fuzzyMatch(q, TOP_LEVEL)
      if (m) out.push({ node: null, shown: TOP_LEVEL, level: 0, positions: m.positions })
    }
  }
  if (!q) return out
  const excluded = new Set(tree.subtreeIds(excludeId))
  const hits: Array<{ node: Node; shown: string; score: number; positions: number[] }> = []
  for (const node of tree.nodes.values()) {
    if (node.deleted_at !== null || excluded.has(node.id)) continue
    const shown = shownTitle(tree, node.title)
    const m = fuzzyMatch(q, shown)
    if (m) hits.push({ node, shown, score: m.score, positions: m.positions })
  }
  hits.sort((a, b) => b.score - a.score || a.shown.localeCompare(b.shown) || a.node.id.localeCompare(b.node.id))
  for (const h of hits.slice(0, limit)) {
    out.push({ node: h.node, shown: h.shown, level: tree.ancestors(h.node.id).length + 1, positions: h.positions })
  }
  return out
}
