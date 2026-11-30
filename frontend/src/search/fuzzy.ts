/**
 * Fuzzy matching, tight enough to read: the query is words; every word must
 * match the text, each as a substring or as a subsequence whose letters sit at
 * word starts or within a couple of characters of the previous one ("ctb" and
 * "cal bnk" find "Call the bank"; "banana" does not find a sentence that merely
 * contains those letters). Scores favour substrings, runs, and word starts.
 */
export type Match = { score: number; positions: number[] }

/** Skipped characters a word may spend on jumps that do not land on a word start. */
const MAX_SLACK = 2

const isWordStart = (t: string, i: number) => i === 0 || /[\s\-_/.:,;(\[]/.test(t[i - 1])

export function fuzzyMatch(query: string, text: string): Match | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const t = text.toLowerCase()
  if (words.length === 0) return { score: 0, positions: [] }
  const positions = new Set<number>()
  let score = 0
  for (const w of words) {
    const m = matchWord(w, t)
    if (!m) return null
    score += m.score
    for (const p of m.positions) positions.add(p)
  }
  score -= Math.min(6, t.length / 60)
  return { score, positions: [...positions].sort((a, b) => a - b) }
}

function matchWord(w: string, t: string): Match | null {
  // A substring, best at a word start.
  let at = t.indexOf(w)
  if (at >= 0) {
    let best = at
    while (at >= 0 && !isWordStart(t, best)) {
      at = t.indexOf(w, at + 1)
      if (at >= 0 && isWordStart(t, at)) best = at
    }
    const positions = Array.from({ length: w.length }, (_, i) => best + i)
    return { score: 4 * w.length + (isWordStart(t, best) ? 4 : 0), positions }
  }
  // A subsequence on a short leash.
  const positions: number[] = []
  let score = 0
  let slack = MAX_SLACK
  let prev = -1
  for (const c of w) {
    let i = t.indexOf(c, prev + 1)
    if (i < 0) return null
    // Not continuing a run: prefer a word-start occurrence when one is near.
    if (i !== prev + 1) {
      const ws = nextWordStart(t, c, prev + 1)
      if (ws >= 0 && ws - (prev + 1) <= 24) i = ws
    }
    const gap = i - prev - 1
    if (prev >= 0 && gap > 0 && !isWordStart(t, i)) {
      slack -= gap
      if (slack < 0) return null
    }
    score += i === prev + 1 ? 3 : isWordStart(t, i) ? 2 : 1
    positions.push(i)
    prev = i
  }
  return { score, positions }
}

function nextWordStart(t: string, c: string, from: number): number {
  for (let i = t.indexOf(c, from); i >= 0; i = t.indexOf(c, i + 1)) if (isWordStart(t, i)) return i
  return -1
}
