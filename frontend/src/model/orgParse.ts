import { unescapeBodyLine } from './orgExport'
import { allStates, mergeStates, todoStates, todoStatesFromLines, type TodoStates } from './todoStates'
import { PRIORITIES, type Priority, type Todo } from './types'

/** One headline's section, as import reads it. */
export type OrgHeadline = {
  /** Stars minus one. */
  depth: number
  todo: Todo | null
  priority: Priority | null
  title: string
  tags: string[]
  /** Inside the brackets, as stored (repeaters kept). */
  scheduled: string | null
  deadline: string | null
  closed: string | null
  /** `:ID:`, trimmed; the key matches in any case. */
  id: string | null
  /** Every other property, key as written. */
  properties: Record<string, string>
  /** `- Note taken on [stamp]` items, `at` with its brackets, in file order. */
  notes: { at: string; text: string }[]
  /** The rest of the section verbatim (unescaped), trailing blank lines trimmed, no trailing newline. */
  body: string
}

/**
 * `todoStates`: what the file's `#+TODO:` lines declare, or null when it has none. Headlines are read with the
 * app's states plus those.
 */
export type OrgDoc = { preamble: string; headlines: OrgHeadline[]; todoStates: TodoStates | null }

const HEADLINE = /^(\*+)(?:[ \t]+(.*))?$/
const PRIORITY = new RegExp(`^\\[#(${PRIORITIES.join('|')})\\](?:[ \\t]+|$)`)
const TAGS = /(?:^|[ \t]+)(:(?:[^\s:]+:)+)[ \t]*$/
const PLANNING_TOKEN = /(DEADLINE|SCHEDULED):[ \t]*<([^>]*)>|CLOSED:[ \t]*\[([^\]]*)\]/g
const PLANNING_LINE = /^[ \t]*(?:(?:DEADLINE|SCHEDULED):[ \t]*<[^>]*>|CLOSED:[ \t]*\[[^\]]*\])(?:[ \t]+(?:(?:DEADLINE|SCHEDULED):[ \t]*<[^>]*>|CLOSED:[ \t]*\[[^\]]*\]))*[ \t]*$/
const DRAWER_END = /^[ \t]*:END:[ \t]*$/i
const PROPERTY = /^[ \t]*:([^\s:]+):(?:[ \t]+(.*?))?[ \t]*$/
const NOTE = /^([ \t]*)- Note taken on (\[[^\]]+\])(?:[ \t]*\\\\)?[ \t]*$/

const isBlank = (l: string) => l.trim() === ''

function trimTrailingBlank(lines: string[]): string[] {
  let end = lines.length
  while (end > 0 && isBlank(lines[end - 1])) end--
  return lines.slice(0, end)
}

const indentOf = (l: string) => l.length - l.trimStart().length

/**
 * The index of the `:END:` closing a drawer opened at `start`, or -1 if it is
 * never closed (then it is not a drawer). An `:END:` indented past the opener
 * is drawer text (a note's own line), not the close.
 */
function drawerEnd(lines: string[], start: number): number {
  const indent = indentOf(lines[start])
  for (let i = start + 1; i < lines.length; i++) if (DRAWER_END.test(lines[i]) && indentOf(lines[i]) <= indent) return i
  return -1
}

const escapeRe = (w: string) => w.replace(/[-\\^$*+?.()|[\]{}]/g, '\\$&')

/** The headline keyword pattern for a set of states, longest first so a prefix never wins. */
function keywordRe(states: TodoStates): RegExp {
  const words = allStates(states).sort((a, b) => b.length - a.length).map(escapeRe)
  return new RegExp(`^(${words.join('|')})(?:[ \\t]+|$)`)
}

/**
 * Reads an org file: the text before the first headline, then each headline's section. Keywords are `states` (the
 * app's, by default) plus any the file's own `#+TODO:` lines name.
 */
export function parseOrg(text: string, states: TodoStates = todoStates()): OrgDoc {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const starts: number[] = []
  lines.forEach((l, i) => {
    if (HEADLINE.test(l)) starts.push(i)
  })
  const pre = trimTrailingBlank(lines.slice(0, starts[0] ?? lines.length))
  while (pre.length > 0 && isBlank(pre[0])) pre.shift()
  const declared = todoStatesFromLines(pre)
  const keyword = keywordRe(declared ? mergeStates(states, declared).states : states)
  const headlines = starts.map((s, k) => section(lines[s], lines.slice(s + 1, starts[k + 1] ?? lines.length), keyword))
  return { preamble: pre.join('\n'), headlines, todoStates: declared }
}

function section(headline: string, rest: string[], keyword: RegExp): OrgHeadline {
  const m = HEADLINE.exec(headline)!
  const h: OrgHeadline = {
    depth: m[1].length - 1, todo: null, priority: null, title: '', tags: [],
    scheduled: null, deadline: null, closed: null, id: null, properties: {}, notes: [], body: '',
  }
  let title = (m[2] ?? '').trim()
  const kw = keyword.exec(title)
  if (kw) {
    h.todo = kw[1] as Todo
    title = title.slice(kw[0].length)
  }
  const pr = PRIORITY.exec(title)
  if (pr) {
    h.priority = pr[1] as Priority
    title = title.slice(pr[0].length)
  }
  const tg = TAGS.exec(title)
  if (tg) {
    h.tags = tg[1].split(':').filter(Boolean)
    title = title.slice(0, tg.index)
  }
  h.title = title.trim()

  let i = 0
  if (i < rest.length && PLANNING_LINE.test(rest[i])) {
    for (const t of rest[i].matchAll(PLANNING_TOKEN)) {
      if (t[1] === 'DEADLINE') h.deadline = t[2]
      else if (t[1] === 'SCHEDULED') h.scheduled = t[2]
      else h.closed = t[3]
    }
    i++
  }

  // A :PROPERTIES: and a first :LOGBOOK: drawer, in either order, lifted out of the body.
  let leftover: string[] = []
  let kept: string[] = []
  let sawProps = false
  let sawLog = false
  for (;;) {
    const opener = rest[i]?.trim().toUpperCase()
    const isProps = opener === ':PROPERTIES:' && !sawProps
    const isLog = opener === ':LOGBOOK:' && !sawLog
    if (!isProps && !isLog) break
    const end = drawerEnd(rest, i)
    if (end < 0) break
    const inner = rest.slice(i + 1, end)
    if (isProps) {
      sawProps = true
      if (!readProperties(inner, h)) {
        // A drawer Organon can't hold exactly (a stray line, a repeated key) stays in the body as written.
        kept = rest.slice(i, end + 1)
        h.properties = {}
      }
    } else {
      sawLog = true
      leftover = readLogbook(inner, h.notes)
    }
    i = end + 1
  }

  const body = [...kept, ...trimTrailingBlank(rest.slice(i)).map(unescapeBodyLine)]
  if (leftover.length > 0) {
    // Into the body's own leftover drawer when it starts with one (Emacs logs state changes
    // into the first drawer, ours), so repeated round trips don't stack drawers.
    if (body[0]?.trim().toUpperCase() === ':LOGBOOK:' && drawerEnd(body, 0) > 0) body.splice(1, 0, ...leftover)
    else body.unshift(':LOGBOOK:', ...leftover, ':END:')
  }
  h.body = body.join('\n')
  return h
}

/**
 * Reads a properties drawer's lines into h: the first `:ID:` (any case) is the
 * id, every other key a property. False, with h.properties partly filled,
 * when a line doesn't parse or a key repeats; h.id is still read.
 */
function readProperties(inner: string[], h: OrgHeadline): boolean {
  let exact = true
  for (const line of inner) {
    const p = PROPERTY.exec(line)
    if (!p) {
      exact = false
      continue
    }
    if (p[1].toUpperCase() === 'ID' && h.id === null) h.id = (p[2] ?? '').trim() || null
    else if (p[1] in h.properties) exact = false
    else h.properties[p[1]] = p[2] ?? ''
  }
  return exact
}

/** Lifts note items out of a logbook's lines into `notes`; returns every other line (state changes, clocks) verbatim. */
function readLogbook(inner: string[], notes: OrgHeadline['notes']): string[] {
  const leftover: string[] = []
  let i = 0
  while (i < inner.length) {
    const n = NOTE.exec(inner[i])
    if (!n) {
      leftover.push(inner[i++])
      continue
    }
    const indent = n[1].length
    const text: string[] = []
    i++
    // A note's text is the lines indented past its dash, read back exactly as export writes
    // them (two in from the dash). A line at the dash's indent or less ends it, except a
    // blank one with more of the note after it (Emacs leaves those unindented).
    while (i < inner.length) {
      const line = inner[i]
      const lead = indentOf(line)
      if (lead > indent) text.push(line.slice(Math.min(lead, indent + 2)))
      else if (isBlank(line) && indentOf(inner.slice(i + 1).find((l) => !isBlank(l)) ?? '') > indent) text.push('')
      else break
      i++
    }
    notes.push({ at: n[2], text: text.join('\n') })
  }
  return trimTrailingBlank(leftover)
}
