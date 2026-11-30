import { useMemo } from 'react'
import { parseMarkup, type Segment } from './bodyText'
import { placeFromPress, renderHeadingLink, useSegmentContext } from './BodyView'

type Props = {
  text: string
  /** A press on the text (not on a link): the caret should go to this source offset. */
  onPlace: (offset: number) => void
}

/**
 * The title's segments as TitleView draws them: heading links, and the source between them as plain text
 * (titles show their other markup as typed, as the editable does), so a text offset maps one to one.
 */
function titleSegments(text: string): Segment[] {
  const out: Segment[] = []
  for (const seg of parseMarkup(text)) {
    const prev = out[out.length - 1]
    if (seg.kind === 'headingLink') out.push(seg)
    else if (prev?.kind === 'text') out[out.length - 1] = { ...prev, end: seg.end, text: text.slice(prev.start, seg.end) }
    else out.push({ kind: 'text', start: seg.start, end: seg.end, text: text.slice(seg.start, seg.end) })
  }
  return out
}

/**
 * A row title holding a heading link, while it does not hold the caret: the editable's metrics, the link drawn
 * by its target's live title. Pressing on it asks for the caret at the matching place in the source.
 */
export function TitleView({ text, onPlace }: Props) {
  const segments = useMemo(() => titleSegments(text), [text])
  const ctx = useSegmentContext(text)
  return (
    <div className="row-title row-title--view" data-title-view onMouseDown={(e) => placeFromPress(e, text, segments, onPlace)}>
      {segments.map((seg, i) =>
        seg.kind === 'headingLink' ? (
          renderHeadingLink(seg, i, ctx)
        ) : (
          <span key={i} data-seg={i}>
            {seg.text}
          </span>
        ),
      )}
    </div>
  )
}
