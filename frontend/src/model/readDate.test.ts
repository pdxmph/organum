import { describe, expect, it } from 'vitest'
import { readDate } from './readDate'

// 2026-12-03 is a Thursday. Every case here is also in fixtures/readdate (npm run fixtures).
const TODAY = '2026-12-03'
const d = (date: string, time: string | null = null) => ({ date, time })

describe('readDate', () => {
  it.each<[string, ReturnType<typeof d> | null]>([
    ['today', d('2026-12-03')],
    ['tod', d('2026-12-03')],
    ['.', d('2026-12-03')],
    ['+0', d('2026-12-03')],
    ['tom', d('2026-12-04')],
    ['Tomorrow', d('2026-12-04')],
    ['yesterday', d('2026-12-02')],
    ['+3d', d('2026-12-06')],
    ['+3', d('2026-12-06')],
    ['+2w', d('2026-12-17')],
    ['-1d', d('2026-12-02')],
    ['+1m', d('2027-01-03')],
    ['+1y', d('2027-12-03')],
    ['fri', d('2026-12-04')],
    ['thu', d('2026-12-03')],
    ['Monday', d('2026-12-07')],
    ['+1thu', d('2026-12-10')],
    ['+2tue', d('2026-12-15')],
    ['-wed', d('2026-12-02')],
    ['-1thu', d('2026-11-26')],
    ['15', d('2026-12-15')],
    ['3', d('2026-12-03')],
    ['2', d('2027-01-02')],
    ['12-15', d('2026-12-15')],
    ['1-5', d('2027-01-05')],
    ['12/15', d('2026-12-15')],
    ['2/5', d('2027-02-05')],
    ['2026-12-15', d('2026-12-15')],
    ['2025-01-01', d('2025-01-01')],
    ['2026-12-15 Tue', d('2026-12-15')],
    ['dec 15', d('2026-12-15')],
    ['15 Dec', d('2026-12-15')],
    ['jan 5', d('2027-01-05')],
    ['september 15 2028', d('2028-09-15')],
    ['dec 3', d('2026-12-03')],
    ['fri 2pm', d('2026-12-04', '14:00')],
    ['tom 9:30', d('2026-12-04', '09:30')],
    ['2026-12-15 14:00', d('2026-12-15', '14:00')],
    ['14:00', d('2026-12-03', '14:00')],
    ['12pm', d('2026-12-03', '12:00')],
    ['12am', d('2026-12-03', '00:00')],
    ['9 am', d('2026-12-03', '09:00')],
    ['3:15pm', d('2026-12-03', '15:15')],
    ['', null],
    ['   ', null],
    ['someday', null],
    ['2026-13-40', null],
    ['2/30', null],
    ['25:00', null],
    ['13pm', null],
    ['fri mon', null],
    ['+3x', null],
  ])('%j', (input, out) => {
    expect(readDate(input, TODAY)).toEqual(out)
  })

  it('keeps a month step inside the month (Jan 31 + 1m is Feb 28)', () => {
    expect(readDate('+1m', '2027-01-31')).toEqual(d('2027-02-28'))
  })

  it('finds the next month that has the day', () => {
    expect(readDate('31', '2027-02-05')).toEqual(d('2027-03-31'))
  })
})
