import { useMemo, type MouseEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStoreContext } from '@/store/useStore'
import { headingLinkTitle, parseMarkup, sourceOffset, toDomText, type Segment, type TitleOf } from './bodyText'
import { openHeading } from './editorActions'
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
          {seg.text.slice(lead.length)}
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
 * pointer, through the segment it lands in; the end of the text when the browser can't say.
 */
export function placeFromPress(e: MouseEvent<HTMLElement>, text: string, segments: Segment[], onPlace: (offset: number) => void) {
  if (e.button !== 0 || (e.target as Element).closest('a[href], button')) return
  e.preventDefault()
  const view = e.currentTarget
  const hit = pointToCaret(view.ownerDocument, e.clientX, e.clientY)
  const segEl = hit && view.contains(hit.node) ? hit.node.parentElement?.closest<HTMLElement>('[data-seg]') : null
  if (!hit || !segEl) return onPlace(text.length)
  const range = view.ownerDocument.createRange()
  range.selectNodeContents(segEl)
  range.setEnd(hit.node, hit.offset)
  onPlace(sourceOffset(segments[Number(segEl.dataset.seg)], range.toString().length))
}

/**
 * A body while it does not hold the caret: the same text and metrics as the
 * editable, with inline org markup styled and links (web and heading) live. Pressing on it
 * asks for the caret at the matching place in the plain source.
 */
export function BodyView({ text, onPlace, onToggle, className }: Props) {
  const segments = useMemo(() => parseMarkup(text), [text])
  const ctx = useSegmentContext(text)
  const hasItems = segments.some((s) => s.kind === 'checkbox')

  const onMouseDown = (e: MouseEvent<HTMLElement>) => placeFromPress(e, text, segments, onPlace)

  return (
    <div
      className={`row-body row-body--view${hasItems ? ' row-body--list' : ''}${className ? ` ${className}` : ''}`}
      data-body-view
      onMouseDown={onMouseDown}
    >
      {segments.map((seg, i) => renderSegment(seg, i, text, onToggle, ctx))}
      {/* The extra "\n" that shows a trailing empty line, as in the editable. */}
      {toDomText(text).slice(text.length)}
    </div>
  )
}
