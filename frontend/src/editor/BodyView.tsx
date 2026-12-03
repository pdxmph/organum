import { Fragment, useMemo, type MouseEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStoreContext } from '@/store/useStore'
import { blankLines, GAP_CLASS, RUN_CLASS, headingLinkTitle, parseMarkup, sourceOffset, toDomText, type Segment, type TitleOf } from './bodyText'
import { openHeading } from './editorActions'
import { tableBlocks, tableCells } from '@/model/orgTable'
import { useLinkTitles } from './useLinkTitles'

type Props = {
  text: string
  /** A press on the text (not on a link): the caret should go to this source offset. */
  onPlace: (offset: number) => void
  /** The checkbox item starting at this source offset was clicked. */
  onToggle: (start: number) => void
  /** Extra classes (a note in the log drawer adds its own). */
  className?: string
}

/** What a segment needs from around it to draw: the live titles of linked headings, and how to open one. */
export type SegmentContext = { titleOf: TitleOf; onOpen: (id: string) => void }

/**
 * A heading link: the target's live title, a button that opens it; the stored label, muted and inert, when the
 * target is missing or deleted. Never an href, so id: never reaches the browser as a URL.
 */
export function renderHeadingLink(seg: Segment & { kind: 'headingLink' }, i: number, ctx: SegmentContext): ReactNode {
  if (ctx.titleOf(seg.id) === null) {
    return (
      <span key={i} data-seg={i} className="md-link md-heading-link md-link--missing" title="Heading not found">
        {seg.text}
      </span>
    )
  }
  return (
    <button key={i} type="button" data-seg={i} className="md-link md-heading-link" onClick={() => ctx.onOpen(seg.id)}>
      {headingLinkTitle(seg, ctx.titleOf)}
    </button>
  )
}

/**
 * Text with each blank line (empty or whitespace only, after a line) in its own .md-gap span, which CSS
 * draws as a short break between paragraphs rather than a full line, as the Apple apps do
 * (WritingType.blankLineScale). The characters are all still there, so caret offsets are unchanged.
 */
export function withGaps(text: string): ReactNode {
  const gaps = blankLines(text)
  if (gaps.length === 0) return text
  const parts: ReactNode[] = []
  const run = (from: number, to: number) =>
    to > from &&
    parts.push(
      <span key={`r${from}`} className={RUN_CLASS}>
        {text.slice(from, to)}
      </span>,
    )
  let at = 0
  for (const [start, end] of gaps) {
    run(at, start)
    parts.push(
      <span key={start} className={GAP_CLASS}>
        {text.slice(start, end)}
      </span>,
    )
    at = end
  }
  run(at, text.length)
  return parts
}

/** The rendered markup of one segment, in an element carrying its index. */
function renderSegment(seg: Segment, i: number, source: string, onToggle: (start: number) => void, ctx: SegmentContext): ReactNode {
  const marks = (inner: string) => (
    <>
      <span className="md-mark">{source[seg.start]}</span>
      {inner}
      <span className="md-mark">{source[seg.end - 1]}</span>
    </>
  )
  switch (seg.kind) {
    case 'text': {
      // Leading blank lines get their own span, so a folded body (Calm) can show its first line with words.
      const lead = seg.start === 0 ? (/^(?:[ \t]*\n)+/.exec(seg.text)?.[0] ?? '') : ''
      return (
        <span key={i} data-seg={i}>
          {lead && <span className="md-lead">{lead}</span>}
          {withGaps(seg.text.slice(lead.length))}
        </span>
      )
    }
    case 'bold':
      return (
        <strong key={i} data-seg={i} className="md-bold">
          {marks(seg.text)}
        </strong>
      )
    case 'italic':
      return (
        <em key={i} data-seg={i} className="md-italic">
          {marks(seg.text)}
        </em>
      )
    case 'code':
      return (
        <code key={i} data-seg={i} className="md-code">
          {marks(seg.text)}
        </code>
      )
    case 'checkbox':
      return (
        <button
          key={i}
          type="button"
          role="checkbox"
          aria-checked={seg.checked}
          aria-label={seg.checked ? 'Done' : 'To do'}
          className="md-checkbox"
          data-seg={i}
          onClick={() => onToggle(seg.start)}
        >
          <svg viewBox="0 0 10 10" aria-hidden="true">
            <path d="M2 5.2 L4.2 7.4 L8 3" />
          </svg>
        </button>
      )
    case 'link':
      return seg.href ? (
        <a key={i} data-seg={i} className="md-link" href={seg.href} target="_blank" rel="noopener">
          {seg.text}
        </a>
      ) : (
        <span key={i} data-seg={i} className="md-link">
          {seg.text}
        </span>
      )
    case 'headingLink':
      return renderHeadingLink(seg, i, ctx)
  }
}

/** The heading-link context for a text: its linked headings' live titles, and opening one. */
export function useSegmentContext(text: string): SegmentContext {
  const store = useStoreContext()
  const navigate = useNavigate()
  const titleOf = useLinkTitles(text)
  return useMemo(() => ({ titleOf, onOpen: (id: string) => void openHeading(store, navigate, id) }), [titleOf, store, navigate])
}

/** The text node and offset under a point, where the browser can say. */
function pointToCaret(doc: Document, x: number, y: number): { node: Node; offset: number } | null {
  if (typeof doc.caretPositionFromPoint === 'function') {
    const pos = doc.caretPositionFromPoint(x, y)
    return pos && { node: pos.offsetNode, offset: pos.offset }
  }
  // WebKit before caretPositionFromPoint.
  const range = (doc as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(
    x,
    y,
  )
  return range ? { node: range.startContainer, offset: range.startOffset } : null
}

/**
 * A press on a rendered view (not on a link or a box): asks for the caret at the source offset under the
 * pointer, through the segment it lands in; in an empty table cell, that cell; the end of the text when
 * the browser can't say.
 */
export function placeFromPress(e: MouseEvent<HTMLElement>, text: string, segments: Segment[], onPlace: (offset: number) => void) {
  if (e.button !== 0 || (e.target as Element).closest('a[href], button')) return
  e.preventDefault()
  const view = e.currentTarget
  const hit = pointToCaret(view.ownerDocument, e.clientX, e.clientY)
  const segEl = hit && view.contains(hit.node) ? hit.node.parentElement?.closest<HTMLElement>('[data-seg]') : null
  if (!hit || !segEl) {
    const cell = (e.target as Element).closest<HTMLElement>('[data-src]')
    return onPlace(cell && view.contains(cell) ? Number(cell.dataset.src) : text.length)
  }
  const range = view.ownerDocument.createRange()
  range.selectNodeContents(segEl)
  range.setEnd(hit.node, hit.offset)
  onPlace(sourceOffset(segments[Number(segEl.dataset.seg)], range.toString().length))
}

/** A table cell: the indexes of its segments in the body's flat list, and where its text starts in the body. */
type Cell = { segs: number[]; src: number }

/** A body laid out for drawing: runs of text and tables, every segment in one list with offsets into the whole body. */
type Piece = { kind: 'text'; segs: number[] } | { kind: 'table'; head: Cell[][]; rows: { rule: boolean; cells: Cell[] }[] }

/** The body's segments with absolute offsets, and its pieces: tables apart from the text around them. */
export function layoutBody(text: string): { segments: Segment[]; pieces: Piece[]; hasTable: boolean } {
  const blocks = tableBlocks(text)
  if (blocks.length === 0) {
    const segments = parseMarkup(text)
    return { segments, pieces: [{ kind: 'text', segs: segments.map((_, i) => i) }], hasTable: false }
  }
  const segments: Segment[] = []
  const pieces: Piece[] = []
  const parse = (from: number, to: number): number[] => {
    const idx: number[] = []
    for (const seg of parseMarkup(text.slice(from, to))) {
      idx.push(segments.length)
      segments.push({ ...seg, start: seg.start + from, end: seg.end + from })
    }
    return idx
  }
  let at = 0
  for (const b of blocks) {
    // The newlines on either side of a table are its own edges: a table is a block.
    const before = text[b.start - 1] === '\n' ? b.start - 1 : b.start
    if (before > at) pieces.push({ kind: 'text', segs: parse(at, before) })
    const rows = tableCells(text, b)
    const firstRule = rows.findIndex((r) => r.hline)
    const hasHead = firstRule > 0 && rows.slice(firstRule).some((r) => !r.hline)
    const head: Cell[][] = []
    const body: { rule: boolean; cells: Cell[] }[] = []
    let rule = false
    rows.forEach((r, i) => {
      if (r.hline) {
        rule = body.length > 0
        return
      }
      const cells = r.cells.map((c) => ({ segs: parse(c.start, c.end), src: c.start }))
      if (hasHead && i < firstRule) head.push(cells)
      else body.push({ rule, cells })
      rule = false
    })
    pieces.push({ kind: 'table', head, rows: body })
    at = text[b.end] === '\n' ? b.end + 1 : b.end
  }
  if (at < text.length) pieces.push({ kind: 'text', segs: parse(at, text.length) })
  return { segments, pieces, hasTable: true }
}

/**
 * A body while it does not hold the caret: the same text and metrics as the
 * editable, with inline org markup styled, links (web and heading) live, and org tables drawn as tables.
 * Pressing on it asks for the caret at the matching place in the plain source.
 */
export function BodyView({ text, onPlace, onToggle, className }: Props) {
  const { segments, pieces, hasTable } = useMemo(() => layoutBody(text), [text])
  const ctx = useSegmentContext(text)
  const hasItems = hasTable || segments.some((s) => s.kind === 'checkbox')
  const draw = (idx: number[]) => idx.map((i) => renderSegment(segments[i], i, text, onToggle, ctx))
  const cols = (cells: Cell[], Tag: 'th' | 'td', width: number) =>
    Array.from({ length: width }, (_, c) => {
      const cell = cells[c]
      return (
        <Tag key={c} data-src={cell?.src}>
          {cell && draw(cell.segs)}
        </Tag>
      )
    })

  const onMouseDown = (e: MouseEvent<HTMLElement>) => placeFromPress(e, text, segments, onPlace)

  return (
    <div
      className={`row-body row-body--view${hasItems ? ' row-body--list' : ''}${className ? ` ${className}` : ''}`}
      data-body-view
      onMouseDown={onMouseDown}
    >
      {pieces.map((p, k) => {
        if (p.kind === 'text') return <Fragment key={k}>{draw(p.segs)}</Fragment>
        const width = Math.max(1, ...[...p.head, ...p.rows.map((r) => r.cells)].map((r) => r.length))
        return (
          <table key={k} className="md-table">
            {p.head.length > 0 && (
              <thead>
                {p.head.map((cells, r) => (
                  <tr key={r}>{cols(cells, 'th', width)}</tr>
                ))}
              </thead>
            )}
            <tbody>
              {p.rows.map((row, r) => (
                <tr key={r} className={row.rule ? 'md-table-rule' : undefined}>
                  {cols(row.cells, 'td', width)}
                </tr>
              ))}
            </tbody>
          </table>
        )
      })}
      {/* The extra "\n" that shows a trailing empty line, as in the editable: in a run, so it keeps the
          body's line height beside blank-line spans. */}
      {text.endsWith('\n') && <span className={RUN_CLASS}>{toDomText(text).slice(text.length)}</span>}
    </div>
  )
}
