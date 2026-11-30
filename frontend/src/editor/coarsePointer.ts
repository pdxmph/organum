import { useSyncExternalStore } from 'react'

const COARSE = '(pointer: coarse)'

function subscribeCoarse(onChange: () => void) {
  const mql = window.matchMedia?.(COARSE)
  mql?.addEventListener('change', onChange)
  return () => mql?.removeEventListener('change', onChange)
}

/** Whether the primary pointer is a finger, re-read when the media query changes. */
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(subscribeCoarse, () => window.matchMedia?.(COARSE).matches ?? false)
}
