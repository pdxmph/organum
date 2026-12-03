/**
 * Reads a date as a person types it into the date picker (issue #72), after
 * org-mode's `org-read-date`: `today`, `tom`, `fri`, `+3d`, `+2w`, `-wed`,
 * `+2tue`, `15` (the next 15th), `12-15`, `2/5`, `dec 15`, `2026-12-15`, with
 * an optional time anywhere (`14:00`, `2pm`, `9:30 am`). A bare time is today.
 *
 * Dates without a year, a bare day and a bare weekday are the next one on or
 * after today. `+Nd/w/m/y` and `-N…` step from today (a bare `+3` is days; a
 * month step keeps inside the month, so Jan 31 + 1m is Feb 28). `+N<weekday>`
 * is the Nth one after today, `-N<weekday>` the Nth before. A weekday after a
 * full date (`2026-12-15 Tue`, as org writes one) is ignored.
 *
 * Null when the text is empty or not a date this reads. The Swift app reads
 * the same phrases (fixtures/readdate).
 */
export type ReadDate = { date: string; time: string | null }

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

const pad = (n: number): string => String(n).padStart(2, '0')

/** A full name the word starts, three letters at least (`thu`, `thurs`, `sept`). */
function nameIndex(names: readonly string[], word: string): number {
  if (word.length < 3) return -1
  return names.findIndex((n) => n.startsWith(word))
}

type Ymd = { y: number; m: number; d: number }

const daysIn = (y: number, m: number): number => new Date(y, m, 0).getDate()
const valid = ({ y, m, d }: Ymd): boolean => m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m)
const str = ({ y, m, d }: Ymd): string => `${y}-${pad(m)}-${pad(d)}`
const cmp = (a: Ymd, b: Ymd): number => a.y - b.y || a.m - b.m || a.d - b.d

function parseYmd(s: string): Ymd {
  const [y, m, d] = s.split('-').map(Number)
  return { y, m, d }
}

function shiftDays(t: Ymd, n: number): Ymd {
  const at = new Date(t.y, t.m - 1, t.d + n, 12)
  return { y: at.getFullYear(), m: at.getMonth() + 1, d: at.getDate() }
}

function shiftMonths(t: Ymd, n: number): Ymd {
  const index = t.y * 12 + (t.m - 1) + n
  const y = Math.floor(index / 12)
  const m = index - y * 12 + 1
  return { y, m, d: Math.min(t.d, daysIn(y, m)) }
}

const weekday = (t: Ymd): number => new Date(t.y, t.m - 1, t.d, 12).getDay()

/** A month and day with no year: this year's if it is today or later, else next year's. */
function nextMonthDay(today: Ymd, m: number, d: number): Ymd | null {
  for (const y of [today.y, today.y + 1]) {
    const t = { y, m, d }
    if (valid(t) && cmp(t, today) >= 0) return t
  }
  // Feb 29 in a run of common years: the next leap year's.
  for (let y = today.y + 2; y <= today.y + 8; y++) if (valid({ y, m, d })) return { y, m, d }
  return null
}

/** The time, if one is written: `14:00`, `9:05`, `2pm`, `9:30 am`. The rest of the text is returned without it. */
const TIME_12 = /(?:^|\s)(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?=\s|$)/
const TIME_24 = /(?:^|\s)(\d{1,2}):(\d{2})(?=\s|$)/

function takeTime(text: string): { rest: string; time: string | null } | null {
  const m12 = TIME_12.exec(text)
  if (m12) {
    const h = Number(m12[1])
    const min = m12[2] === undefined ? 0 : Number(m12[2])
    if (h < 1 || h > 12 || min > 59) return null
    const hour = (h % 12) + (m12[3] === 'pm' ? 12 : 0)
    return { rest: text.replace(m12[0], ' '), time: `${pad(hour)}:${pad(min)}` }
  }
  const m24 = TIME_24.exec(text)
  if (m24) {
    const h = Number(m24[1])
    const min = Number(m24[2])
    if (h > 23 || min > 59) return null
    return { rest: text.replace(m24[0], ' '), time: `${pad(h)}:${pad(min)}` }
  }
  return { rest: text, time: null }
}

function readDay(s: string, today: Ymd): Ymd | null {
  if (s === '' || s === 'today' || s === 'tod' || s === '.') return today
  if (s === 'tomorrow' || s === 'tom') return shiftDays(today, 1)
  if (s === 'yesterday') return shiftDays(today, -1)

  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+([a-z]+)\.?)?$/.exec(s)
  if (m) {
    if (m[4] !== undefined && nameIndex(WEEKDAYS, m[4]) < 0) return null
    const t = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) }
    return valid(t) ? t : null
  }

  m = /^([+-])(\d+)([dwmy])?$/.exec(s)
  if (m) {
    const n = Number(m[2]) * (m[1] === '-' ? -1 : 1)
    switch (m[3] ?? 'd') {
      case 'd':
        return shiftDays(today, n)
      case 'w':
        return shiftDays(today, n * 7)
      case 'm':
        return shiftMonths(today, n)
      default:
        return shiftMonths(today, n * 12)
    }
  }

  m = /^([+-])(\d*)([a-z]+)$/.exec(s)
  if (m) {
    const wd = nameIndex(WEEKDAYS, m[3])
    if (wd < 0) return null
    const n = m[2] === '' ? 1 : Number(m[2])
    if (n < 1) return null
    const dir = m[1] === '+' ? 1 : -1
    // The first one strictly after (or before) today, then whole weeks.
    let gap = dir === 1 ? (wd - weekday(today) + 7) % 7 || 7 : (weekday(today) - wd + 7) % 7 || 7
    gap += (n - 1) * 7
    return shiftDays(today, dir * gap)
  }

  const wd = nameIndex(WEEKDAYS, s)
  if (wd >= 0) return shiftDays(today, (wd - weekday(today) + 7) % 7)

  m = /^(\d{1,2})$/.exec(s)
  if (m) {
    const d = Number(m[1])
    for (let i = 0; i < 12; i++) {
      const month = shiftMonths({ ...today, d: 1 }, i)
      const t = { ...month, d }
      if (valid(t) && cmp(t, today) >= 0) return t
    }
    return null
  }

  m = /^(\d{1,2})[-/](\d{1,2})$/.exec(s)
  if (m) return nextMonthDay(today, Number(m[1]), Number(m[2]))

  m = /^([a-z]+)\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(s) ?? null
  let month = -1
  let day = 0
  let year: number | null = null
  if (m) {
    month = nameIndex(MONTHS, m[1])
    day = Number(m[2])
    year = m[3] === undefined ? null : Number(m[3])
  } else {
    m = /^(\d{1,2})\s+([a-z]+)\.?(?:\s+(\d{4}))?$/.exec(s)
    if (m) {
      month = nameIndex(MONTHS, m[2])
      day = Number(m[1])
      year = m[3] === undefined ? null : Number(m[3])
    }
  }
  if (month < 0) return null
  if (year === null) return nextMonthDay(today, month + 1, day)
  const t = { y: year, m: month + 1, d: day }
  return valid(t) ? t : null
}

export function readDate(text: string, today: string): ReadDate | null {
  const s = text.trim().toLowerCase().replace(/\s+/g, ' ')
  if (s === '') return null
  const taken = takeTime(s)
  if (!taken) return null
  const day = readDay(taken.rest.trim().replace(/\s+/g, ' '), parseYmd(today))
  return day ? { date: str(day), time: taken.time } : null
}
