import type { Experiment } from './experiments'

/**
 * Every experiment organum is trying, has graduated or has dropped (issue #96). Add one with its spec,
 * docs/experiments/<id>.md (from TEMPLATE.md), and status 'trying'. Graduating sets 'graduated' (on in
 * organon too); a later PR removes the entry and its checks. Dropping sets 'dropped', then removes the code.
 */
export const EXPERIMENTS = [] as const satisfies readonly Experiment[]
