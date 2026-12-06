import { useSyncExternalStore } from 'react'
import { experiments as appExperiments, IS_ORGANUM } from '@/experiments'
import type { Experiment } from '@/experiments/experiments'

type Experiments = {
  isOn(id: never): boolean
  set(id: never, on: boolean): void
  trying(): Experiment[]
  subscribe(listener: () => void): () => void
}

/** Organum only (issue #96): what the workshop is trying, each with a switch kept on this device. */
export function ExperimentsSetting({
  experiments = appExperiments,
  organum = IS_ORGANUM,
}: {
  experiments?: Experiments
  organum?: boolean
}) {
  // Re-render when any switch changes: the snapshot is every trying experiment's on/off.
  useSyncExternalStore(experiments.subscribe, () => experiments.trying().map((e) => experiments.isOn(e.id as never)).join())
  if (!organum) return null
  const trying = experiments.trying()
  return (
    <section className="help-setting">
      <h2>Experiments</h2>
      <p>
        Organum is where Organon tries new features first. They may change or go away; the ones that work move to Organon.
        {trying.length === 0 && ' Nothing is being tried right now.'}
      </p>
      {trying.map((e) => (
        <p key={e.id}>
          <label>
            <input
              type="checkbox"
              checked={experiments.isOn(e.id as never)}
              onChange={(ev) => experiments.set(e.id as never, ev.target.checked)}
            />{' '}
            {e.title}
          </label>{' '}
          <span>{e.summary}</span>
        </p>
      ))}
    </section>
  )
}
