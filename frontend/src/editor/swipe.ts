/** How far right a touch must travel to count as a swipe. */
export const SWIPE_MIN_PX = 60

/** A swipe right: more than SWIPE_MIN_PX to the right, with less vertical travel than horizontal. */
export function isSwipeRight(dx: number, dy: number): boolean {
  return dx > SWIPE_MIN_PX && Math.abs(dy) < dx
}
