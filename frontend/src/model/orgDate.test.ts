import { describe, expect, it } from 'vitest'
import { addDays, daysBetween, formatOrgTimestamp, logStamp, parseOrgTimestamp, setDatePart, today, todayIn } from './orgDate'

describe('orgDate', () => {
  it('parses a date', () => expect(parseOrgTimestamp('2026-11-27 Thu')).toEqual({ date: '2026-11-27', time: null, rest: '' }))
  it('parses date, time and repeater', () =>
    expect(parseOrgTimestamp('2026-11-27 Thu 14:00 +1w')).toEqual({ date: '2026-11-27', time: '14:00', rest: '+1w' }))
  it('keeps a time range end and a warning in rest', () =>
    expect(parseOrgTimestamp('2026-11-27 Thu 09:00-10:00 -2d')).toEqual({ date: '2026-11-27', time: '09:00', rest: '-10:00 -2d' }))
  it('tolerates a missing weekday', () => expect(parseOrgTimestamp('2026-11-27 .+2d')).toEqual({ date: '2026-11-27', time: null, rest: '.+2d' }))
  it('rejects non-dates', () => expect(parseOrgTimestamp('tomorrow')).toBeNull())
  it('normalises a one-digit hour', () => expect(parseOrgTimestamp('2026-11-27 Fri 9:05')?.time).toBe('09:05'))
  it('parses an active bracketed timestamp, as Emacs writes it', () =>
    expect(parseOrgTimestamp('<2026-11-27 Thu>')).toEqual({ date: '2026-11-27', time: null, rest: '' }))
  it('parses an inactive bracketed timestamp with a time', () =>
    expect(parseOrgTimestamp('[2026-11-21 Sat 14:05]')).toEqual({ date: '2026-11-21', time: '14:05', rest: '' }))
  it('keeps the repeater of a bracketed timestamp, without the bracket', () =>
    expect(parseOrgTimestamp('<2026-11-27 Thu 14:00 +1w>')).toEqual({ date: '2026-11-27', time: '14:00', rest: '+1w' }))
  it('setDatePart on a bracketed timestamp writes it bracketless', () =>
    expect(setDatePart('<2026-11-27 Thu 14:00 +1w>', '2026-12-04', null)).toBe('2026-12-04 Fri +1w'))
  it('formats with the computed weekday', () => expect(formatOrgTimestamp({ date: '2026-11-27', time: '14:00', rest: '+1w' })).toBe('2026-11-27 Fri 14:00 +1w'))
  it('setDatePart keeps the repeater', () => expect(setDatePart('2026-11-27 Thu 14:00 +1w', '2026-12-04', null)).toBe('2026-12-04 Fri +1w'))
  it('setDatePart from nothing', () => expect(setDatePart(null, '2026-12-04', '09:30')).toBe('2026-12-04 Fri 09:30'))
  it('setDatePart null clears', () => expect(setDatePart('2026-11-27 Thu', null, null)).toBeNull())
  it('formats a range end joined to its start, as org writes it', () =>
    expect(formatOrgTimestamp({ date: '2026-11-27', time: '14:00', rest: '-15:00 +1w' })).toBe('2026-11-27 Fri 14:00-15:00 +1w'))
  it('a range round-trips through parse and format', () => {
    const s = '2026-11-27 Fri 09:00-10:00 -2d'
    expect(formatOrgTimestamp(parseOrgTimestamp(s)!)).toBe(s)
  })
  it('a warning period is not a range end', () =>
    expect(formatOrgTimestamp({ date: '2026-11-27', time: '14:00', rest: '-2d' })).toBe('2026-11-27 Fri 14:00 -2d'))
  it('setDatePart changes the date, keeping time and rest', () =>
    expect(setDatePart('2026-11-27 Fri 14:00 +1w', '2026-12-04', '14:00')).toBe('2026-12-04 Fri 14:00 +1w'))
  it('setDatePart with a new date keeps a time range', () =>
    expect(setDatePart('2026-11-27 Fri 14:00-15:00 +1w', '2026-12-04', '14:00')).toBe('2026-12-04 Fri 14:00-15:00 +1w'))
  it('setDatePart with a changed or cleared time drops the range end and keeps the repeater', () => {
    expect(setDatePart('2026-11-27 Fri 14:00-15:00 +1w', '2026-11-27', '16:00')).toBe('2026-11-27 Fri 16:00 +1w')
    expect(setDatePart('2026-11-27 Fri 14:00-15:00 +1w', '2026-11-27', null)).toBe('2026-11-27 Fri +1w')
    expect(setDatePart('2026-11-27 Fri 14:00-15:00', '2026-11-27', null)).toBe('2026-11-27 Fri')
  })
  it('setDatePart over nothing gives a bare stamp', () => expect(setDatePart(null, '2026-11-30', null)).toBe('2026-11-30 Mon'))
  it('daysBetween across DST', () => expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2))
  it('addDays', () => expect(addDays('2026-11-30', 1)).toBe('2026-12-01'))
  it('today is local', () => expect(today(new Date(2026, 10, 21, 23, 30))).toBe('2026-11-21'))

  it('todayIn gives the date in the zone, not UTC', () => {
    expect(todayIn('America/Los_Angeles', new Date('2026-11-22T03:00:00Z'))).toBe('2026-11-21')
    expect(todayIn('UTC', new Date('2026-11-22T03:00:00Z'))).toBe('2026-11-22')
  })
  it('logStamp is an inactive stamp in local time', () => {
    expect(logStamp(new Date(2026, 10, 21, 9, 5).getTime())).toBe('[2026-11-21 Sat 09:05]')
  })
  it('logStamp uses the zone when given', () => {
    expect(logStamp(Date.UTC(2026, 10, 23, 22, 2), 'America/Los_Angeles')).toBe('[2026-11-23 Mon 14:02]')
    expect(logStamp(Date.UTC(2026, 10, 23, 22, 2), 'UTC')).toBe('[2026-11-23 Mon 22:02]')
  })
})
