import { useSyncExternalStore } from 'react'
import { createExperiments } from './experiments'
import { EXPERIMENTS } from './registry'

/** The organum build (VITE_SITE=organum): organum.puddingtime.net, Organon's workshop (issue #96). */
export const IS_ORGANUM = import.meta.env.VITE_SITE === 'organum'

export const experiments = createExperiments(EXPERIMENTS, IS_ORGANUM ? 'organum' : 'organon')

export type ExperimentId = (typeof EXPERIMENTS)[number]['id']

/** Is this experiment on here? For code outside React. */
export function isExperimentOn(id: ExperimentId): boolean {
  return experiments.isOn(id)
}

/** Is this experiment on here? Re-renders when its switch changes in Settings. */
export function useExperiment(id: ExperimentId): boolean {
  return useSyncExternalStore(experiments.subscribe, () => experiments.isOn(id))
}
