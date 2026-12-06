/** The headline's [done/total] cookie for a body with checkbox items (org's [1/3], shown as 1/3); nothing without any. */
export function CheckboxCookie({ tally, org = false }: { tally: { done: number; total: number } | null; org?: boolean }) {
  if (!tally) return null
  return (
    <span className="meta-cookie" data-complete={tally.done === tally.total || undefined} aria-label={`${tally.done} of ${tally.total} done`}>
      {/* Org look (issue #89): the cookie as org writes it. */}
      {org ? `[${tally.done}/${tally.total}]` : `${tally.done}/${tally.total}`}
    </span>
  )
}
