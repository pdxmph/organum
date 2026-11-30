import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useToday } from './useToday'

beforeEach(() => {
  vi.useFakeTimers()
  // Local time, a little before midnight.
  vi.setSystemTime(new Date(2026, 10, 21, 23, 59, 30))
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useToday', () => {
  it("starts at today's local date", () => {
    const { result } = renderHook(() => useToday())
    expect(result.current).toBe('2026-11-21')
  })

  it('rolls over when the minute tick comes after midnight (Review Focus 4)', () => {
    const { result } = renderHook(() => useToday())
    act(() => {
      vi.advanceTimersByTime(20_000)
    })
    expect(result.current).toBe('2026-11-21')
    act(() => {
      vi.advanceTimersByTime(60_000)
    })
    expect(result.current).toBe('2026-11-22')
  })

  it('re-reads the date when the page becomes visible, not when it hides', () => {
    const { result } = renderHook(() => useToday())
    const state = vi.spyOn(document, 'visibilityState', 'get')
    // The device slept through midnight: the clock jumped, no interval ran.
    vi.setSystemTime(new Date(2026, 10, 22, 7, 0, 0))
    state.mockReturnValue('hidden')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(result.current).toBe('2026-11-21')
    state.mockReturnValue('visible')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(result.current).toBe('2026-11-22')
    state.mockRestore()
  })

  it('does not re-render on a tick that leaves the date unchanged', () => {
    vi.setSystemTime(new Date(2026, 10, 21, 12, 0, 0))
    let renders = 0
    renderHook(() => {
      renders++
      return useToday()
    })
    const before = renders
    act(() => {
      vi.advanceTimersByTime(180_000)
    })
    expect(renders).toBe(before)
  })
})
