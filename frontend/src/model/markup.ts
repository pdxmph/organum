/** Light org markup in a body: pure string code, shared by the app and the Worker. */

export type Segment =
  | { kind: 'text' | 'bold' | 'italic' | 'code'; start: number; end: number; text: string }
  /** An org checkbox opening a line, "- [ ] " or "- [x] "; the segment is that prefix. */
  | { kind: 'checkbox'; start: number; end: number; text: string; checked: boolean }
  /** href is null unless the target is http(s) or mailto, so a body can never carry a script link. */
  | { kind: 'link'; start: number; end: number; text: string; href: string | null }
  /**
   * org's link to a heading, [[id:<node id>][label]] or [[id:<node id>]]: drawn by the target's live
   * title (headingLinkTitle). text is the stored label, the fallback for a missing target. No href, ever.
   */
  | { kind: 'headingLink'; start: number; end: number; text: string; id: string }

const EMPHASIS = { '*': 'bold', '/': 'italic', '=': 'code', '~': 'code' } as const
/** What may sit just before an opening marker, and just after a closing one (org's defaults). */
const PRE = /[\s\-({'"]/
const POST = /[\s\-.,:!?;'")}[]/
const LINK = /\[\[([^[\]\n]+)\](?:\[([^[\]\n]+)\])?\]/y
const SAFE_HREF = /^(https?:|mailto:)/i

/** A checkbox item's prefix at the start of a line: an org list bullet, then "[ ]" or "[x]". */
const CHECKBOX = /[ \t]*[-+*] \[([ xX])\] /y

function checkboxAt(text: string, i: number): Segment | null {
  if (i > 0 && text[i - 1] !== '\n') return null
  CHECKBOX.lastIndex = i
  const m = CHECKBOX.exec(text)
  return m ? { kind: 'checkbox', start: i, end: i + m[0].length, text: m[0], checked: m[1] !== ' ' } : null
}

/** The checkbox item holding offset, if its line is one: where it starts and its prefix (as in the text). */
export function checkboxLineAt(text: string, offset: number): { start: number; prefix: string; empty: boolean } | null {
  const start = text.lastIndexOf('\n', offset - 1) + 1
  const seg = checkboxAt(text, start)
  if (!seg) return null
  const lineEnd = text.indexOf('\n', start)
  return { start, prefix: seg.text, empty: (lineEnd === -1 ? text.length : lineEnd) === seg.end }
}

/** The text with the checkbox of the item starting at start flipped. Unchanged when no item starts there. */
export function toggleCheckbox(text: string, start: number): string {
  const seg = checkboxAt(text, start)
  if (!seg || seg.kind !== 'checkbox') return text
  const box = text.indexOf('[', start) + 1
  return `${text.slice(0, box)}${seg.checked ? ' ' : 'x'}${text.slice(box + 1)}`
}

/** How many of a body's checkbox items are ticked, or null when it has none (the headline's [n/m] cookie). */
export function checkboxTally(text: string): { done: number; total: number } | null {
  let done = 0
  let total = 0
  for (const seg of parseMarkup(text)) {
    if (seg.kind !== 'checkbox') continue
    total++
    if (seg.checked) done++
  }
  return total === 0 ? null : { done, total }
}

/** The node id of an "id:" link target, null for any other target or an empty id. */
function headingLinkTarget(url: string): string | null {
  if (!url.startsWith('id:')) return null
  const id = url.slice(3).trim()
  return id === '' ? null : id
}

function matchAt(text: string, i: number): Segment | null {
  if (text.startsWith('[[', i)) {
    LINK.lastIndex = i
    const m = LINK.exec(text)
    if (m) {
      const [whole, url, label] = m
      const id = headingLinkTarget(url)
      if (id !== null) return { kind: 'headingLink', start: i, end: i + whole.length, text: label ?? url, id }
      return { kind: 'link', start: i, end: i + whole.length, text: label ?? url, href: SAFE_HREF.test(url) ? url : null }
    }
  }
  const marker = text[i] as keyof typeof EMPHASIS
  const kind = EMPHASIS[marker]
  if (!kind || (i > 0 && !PRE.test(text[i - 1]))) return null
  if (i + 1 >= text.length || /\s/.test(text[i + 1])) return null
  for (let j = i + 2; j < text.length && text[j] !== '\n'; j++) {
    if (text[j] === marker && !/\s/.test(text[j - 1]) && (j + 1 === text.length || POST.test(text[j + 1]))) {
      return { kind, start: i, end: j + 1, text: text.slice(i + 1, j) }
    }
  }
  return null
}

/**
 * Splits a body into plain text and inline org markup: *bold*, /italic/,
 * =code=, ~code~, [[url][label]] and [[url]] (a heading link when url is id:X), and a "- [ ] " checkbox opening
 * a line. Flat (no nesting) and one line at most; the segments cover the text end to end.
 */
export function parseMarkup(text: string): Segment[] {
  const out: Segment[] = []
  let plainFrom = 0
  for (let i = 0; i < text.length; ) {
    const seg = checkboxAt(text, i) ?? matchAt(text, i)
    if (!seg) {
      i++
      continue
    }
    if (plainFrom < i) out.push({ kind: 'text', start: plainFrom, end: i, text: text.slice(plainFrom, i) })
    out.push(seg)
    i = plainFrom = seg.end
  }
  if (plainFrom < text.length) out.push({ kind: 'text', start: plainFrom, end: text.length, text: text.slice(plainFrom) })
  return out
}

/**
 * The source offset for a caret offset into a segment's rendered text. Every
 * segment but a link or checkbox renders its source verbatim (markers
 * included); those show a label or a box, so anywhere in them maps to their end.
 */
export function sourceOffset(seg: Segment, offset: number): number {
  return seg.kind === 'link' || seg.kind === 'headingLink' || seg.kind === 'checkbox' ? seg.end : seg.start + offset
}

/** A live node's title by id, or null when it is missing or deleted. */
export type TitleOf = (id: string) => string | null

/** The node ids a text's heading links point at, first appearance first, each once. */
export function headingLinkIds(text: string): string[] {
  if (!text.includes('[[id:')) return []
  const seen = new Set<string>()
  for (const seg of parseMarkup(text)) if (seg.kind === 'headingLink') seen.add(seg.id)
  return [...seen]
}

/** What a heading link shows: the live target's title (its shown text), else the stored label. */
export function headingLinkTitle(seg: Segment, titleOf: TitleOf): string {
  if (seg.kind !== 'headingLink') return seg.text
  const title = titleOf(seg.id)
  const shown = title === null ? '' : plainMarkupText(title).trim()
  return shown === '' ? seg.text : shown
}

/** A text's markup by its shown text: emphasis without markers, links by their label. */
export function plainMarkupText(text: string): string {
  return parseMarkup(text)
    .map((s) => s.text)
    .join('')
}

/**
 * The source of a link to a heading, as the [[ picker writes it: [[id:X][Title]], the title's shown text as
 * the label (brackets made parentheses, so the link still parses; "untitled" when blank).
 */
export function headingLinkSource(id: string, title: string): string {
  const label = plainMarkupText(title).replace(/\[/g, '(').replace(/\]/g, ')').trim() || 'untitled'
  return `[[id:${id}][${label}]]`
}

/** Where a "[[" just typed before the caret starts, or null (no "[[" there, or a third "[" before it). */
export function linkTriggerAt(text: string, caret: number): number | null {
  const start = caret - 2
  if (start < 0 || text.slice(start, caret) !== '[[' || text[start - 1] === '[') return null
  return start
}

/** A title as the read-only spots show it: heading links by their live title, everything else as source. */
export function shownText(text: string, titleOf: TitleOf): string {
  if (!text.includes('[[id:')) return text
  return parseMarkup(text)
    .map((s) => (s.kind === 'headingLink' ? headingLinkTitle(s, titleOf) : text.slice(s.start, s.end)))
    .join('')
}
