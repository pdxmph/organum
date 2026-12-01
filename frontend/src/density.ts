import { createContext, useCallback, useContext, useEffect, useState } from 'react'

/**
 * How much task metadata the outline shows. Calm: the chip only, the rest
 * behind a dot until the row is hovered or holds the caret; notes fold to
 * their first line. Full: everything, always. Persisted per device.
 */
export type Density = 'calm' | 'full'

const KEY = 'organon:density'
export const DEFAULT_DENSITY: Density = 'calm'

export function readDensity(): Density {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'full' || v === 'calm' ? v : DEFAULT_DENSITY
  } catch {
    return DEFAULT_DENSITY
  }
}

export const DensityContext = createContext<{ density: Density; toggle: () => void; set: (d: Density) => void }>({
  density: DEFAULT_DENSITY,
  toggle: () => {},
  set: () => {},
})

export const useDensity = () => useContext(DensityContext)

/** The density state for the app shell: reads it once, mirrors it to <html data-density>, persists changes. */
export function useDensityState() {
  const [density, setDensity] = useState<Density>(readDensity)
  useEffect(() => {
    document.documentElement.dataset.density = density
    try {
      localStorage.setItem(KEY, density)
    } catch {
      // No storage: the setting lasts the session.
    }
  }, [density])
  const toggle = useCallback(() => setDensity((d) => (d === 'calm' ? 'full' : 'calm')), [])
  return { density, toggle, set: setDensity }
}
