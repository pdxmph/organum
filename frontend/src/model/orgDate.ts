export type OrgTimestamp = { date: string; time: string | null; rest: string }

const HEAD = /^(\d{4}-\d{2}-\d{2})(?:\s+[A-Za-z]{2,3}\.?)?(?:\s+(\d{1,2}:\d{2}))?\s*(.*)$/
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const pad = (n: number): string => String(n).padStart(2, '0')

function toDate(date: string): Date {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

function fromDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** One leading `<` or `[` and one trailing `>` or `]`: org's active and inactive timestamp brackets. */
const BRACKETS = /^[<[]|[>\]]$/g

/** Reads a timestamp, bracketed (`<2026-11-27 Thu>`, as Emacs writes it) or bare (as Organon writes it). */
export function parseOrgTimestamp(s: string): OrgTimestamp | null {
  const m = HEAD.exec(s.trim().replace(BRACKETS, '').trim())
  if (!m) return null
  return { date: m[1], time: m[2] ? m[2].padStart(5, '0') : null, rest: m[3].trim() }
}

/** A time range's end at the start of a timestamp's rest: `-15:00` in `14:00-15:00 +1w`. */
const RANGE_END = /^-\d{1,2}:\d{2}(?=\s|$)\s*/

/** Writes a timestamp; a range end leading the rest is joined to the time, as org writes it (`14:00-15:00`). */
export function formatOrgTimestamp(t: { date: string; time?: string | null; rest?: string }): string {
  let out = `${t.date} ${WEEKDAYS[toDate(t.date).getDay()]}`
  if (t.time) out += ` ${t.time}`
  if (t.rest) out += t.time && RANGE_END.test(t.rest) ? t.rest : ` ${t.rest}`
  return out
}

/**
 * The timestamp with its date and time set (date null clears it). The rest
 * (a repeater, a warning period) is kept verbatim, except that a time
 * range's end goes when the time changes or is cleared: it belonged to the old start.
 */
export function setDatePart(existing: string | null, date: string | null, time: string | null): string | null {
  if (date === null) return null
  const parsed = existing === null ? null : parseOrgTimestamp(existing)
  let rest = parsed?.rest ?? ''
  const range = RANGE_END.exec(rest)
  if (parsed && range && (time === null || parsed.time !== time)) rest = rest.slice(range[0].length)
  return formatOrgTimestamp({ date, time, rest })
}

/**
 * An org inactive stamp for the moment `now`, to the minute:
 * `[2026-11-23 Mon 14:02]`. Local clock time in `timeZone` (the Worker has no
 * local zone of its own); absent, the device's own clock.
 */
export function logStamp(now: number, timeZone?: string): string {
  const d = new Date(now)
  if (timeZone) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(d)
    const get = (t: string) => parts.find((p) => p.type === t)!.value
    return `[${formatOrgTimestamp({ date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` })}]`
  }
  return `[${formatOrgTimestamp({ date: fromDate(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` })}]`
}

export function today(now: Date = new Date()): string {
  return fromDate(now)
}

/** The calendar date in a time zone, YYYY-MM-DD (the Worker has no local zone of its own). */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function addDays(date: string, n: number): string {
  const d = toDate(date)
  d.setDate(d.getDate() + n)
  return fromDate(d)
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** 'YYYY-MM-DD' as `Www D Mon`, read at local noon so no timezone shifts the day. */
export function shortDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const at = new Date(y, m - 1, d, 12)
  return `${WEEKDAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}`
}
