/**
 * The TODO keywords (issue #39): org's `#+TODO: TODO NEXT WAITING | DONE CANCELLED`. Active states are open work;
 * closed states are finished (struck through, stamped CLOSED, out of the Agenda and Open). The set is one synced
 * setting, `todo_states`; the server imports this file to validate it.
 *
 * The app reads the current set through a module-level registry (`setTodoStates` / `todoStates`) rather than threading
 * it through every view: the store sets it at boot and whenever a new set arrives, then notifies.
 */

export type TodoStates = { readonly active: readonly string[]; readonly closed: readonly string[] }

export const DEFAULT_TODO_STATES: TodoStates = Object.freeze({
  active: Object.freeze(['TODO', 'NEXT', 'WAITING']),
  closed: Object.freeze(['DONE', 'CANCELLED']),
})

/** The setting's key on the wire and in the local meta store. */
export const TODO_STATES_KEY = 'todo_states'

export const MAX_KEYWORD_LENGTH = 24
export const MAX_STATES_PER_LIST = 12

const KEYWORD = /^[A-Z][A-Z0-9_-]*$/

/** What a typed word becomes: trimmed and uppercased. */
export const normalizeKeyword = (word: string) => word.trim().toUpperCase()

/** Why `word` can't be a keyword in `states`, or null when it can (after normalizeKeyword). */
export function keywordProblem(word: string, states: TodoStates): string | null {
  if (word === '') return 'Type a word.'
  if (word.length > MAX_KEYWORD_LENGTH) return `At most ${MAX_KEYWORD_LENGTH} characters.`
  if (!KEYWORD.test(word)) return 'One word: letters, digits, - or _, starting with a letter.'
  if (states.active.includes(word) || states.closed.includes(word)) return `${word} is already a state.`
  return null
}

/** Why `value` isn't a valid set of states, or null when it is. */
export function todoStatesProblem(value: unknown): string | null {
  if (typeof value !== 'object' || value === null) return 'todo_states must be an object'
  const { active, closed } = value as Record<string, unknown>
  const seen = new Set<string>()
  for (const [name, list] of [['active', active], ['closed', closed]] as const) {
    if (!Array.isArray(list)) return `todo_states.${name} must be an array`
    if (list.length < 1) return `todo_states.${name} needs at least one state`
    if (list.length > MAX_STATES_PER_LIST) return `todo_states.${name} holds at most ${MAX_STATES_PER_LIST} states`
    for (const w of list) {
      if (typeof w !== 'string' || !KEYWORD.test(w) || w.length > MAX_KEYWORD_LENGTH) return `bad keyword ${JSON.stringify(w)}`
      if (seen.has(w)) return `${w} appears twice`
      seen.add(w)
    }
  }
  const extra = Object.keys(value).filter((k) => k !== 'active' && k !== 'closed')
  if (extra.length > 0) return `unknown todo_states field ${extra[0]}`
  return null
}

/** `value` as a TodoStates when valid, else null. */
export function asTodoStates(value: unknown): TodoStates | null {
  if (todoStatesProblem(value) !== null) return null
  const v = value as TodoStates
  return { active: [...v.active], closed: [...v.closed] }
}

export const sameStates = (a: TodoStates, b: TodoStates) =>
  a.active.join(' ') === b.active.join(' ') && a.closed.join(' ') === b.closed.join(' ')

/** Every state in picker order: active, then closed. */
export const allStates = (s: TodoStates): string[] => [...s.active, ...s.closed]

// --- The registry ----------------------------------------------------------------------------------

let current: TodoStates = DEFAULT_TODO_STATES

/** The states the app uses now. */
export const todoStates = (): TodoStates => current

/** Sets the states the app uses (the store calls this; tests may too, and reset with no argument). */
export function setTodoStates(s: TodoStates = DEFAULT_TODO_STATES) {
  current = s
}

/** Closed: finished. */
export function isDone(todo: string | null, s: TodoStates = current): boolean {
  return todo !== null && s.closed.includes(todo)
}

/** Active: any state that isn't closed, including one since removed from the list, so the task stays in view. */
export function isActive(todo: string | null, s: TodoStates = current): boolean {
  return todo !== null && !s.closed.includes(todo)
}

/** The quick cycle (Opt+T, the chip): none → first active → first closed → none; any other state → none. */
export function cycleState(todo: string | null, s: TodoStates = current): string | null {
  if (todo === null) return s.active[0]
  if (todo === s.active[0]) return s.closed[0]
  return null
}

/** The quick cycle backwards: none → first closed → first active → none; any other state → first active. */
export function cycleStateBack(todo: string | null, s: TodoStates = current): string | null {
  if (todo === null) return s.closed[0]
  if (todo === s.closed[0]) return s.active[0]
  if (todo === s.active[0]) return null
  return s.active[0]
}

/** Org's S-<right>: none → every state in order → none. A state not in the list goes to none. */
export function stepState(todo: string | null, dir: 1 | -1, s: TodoStates = current): string | null {
  const seq: Array<string | null> = [null, ...allStates(s)]
  const i = seq.indexOf(todo)
  if (i < 0) return null
  return seq[(i + dir + seq.length) % seq.length]
}

// --- Org's #+TODO lines ----------------------------------------------------------------------------

const TODO_LINE = /^#\+(?:SEQ_|TYP_)?TODO:[ \t]*(.*)$/i

/**
 * The states one `#+TODO:` line names, or null when the line isn't one. Fast-select keys (`WAIT(w@/!)`) are
 * dropped; with no `|` the last word is closed, as in org. Words that can't be keywords are skipped.
 */
export function parseTodoLine(line: string): TodoStates | null {
  const m = TODO_LINE.exec(line.trim())
  if (!m) return null
  const words = m[1].split(/[ \t]+/).filter(Boolean)
  const clean = (w: string) => w.replace(/\(.*\)$/, '')
  const bar = words.indexOf('|')
  let active: string[]
  let closed: string[]
  if (bar >= 0) {
    active = words.slice(0, bar).map(clean)
    closed = words.slice(bar + 1).map(clean)
  } else {
    const all = words.map(clean)
    active = all.slice(0, -1)
    closed = all.slice(-1)
  }
  const ok = (w: string) => KEYWORD.test(w) && w.length <= MAX_KEYWORD_LENGTH
  return { active: active.filter(ok), closed: closed.filter(ok) }
}

/** Every `#+TODO:` line in `lines` merged in order (org takes the union of its sequences), or null when none. */
export function todoStatesFromLines(lines: readonly string[]): TodoStates | null {
  let found = false
  const active: string[] = []
  const closed: string[] = []
  for (const line of lines) {
    const s = parseTodoLine(line)
    if (!s) continue
    found = true
    for (const w of s.active) if (!active.includes(w) && !closed.includes(w)) active.push(w)
    for (const w of s.closed) if (!active.includes(w) && !closed.includes(w)) closed.push(w)
  }
  return found ? { active, closed } : null
}

/** The `#+TODO:` line for a set of states. */
export const formatTodoLine = (s: TodoStates) => `#+TODO: ${s.active.join(' ')} | ${s.closed.join(' ')}`

/**
 * `base` with the states `extra` names that it lacks, each added to the end of its own list (capped at the list
 * limit). Returns the merged set and the words added.
 */
export function mergeStates(base: TodoStates, extra: TodoStates): { states: TodoStates; added: string[] } {
  const active = [...base.active]
  const closed = [...base.closed]
  const added: string[] = []
  const has = (w: string) => active.includes(w) || closed.includes(w)
  for (const w of extra.active) if (!has(w) && active.length < MAX_STATES_PER_LIST) (active.push(w), added.push(w))
  for (const w of extra.closed) if (!has(w) && closed.length < MAX_STATES_PER_LIST) (closed.push(w), added.push(w))
  return { states: { active, closed }, added }
}

/**
 * The state picker's fast keys (issue #72), after org's fast selection: each
 * state takes the first letter of its name no earlier state has, else a
 * digit 1-9, else none (''). Space is None's, so it is never given out.
 */
export function fastKeys(states: readonly string[]): string[] {
  const used = new Set<string>()
  return states.map((s) => {
    const letter = [...s.toLowerCase()].find((c) => /[a-z]/.test(c) && !used.has(c))
    const key = letter ?? [...'123456789'].find((c) => !used.has(c)) ?? ''
    if (key) used.add(key)
    return key
  })
}
