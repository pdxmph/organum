/**
 * Fractional ranks: base-62 digit strings ordered by plain string comparison.
 * Ported from the midpoint step of `fractional-indexing`, without its
 * integer-part header, so any digit string not ending in '0' is a valid key.
 * Digits are in ASCII order, so JS string comparison matches digit order.
 */
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'

/** Anything with a sibling-order rank; Task 3's Node satisfies this. */
export type Ranked = { rank: string; id: string }

/** Midpoint of fractions a and b (b null = open end); a '' is the zero fraction. */
function midpoint(a: string, b: string | null): string {
  if (b !== null && a >= b) throw new Error(`${a} >= ${b}`)
  if (a.endsWith('0') || (b !== null && b.endsWith('0'))) {
    throw new Error('rank may not end in 0')
  }
  if (b !== null) {
    // Strip the common prefix (treating a's missing digits as '0').
    let n = 0
    while ((a[n] ?? '0') === b[n]) n++
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n))
  }
  const digitA = a ? DIGITS.indexOf(a[0]) : 0
  const digitB = b !== null ? DIGITS.indexOf(b[0]) : DIGITS.length
  if (digitB - digitA > 1) {
    return DIGITS[Math.round(0.5 * (digitA + digitB))]
  }
  if (b !== null && b.length > 1) return b.slice(0, 1)
  return DIGITS[digitA] + midpoint(a.slice(1), null)
}

/** A key strictly between a and b in plain string order; null is an open end. */
export function between(a: string | null, b: string | null): string {
  return midpoint(a ?? '', b)
}

export function first(): string {
  return between(null, null)
}

/** Orders by rank, then id as a tiebreaker. */
export function compareRank(a: Ranked, b: Ranked): number {
  if (a.rank !== b.rank) return a.rank < b.rank ? -1 : 1
  if (a.id !== b.id) return a.id < b.id ? -1 : 1
  return 0
}
