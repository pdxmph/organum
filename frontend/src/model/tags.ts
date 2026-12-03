/**
 * Tags as typed into the picker: split on whitespace, commas and colons (so
 * org's `:a:b:` reads as a and b), empties dropped, duplicates dropped
 * keeping the first.
 */
export function parseTags(text: string): string[] {
  const out: string[] = []
  for (const raw of text.split(/[\s,:]+/)) {
    const tag = raw.trim()
    if (tag && !out.includes(tag)) out.push(tag)
  }
  return out
}

/**
 * Every tag the live nodes carry, the most used first (then by name): what
 * the tag picker completes from (issue #72).
 */
export function outlineTags(nodes: Iterable<{ tags: readonly string[]; deleted_at: number | null }>): string[] {
  const counts = new Map<string, number>()
  for (const n of nodes) {
    if (n.deleted_at !== null) continue
    for (const t of n.tags) counts.set(t, (counts.get(t) ?? 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([t]) => t)
}

/**
 * The tag picker's completions for what is typed: tags containing it (case
 * folded), those starting with it first, leaving out the ones already chosen.
 */
export function completeTags(all: readonly string[], typed: string, chosen: readonly string[], limit = 8): string[] {
  const q = typed.trim().toLowerCase()
  const open = all.filter((t) => !chosen.includes(t) && t.toLowerCase().includes(q))
  const starts = open.filter((t) => t.toLowerCase().startsWith(q))
  return [...starts, ...open.filter((t) => !starts.includes(t))].slice(0, limit)
}
