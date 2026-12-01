/** A key reference row: the keys, and what they do. */
export type Key = [keys: string, action: string]

/** A titled table of keys, as the Keys panel lists them. */
export type KeySection = { title: string; keys: Key[] }

/** Lower case with the accents taken off, so "resume" finds "résumé". */
function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/**
 * The modifiers in `keys` as the other words people use for them: "Opt" also reads "option alt" (and "Alt", as it is labelled off the Mac, "opt option"),
 * "Cmd" "command", "Ctrl" "control"; in Emacs notation "C-" reads "ctrl control", "M-" "meta opt
 * option alt" and "S-" "shift". So "ctrl x" finds C-x, and "alt k" finds Opt+K.
 */
function spelled(keys: string): string {
  return keys
    .replace(/\bOpt\b/g, ' opt option alt ')
    .replace(/\bAlt\b/g, ' alt opt option ')
    .replace(/\bCmd\b/g, ' cmd command ')
    .replace(/\bCtrl\b/g, ' ctrl control ')
    .replace(/\bC-/g, ' ctrl control ')
    .replace(/\bM-/g, ' meta opt option alt ')
    .replace(/\bS-/g, ' shift ')
}

/**
 * The sections cut down to the rows `query` finds (issue #24, as the Mac's Keys panel does it): a row
 * stays when every word of the query is somewhere in its keys or its action, ignoring case and
 * accents. A section with no rows left is dropped; an empty query keeps everything.
 */
export function filterKeys(sections: KeySection[], query: string): KeySection[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return sections
  return sections.flatMap((section) => {
    const keys = section.keys.filter(([k, action]) => {
      const text = fold(`${k} ${spelled(k)} ${action}`)
      return words.every((w) => text.includes(w))
    })
    return keys.length === 0 ? [] : [{ ...section, keys }]
  })
}
