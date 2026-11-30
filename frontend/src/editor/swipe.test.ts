import { describe, expect, it } from 'vitest'
import { isSwipeRight, SWIPE_MIN_PX } from './swipe'

describe('isSwipeRight', () => {
  it('is more than 60 px to the right', () => {
    expect(SWIPE_MIN_PX).toBe(60)
    expect(isSwipeRight(61, 0)).toBe(true)
    expect(isSwipeRight(60, 0)).toBe(false)
  })

  it('needs less vertical travel than horizontal (a scroll is not a swipe)', () => {
    expect(isSwipeRight(80, 79)).toBe(true)
    expect(isSwipeRight(80, -79)).toBe(true)
    expect(isSwipeRight(80, 80)).toBe(false)
    expect(isSwipeRight(80, -200)).toBe(false)
  })

  it('ignores a swipe to the left', () => {
    expect(isSwipeRight(-100, 0)).toBe(false)
  })
})
