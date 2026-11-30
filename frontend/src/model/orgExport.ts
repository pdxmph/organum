import { orgLogbook } from './orgLog'
import type { Tree } from './tree'
import type { Node } from './types'

/** A body line org would read as a headline, already escaped or not: optional commas, stars, then a blank or the end. */
const HEADLINE_LIKE = /^,*\*+(?:[ \t]|$)/
const ESCAPED = /^,+\*+(?:[ \t]|$)/

/** One body line as exported: a line org would read as a headline gets a leading comma (org's own escape). */
export function escapeBodyLine(line: string): string {
  return HEADLINE_LIKE.test(line) ? ',' + line : line
}

/** The inverse of escapeBodyLine: one leading comma comes off an escaped headline-like line. */
export function unescapeBodyLine(line: string): string {
  return ESCAPED.test(line) ? line.slice(1) : line
}

/**
 * Every live node of the tree as org headlines, depth-first in rank order by
 * effective parent, matching tui/internal/orgfmt/export.go byte for byte (the
 * fixtures in fixtures/org hold both to it). Deleted nodes are skipped;
 * collapsed state is not exported; dates are written as stored. Sections are
 * separated by a blank line; the file ends in one newline, or is empty.
 */
export function orgExport(tree: Tree): string {
  const sections: string[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const n of tree.children(parent)) {
      sections.push(exportSection(n, depth))
      walk(n.id, depth + 1)
    }
  }
  walk(null, 0)
  return sections.length === 0 ? '' : sections.join('\n').replace(/\n+$/, '') + '\n'
}

/** One node's headline, planning line, drawers and body, ending in a newline. */
export function exportSection(n: Node, depth: number): string {
  let head = '*'.repeat(depth + 1) + ' '
  if (n.todo) head += n.todo + ' '
  if (n.priority) head += `[#${n.priority}] `
  head += n.title
  if (n.tags.length > 0) head += ` :${n.tags.join(':')}:`
  const lines = [head]

  const plan: string[] = []
  if (n.deadline !== null) plan.push(`DEADLINE: <${n.deadline}>`)
  if (n.scheduled !== null) plan.push(`SCHEDULED: <${n.scheduled}>`)
  if (n.closed !== null) plan.push(`CLOSED: [${n.closed}]`)
  if (plan.length > 0) lines.push(plan.join(' '))

  lines.push(':PROPERTIES:', `:ID: ${n.id}`)
  for (const k of Object.keys(n.properties).sort()) lines.push(`:${k}: ${n.properties[k]}`)
  lines.push(':END:')

  const log = orgLogbook(n, '')
  if (log) lines.push(log)

  // Trailing newlines carry nothing in org; sections are always one blank line apart.
  const body = n.body.replace(/\n+$/, '')
  if (body !== '') lines.push(body.split('\n').map(escapeBodyLine).join('\n'))
  return lines.join('\n') + '\n'
}
