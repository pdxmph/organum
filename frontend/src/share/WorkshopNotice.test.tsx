import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { WorkshopNotice } from './WorkshopNotice'

afterEach(() => localStorage.clear())

describe('organum’s workshop notice', () => {
  it('shows nothing on organon', () => {
    render(<WorkshopNotice organum={false} />)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('on organum, says it is the workshop, to export now and then, and where Organon is', () => {
    render(<WorkshopNotice organum />)
    const line = screen.getByRole('status')
    expect(line.textContent).toContain('Organum is Organon’s workshop')
    expect(line.textContent).toContain('may change or go away')
    expect(line.textContent).toContain('Settings > Data')
    expect(screen.getByRole('link', { name: 'organon.puddingtime.net' }).getAttribute('href')).toBe('https://organon.puddingtime.net/')
  })

  it('shows even to someone who dismissed the old moved notice', () => {
    localStorage.setItem('organon:movedNoticeOff', '1')
    render(<WorkshopNotice organum />)
    expect(screen.getByRole('status')).toBeTruthy()
  })

  it('Dismiss hides it for good', () => {
    const { unmount } = render(<WorkshopNotice organum />)
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('status')).toBeNull()
    unmount()
    render(<WorkshopNotice organum />)
    expect(screen.queryByRole('status')).toBeNull()
  })
})
