import { useLayoutEffect, type RefObject } from 'react'

/** Space kept between a popover and its row, and between it and the viewport's edges, in px. */
const GAP = 4
const MARGIN = 8

/**
 * Places a popover under a row's line, read once on open and kept inside the
 * viewport (above the row when there is no room below). Written to the element
 * before the first paint, not through state: a hidden first render could not
 * take focus. Nothing on a coarse pointer, where the popover is a sheet.
 */
export function useRowAnchor(ref: RefObject<HTMLElement | null>, nodeId: string, coarse: boolean) {
  useLayoutEffect(() => {
    const el = ref.current
    if (coarse || !el) return
    // The row's line, or the zoomed heading's when the popover is for the zoomed node.
    const line = document.querySelector(`[data-node-id="${nodeId}"] .row-line, [data-zoom-id="${nodeId}"] .row-line`)
    if (!line) return
    const row = line.getBoundingClientRect()
    const { width, height } = el.getBoundingClientRect()
    let top = row.bottom + GAP
    if (top + height > window.innerHeight - MARGIN) top = Math.max(MARGIN, row.top - GAP - height)
    const left = Math.max(MARGIN, Math.min(row.left, window.innerWidth - MARGIN - width))
    el.style.top = `${top}px`
    el.style.left = `${left}px`
    // Once on open (Outline keys the popover by its node); it does not follow scrolling.
  }, [ref, coarse, nodeId])
}
