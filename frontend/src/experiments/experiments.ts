// Organum is Organon's workshop (issue #96): experiments are on in the organum build while they are
// tried, and reach organon only when they graduate. Code asks whether an experiment is on, never which
// site it is. Spec: docs/superpowers/specs/2026-12-06-organum-workshop-design.md; specs per experiment
// in docs/experiments/.

export type ExperimentStatus = 'trying' | 'graduated' | 'dropped'

export type Experiment = {
  id: string
  title: string
  /** One line for Settings > Experiments: what it does. */
  summary: string
  status: ExperimentStatus
  /** What it writes to the outline: nothing new, or plain org that organon keeps untouched. */
  data: 'none' | 'org'
  /** Its spec, from the repo root: docs/experiments/<id>.md. */
  spec: string
}

export type Site = 'organon' | 'organum'

const KEY = 'organon:experiments'

function load(): Record<string, boolean> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}

export function createExperiments<const R extends readonly Experiment[]>(registry: R, site: Site) {
  type Id = R[number]['id']
  let switches = load()
  const listeners = new Set<() => void>()
  const find = (id: Id) => registry.find((e) => e.id === id)

  return {
    /** Graduated: on everywhere. Trying: on in organum unless switched off there. Dropped: off. */
    isOn(id: Id): boolean {
      const e = find(id)
      if (!e || e.status === 'dropped') return false
      if (e.status === 'graduated') return true
      return site === 'organum' && switches[id] !== false
    },
    /** The device's switch for a trying experiment (organum's Settings > Experiments). */
    set(id: Id, on: boolean) {
      switches = { ...switches, [id]: on }
      try {
        localStorage.setItem(KEY, JSON.stringify(switches))
      } catch {
        // No storage: the switch lasts this session.
      }
      listeners.forEach((l) => l())
    },
    /** What organum is trying, for Settings; nothing on organon. */
    trying(): Experiment[] {
      return site === 'organum' ? registry.filter((e) => e.status === 'trying') : []
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
