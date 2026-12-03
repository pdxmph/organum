/** The headline's [done/total] cookie for a body with checkbox items (org's [1/3], shown as 1/3); nothing without any. */
export function CheckboxCookie({ tally }: { tally: { done: number; total: number } | null }) {
  if (!tally) return null
  return (
    <span className="meta-cookie" data-complete={tally.done === tally.total || undefined} aria-label={`${tally.done} of ${tally.total} done`}>
      {tally.done}/{tally.total}
    </span>
  )
}
