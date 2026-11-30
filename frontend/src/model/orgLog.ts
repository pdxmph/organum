import { liveLog } from './log'
import type { Node } from './types'

/**
 * A node's live notes as org's `:LOGBOOK:` drawer, newest first as org
 * inserts them, every line prefixed with `indent` (the headline's body
 * indent); each note's text sits two spaces further in, multi-line text
 * continuing there. Empty when the node has no live notes. No trailing newline.
 */
export function orgLogbook(node: Node, indent = ''): string {
  const entries = liveLog(node).slice().reverse()
  if (entries.length === 0) return ''
  const lines = [`${indent}:LOGBOOK:`]
  for (const e of entries) {
    lines.push(`${indent}- Note taken on ${e.at} \\\\`)
    for (const line of e.text.split('\n')) lines.push(`${indent}  ${line}`)
  }
  lines.push(`${indent}:END:`)
  return lines.join('\n')
}
