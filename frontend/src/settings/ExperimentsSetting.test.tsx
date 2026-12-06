import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { createExperiments, type Experiment } from '@/experiments/experiments'
import { ExperimentsSetting } from './ExperimentsSetting'

const REGISTRY = [
  { id: 'quiet-margins', title: 'Quiet margins', summary: 'Wider margins in Writing mode.', status: 'trying', data: 'none', spec: 'docs/experiments/quiet-margins.md' },
  { id: 'old', title: 'Old', summary: 'Graduated.', status: 'graduated', data: 'none', spec: 'docs/experiments/old.md' },
] as const satisfies readonly Experiment[]

afterEach(() => localStorage.clear())

describe('Settings > Experiments', () => {
  it('shows nothing on organon', () => {
    const { container } = render(<ExperimentsSetting experiments={createExperiments(REGISTRY, 'organon')} organum={false} />)
    expect(container.textContent).toBe('')
  })

  it('on organum, lists what is being tried, each with a switch', () => {
    const x = createExperiments(REGISTRY, 'organum')
    render(<ExperimentsSetting experiments={x} organum />)
    expect(screen.getByRole('heading', { name: 'Experiments' })).toBeTruthy()
    const box = screen.getByRole('checkbox', { name: /Quiet margins/ }) as HTMLInputElement
    expect(box.checked).toBe(true)
    expect(screen.getByText('Wider margins in Writing mode.')).toBeTruthy()
    expect(screen.queryByRole('checkbox', { name: /Old/ })).toBeNull()
    fireEvent.click(box)
    expect(x.isOn('quiet-margins')).toBe(false)
    expect(box.checked).toBe(false)
  })

  it('on organum with nothing being tried, says so', () => {
    render(<ExperimentsSetting experiments={createExperiments([], 'organum')} organum />)
    expect(screen.getByText(/Nothing is being tried right now/)).toBeTruthy()
  })
})
