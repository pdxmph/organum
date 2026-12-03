/**
 * Caret helpers for a plain-text editable element. Offsets count characters
 * of the element's textContent, across however many text nodes it holds
 * (usually one, or none when empty).
 */

/** The selection's focus point, if it lies inside el. */
function focusIn(el: HTMLElement): { node: Node; offset: number; collapsed: boolean } | null {
  const sel = el.ownerDocument.getSelection()
  if (!sel || sel.rangeCount === 0 || !sel.focusNode || !el.contains(sel.focusNode)) return null
  return { node: sel.focusNode, offset: sel.focusOffset, collapsed: sel.isCollapsed }
}

/** Characters before the caret, or 0 when the selection is not in el. */
export function getCaretOffset(el: HTMLElement): number {
  const focus = focusIn(el)
  if (!focus) return 0
  const range = el.ownerDocument.createRange()
  range.selectNodeContents(el)
  range.setEnd(focus.node, focus.offset)
  return range.toString().length
}

/** The selection inside el as character offsets, start before end; null when it is not in el. */
export function getSelectionOffsets(el: HTMLElement): { start: number; end: number } | null {
  const sel = el.ownerDocument.getSelection()
  if (!sel || sel.rangeCount === 0) return null
  const r = sel.getRangeAt(0)
  if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return null
  const before = el.ownerDocument.createRange()
  before.selectNodeContents(el)
  before.setEnd(r.startContainer, r.startOffset)
  const start = before.toString().length
  return { start, end: start + r.toString().length }
}

/** The text node and offset `offset` characters into el (el itself, 0, when it holds no text). */
function pointAt(el: HTMLElement, offset: number): { node: Node; offset: number } {
  let remaining = Math.max(0, offset)
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let last: Text | null = null
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    last = node
    if (remaining <= node.data.length) break
    remaining -= node.data.length
  }
  return last ? { node: last, offset: Math.min(remaining, last.data.length) } : { node: el, offset: 0 }
}

/** Selects from start to end (character offsets) inside el. */
export function setSelectionOffsets(el: HTMLElement, start: number, end: number) {
  const doc = el.ownerDocument
  const range = doc.createRange()
  const a = pointAt(el, start)
  const b = pointAt(el, end)
  range.setStart(a.node, a.offset)
  range.setEnd(b.node, b.offset)
  const sel = doc.getSelection()
  if (!sel) return
  sel.removeAllRanges()
  sel.addRange(range)
}

/** Places a collapsed caret offset characters into el, clamped to [0, text length]. */
export function setCaretOffset(el: HTMLElement, offset: number) {
  const doc = el.ownerDocument
  const range = doc.createRange()
  const at = locate(el, Math.max(0, offset)) ?? lastPoint(el)
  if (at) range.setStart(at.node, at.offset)
  else range.setStart(el, 0)
  range.collapse(true)
  const sel = doc.getSelection()
  if (!sel) return
  sel.removeAllRanges()
  sel.addRange(range)
}

/** Whether a collapsed caret sits before the first character of el. */
export function isCaretAtStart(el: HTMLElement): boolean {
  const focus = focusIn(el)
  return !!focus && focus.collapsed && getCaretOffset(el) === 0
}

/** Whether a collapsed caret sits after the last character of el. */
export function isCaretAtEnd(el: HTMLElement): boolean {
  const focus = focusIn(el)
  return !!focus && focus.collapsed && getCaretOffset(el) === (el.textContent ?? '').length
}

/**
 * The text node and offset within it for a character offset into el, or null past the end. An offset
 * right after a "\n" that ends one node (a body's blank-line spans) is the start of the next node: the
 * line after the break, not the end of the line before it.
 */
function locate(el: HTMLElement, offset: number): { node: Text; offset: number } | null {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let remaining = offset
  let node = walker.nextNode() as Text | null
  while (node) {
    const next = walker.nextNode() as Text | null
    const ends = remaining === node.data.length
    if (remaining < node.data.length || (ends && !(next && node.data.endsWith('\n')))) return { node, offset: remaining }
    remaining -= node.data.length
    node = next
  }
  return null
}

/** The end of el's last text node, or null when it has none. */
function lastPoint(el: HTMLElement): { node: Text; offset: number } | null {
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let last: Text | null = null
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) last = node
  return last && { node: last, offset: last.data.length }
}

/**
 * The on-screen box of a collapsed caret at offset in el, or null when layout
 * gives none. Right after a "\n", WebKit boxes a collapsed caret at the end of
 * the line above, so there the next character's box stands in for it.
 */
function caretBox(el: HTMLElement, offset: number): DOMRect | null {
  const text = el.textContent ?? ''
  const at = locate(el, offset)
  if (!at) return null
  const range = el.ownerDocument.createRange()
  if (typeof range.getClientRects !== 'function') return null
  if (offset > 0 && text[offset - 1] === '\n' && offset < text.length) {
    const next = locate(el, offset + 1)!
    range.setStart(at.node, at.offset)
    range.setEnd(next.node, next.offset)
    // The range can also box the empty end of the line above (WebKit keeps
    // each line in its own text node): the character's own box is the last.
    const char = [...range.getClientRects()].filter((r) => r.height > 0).pop()
    if (char) return char
  }
  range.setStart(at.node, at.offset)
  range.collapse(true)
  const rects = range.getClientRects()
  const box = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect()
  return box.height > 0 ? box : null
}

/**
 * Whether the caret is on the first (edge 'start') or last (edge 'end')
 * visual line of el. True whenever layout cannot tell (empty field, no
 * caret boxes as in jsdom), so a one-line field always counts as both.
 */
export function isCaretOnEdgeLine(el: HTMLElement, edge: 'start' | 'end'): boolean {
  const text = el.textContent ?? ''
  if (!text) return true
  const caret = caretBox(el, getCaretOffset(el))
  // A text ending in "\n" ends on an empty line, held open by that last "\n" (see bodyText): its start is the end.
  const last = text.endsWith('\n') ? text.length - 1 : text.length
  const bound = caretBox(el, edge === 'start' ? 0 : last)
  if (!caret || !bound) return true
  const gap = edge === 'start' ? caret.top - bound.top : bound.top - caret.top
  return gap < caret.height / 2
}
