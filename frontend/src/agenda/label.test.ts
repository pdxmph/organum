import { describe, expect, it } from 'vitest'
import { agendaLabel } from './label'

describe('agendaLabel', () => {
  it('puts the model note into words', () => {
    expect(agendaLabel('SCHEDULED')).toBeNull()
    expect(agendaLabel('SCHEDULED · 14:00')).toBe('14:00')
    expect(agendaLabel('DEADLINE')).toBe('Deadline')
    expect(agendaLabel('DEADLINE · 09:30')).toBe('Deadline · 09:30')
    expect(agendaLabel('SCHEDULED · 2d overdue')).toBe('Scheduled 2 days ago')
    expect(agendaLabel('DEADLINE · 1d overdue')).toBe('Due 1 day ago')
  })

  it('leaves anything else as it is', () => {
    expect(agendaLabel(null)).toBeNull()
    expect(agendaLabel('Admin Work')).toBe('Admin Work')
  })
})
