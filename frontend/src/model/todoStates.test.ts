import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_TODO_STATES,
  asTodoStates,
  cycleState,
  cycleStateBack,
  formatTodoLine,
  isActive,
  isDone,
  keywordProblem,
  mergeStates,
  normalizeKeyword,
  parseTodoLine,
  setTodoStates,
  stepState,
  todoStatesFromLines,
  todoStatesProblem,
} from './todoStates'

const custom = { active: ['TODO', 'DELEGATED'], closed: ['DONE', 'WONTDO'] }

afterEach(() => setTodoStates())

describe('validation', () => {
  it('accepts the defaults and a custom set', () => {
    expect(todoStatesProblem(DEFAULT_TODO_STATES)).toBeNull()
    expect(todoStatesProblem(custom)).toBeNull()
  })
  it('refuses empty lists, duplicates, bad words and extra fields', () => {
    expect(todoStatesProblem({ active: [], closed: ['DONE'] })).toMatch(/at least one/)
    expect(todoStatesProblem({ active: ['DONE'], closed: ['DONE'] })).toMatch(/twice/)
    expect(todoStatesProblem({ active: ['to do'], closed: ['DONE'] })).toMatch(/bad keyword/)
    expect(todoStatesProblem({ active: ['todo'], closed: ['DONE'] })).toMatch(/bad keyword/)
    expect(todoStatesProblem({ active: ['TODO'], closed: ['DONE'], x: 1 })).toMatch(/unknown/)
    expect(todoStatesProblem(null)).toMatch(/object/)
    expect(asTodoStates({ active: 'TODO', closed: [] })).toBeNull()
  })
  it('names what is wrong with a typed word', () => {
    expect(normalizeKeyword('  delegated ')).toBe('DELEGATED')
    expect(keywordProblem('DELEGATED', DEFAULT_TODO_STATES)).toBeNull()
    expect(keywordProblem('WAITING', DEFAULT_TODO_STATES)).toMatch(/already/)
    expect(keywordProblem('ON HOLD', DEFAULT_TODO_STATES)).toMatch(/One word/)
    expect(keywordProblem('', DEFAULT_TODO_STATES)).toMatch(/Type/)
    expect(keywordProblem('1ST', DEFAULT_TODO_STATES)).toMatch(/starting with a letter/)
  })
})

describe('meta-state', () => {
  it('closed states are done; everything else non-null is active', () => {
    setTodoStates(custom)
    expect(isDone('WONTDO')).toBe(true)
    expect(isActive('WONTDO')).toBe(false)
    expect(isActive('DELEGATED')).toBe(true)
    // CANCELLED is no longer in the list: it stays visible as active.
    expect(isActive('CANCELLED')).toBe(true)
    expect(isDone('CANCELLED')).toBe(false)
    expect(isActive(null)).toBe(false)
  })
})

describe('cycles', () => {
  it('quick cycle uses the first active and first closed', () => {
    const s = { active: ['NEXT', 'TODO'], closed: ['WONTDO', 'DONE'] }
    expect(cycleState(null, s)).toBe('NEXT')
    expect(cycleState('NEXT', s)).toBe('WONTDO')
    expect(cycleState('WONTDO', s)).toBeNull()
    expect(cycleState('TODO', s)).toBeNull()
    expect(cycleStateBack(null, s)).toBe('WONTDO')
    expect(cycleStateBack('WONTDO', s)).toBe('NEXT')
    expect(cycleStateBack('NEXT', s)).toBeNull()
    expect(cycleStateBack('DONE', s)).toBe('NEXT')
  })
  it('the defaults keep the old cycle', () => {
    expect(cycleState(null)).toBe('TODO')
    expect(cycleState('TODO')).toBe('DONE')
    expect(cycleState('DONE')).toBeNull()
  })
  it('steps through every state and wraps', () => {
    expect(stepState(null, 1, custom)).toBe('TODO')
    expect(stepState('DELEGATED', 1, custom)).toBe('DONE')
    expect(stepState('WONTDO', 1, custom)).toBeNull()
    expect(stepState(null, -1, custom)).toBe('WONTDO')
    expect(stepState('GONE', 1, custom)).toBeNull()
  })
})

describe('#+TODO lines', () => {
  it('parses org keyword lines', () => {
    expect(parseTodoLine('#+TODO: TODO NEXT | DONE')).toEqual({ active: ['TODO', 'NEXT'], closed: ['DONE'] })
    expect(parseTodoLine('#+todo: TODO(t) WAIT(w@/!) | DONE(d!) CANCELED(c@)')).toEqual({
      active: ['TODO', 'WAIT'],
      closed: ['DONE', 'CANCELED'],
    })
    expect(parseTodoLine('#+SEQ_TODO: A B C')).toEqual({ active: ['A', 'B'], closed: ['C'] })
    expect(parseTodoLine('#+TITLE: x')).toBeNull()
  })
  it('merges several lines', () => {
    expect(todoStatesFromLines(['#+TODO: TODO | DONE', '#+TYP_TODO: MIKE | DONE GONE', '* x'])).toEqual({
      active: ['TODO', 'MIKE'],
      closed: ['DONE', 'GONE'],
    })
    expect(todoStatesFromLines(['* x'])).toBeNull()
  })
  it('formats and round-trips', () => {
    const line = formatTodoLine(DEFAULT_TODO_STATES)
    expect(line).toBe('#+TODO: TODO NEXT WAITING | DONE CANCELLED')
    expect(parseTodoLine(line)).toEqual(DEFAULT_TODO_STATES)
  })
  it('mergeStates adds only what is missing', () => {
    const r = mergeStates(DEFAULT_TODO_STATES, { active: ['TODO', 'DELEGATED'], closed: ['DONE', 'WONTDO'] })
    expect(r.added).toEqual(['DELEGATED', 'WONTDO'])
    expect(r.states).toEqual({ active: ['TODO', 'NEXT', 'WAITING', 'DELEGATED'], closed: ['DONE', 'CANCELLED', 'WONTDO'] })
  })
})
