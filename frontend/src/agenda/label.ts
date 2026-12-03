/**
 * The agenda note in words, for display. The model's note (noteFor: `DEADLINE`, `SCHEDULED · 14:00`,
 * `DEADLINE · 3d overdue`) is the contract the Go client replays from fixtures/agenda; this only changes
 * how the PWA shows it. A scheduled item under its own day needs no word (the day heading says it), only
 * its time; an overdue one says how long ago.
 */
export function agendaLabel(note: string | null): string | null {
  if (!note) return note
  const m = /^(SCHEDULED|DEADLINE)(?: · (?:(\d+)d overdue|(.+)))?$/.exec(note)
  if (!m) return note
  const [, kind, days, time] = m
  if (days) {
    const ago = days === '1' ? '1 day ago' : `${days} days ago`
    return kind === 'DEADLINE' ? `Due ${ago}` : `Scheduled ${ago}`
  }
  if (kind === 'DEADLINE') return time ? `Deadline · ${time}` : 'Deadline'
  return time ?? null
}
