import { isApple, keyLabel } from '@/keyLabels'
import { addDays, formatOrgTimestamp } from '@/model/orgDate'
import type { Store } from '@/store/store'
import source from './sample.org?raw'

/** The sample's top heading: whatever sample.org's first line names. */
export const SAMPLE_TITLE = /^\* (.*?)(?:\s+:[\w@:]+:)?\s*$/m.exec(source)?.[1] ?? 'Tour of Organon'

/**
 * sample.org with its dates filled in: `{{today}}`, `{{today+2}}`, `{{today-1}}` become active
 * timestamps. Off Apple keyboards its Opt chords read Alt (issue #33).
 */
export function sampleOrg(today: string, apple: boolean = isApple()): string {
  return keyLabel(source, apple).replace(/\{\{today(?:([+-]\d+))?\}\}/g, (_, n?: string) => `<${formatOrgTimestamp({ date: addDays(today, n ? Number(n) : 0) })}>`)
}

/** Imports the sample (one undo step) beside the outline that is there; the new heading's id, or null. */
export function addSample(store: Store, today: string): string | null {
  const result = store.dispatch({ type: 'importOrg', text: sampleOrg(today) })
  if (!result) return null
  const created = new Set(result.ops.filter((op) => op.kind === 'create').map((op) => op.node_id))
  return store.tree.children(null).find((n) => created.has(n.id) && n.title === SAMPLE_TITLE)?.id ?? null
}
