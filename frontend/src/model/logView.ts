import { isLive } from './agenda'
import { liveLog, type StoredLogEntry } from './log'
import { parseOrgTimestamp } from './orgDate'
import type { Tree } from './tree'
import type { Node } from './types'

export type LogItem = {
  node: Node
  entry: StoredLogEntry
  /** "HH:MM" from the entry's stamp; null when the stamp has no time. */
  time: string | null
  /** The node's top-level ancestor, as the Open view groups by; null when the node is top-level. */
  head: Node | null
}

export type LogDay = { date: string; items: LogItem[] }

/**
 * Every live note in the tree, grouped by the day of its stamp: newest day
 * first, and within a day newest first (by time, a stamp without one last,
 * then entry id descending). Tombstones are left out, and so is every note
 * on a deleted node: liveness as the Open view has it (`isLive`), so a node
 * under a deleted ancestor, which a subtree delete deletes too, drops out
 * with it. A stamp that does not parse has no day and is left out.
 */
export function logDays(tree: Tree): LogDay[] {
  const keyed: Array<{ date: string; sortTime: string; item: LogItem }> = []
  for (const node of tree.nodes.values()) {
    if (node.log.length === 0 || !isLive(tree, node.id)) continue
    const entries = liveLog(node)
    if (entries.length === 0) continue
    const head = tree.ancestors(node.id)[0] ?? null
    for (const entry of entries) {
      const ts = parseOrgTimestamp(entry.at)
      if (!ts) continue
      keyed.push({ date: ts.date, sortTime: ts.time ?? '', item: { node, entry, time: ts.time, head } })
    }
  }
  keyed.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1
    if (a.sortTime !== b.sortTime) return a.sortTime < b.sortTime ? 1 : -1
    const x = a.item.entry.id
    const y = b.item.entry.id
    return x < y ? 1 : x > y ? -1 : 0
  })
  const days: LogDay[] = []
  for (const { date, item } of keyed) {
    const last = days[days.length - 1]
    if (last && last.date === date) last.items.push(item)
    else days.push({ date, items: [item] })
  }
  return days
}
