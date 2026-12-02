import { useState, type FormEvent } from 'react'
import { chipClass } from '@/editor/StateChip'
import {
  DEFAULT_TODO_STATES,
  MAX_STATES_PER_LIST,
  keywordProblem,
  normalizeKeyword,
  sameStates,
  type TodoStates,
} from '@/model/todoStates'
import type { Tree } from '@/model/tree'
import { currentBackend } from '@/store/backend'
import { useStore, useStoreContext } from '@/store/useStore'

type ListName = 'active' | 'closed'

const LISTS: { name: ListName; title: string; about: string }[] = [
  { name: 'active', title: 'Active', about: 'Open work: shown on the Agenda and in Open tasks.' },
  { name: 'closed', title: 'Closed', about: 'Finished: struck through, stamped CLOSED, out of the Agenda and Open tasks.' },
]

/** How many live nodes carry each of `words`. */
function usage(tree: Tree, words: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const n of tree.nodes.values()) {
    if (n.deleted_at !== null || n.todo === null || !words.includes(n.todo)) continue
    counts.set(n.todo, (counts.get(n.todo) ?? 0) + 1)
  }
  return counts
}

const tasks = (n: number) => (n === 1 ? '1 task is' : `${n} tasks are`)

/**
 * Settings > States (issue #39): the TODO keywords as two lists, active and closed, each word a chip with ×, an add
 * field under each list, and arrows for the order (the picker's, and org's). Removing a state tasks still carry is
 * refused, so nothing is orphaned.
 */
export function StatesSettings() {
  const store = useStoreContext()
  const states = useStore(store, (s) => s.todoStates)
  const [message, setMessage] = useState('')

  const commit = (next: TodoStates, done: string) => {
    const problem = store.setStates(next)
    setMessage(problem ?? done)
  }

  /** Why the words can't go (tasks carry them), or null. */
  const inUse = (words: readonly string[]): string | null => {
    const counts = usage(store.tree, words)
    if (counts.size === 0) return null
    const [word, n] = [...counts.entries()][0]
    return `${tasks(n)} ${word}. Give ${n === 1 ? 'it' : 'them'} another state first.`
  }

  const remove = (list: ListName, word: string) => {
    if (states[list].length === 1) return setMessage(`Keep at least one ${list} state.`)
    const busy = inUse([word])
    if (busy) return setMessage(busy)
    commit({ ...states, [list]: states[list].filter((w) => w !== word) }, `Removed ${word}.`)
  }

  const move = (list: ListName, i: number, by: -1 | 1) => {
    const words = [...states[list]]
    const j = i + by
    if (j < 0 || j >= words.length) return
    ;[words[i], words[j]] = [words[j], words[i]]
    commit({ ...states, [list]: words }, `Moved ${words[j]} ${by < 0 ? 'earlier' : 'later'}.`)
  }

  const switchList = (list: ListName, word: string) => {
    const other: ListName = list === 'active' ? 'closed' : 'active'
    if (states[list].length === 1) return setMessage(`Keep at least one ${list} state.`)
    if (states[other].length >= MAX_STATES_PER_LIST) return setMessage(`At most ${MAX_STATES_PER_LIST} ${other} states.`)
    commit(
      { ...states, [list]: states[list].filter((w) => w !== word), [other]: [...states[other], word] } as TodoStates,
      `${word} is ${other} now.`,
    )
  }

  const add = (list: ListName, typed: string): boolean => {
    const word = normalizeKeyword(typed)
    const problem = keywordProblem(word, states)
    if (problem) {
      setMessage(problem)
      return false
    }
    if (states[list].length >= MAX_STATES_PER_LIST) {
      setMessage(`At most ${MAX_STATES_PER_LIST} ${list} states.`)
      return false
    }
    commit({ ...states, [list]: [...states[list], word] }, `Added ${word}.`)
    return true
  }

  const reset = () => {
    const gone = [...states.active, ...states.closed].filter(
      (w) => !DEFAULT_TODO_STATES.active.includes(w) && !DEFAULT_TODO_STATES.closed.includes(w),
    )
    const busy = inUse(gone)
    if (busy) return setMessage(busy)
    commit(DEFAULT_TODO_STATES, 'Back to TODO, NEXT, WAITING | DONE, CANCELLED.')
  }

  return (
    <section className="help-setting states-setting" aria-labelledby="states-title">
      <h2 id="states-title">States</h2>
      <p>
        The TODO keywords, in the order the picker and <kbd>S-&lt;right&gt;</kbd> step through them. The first active
        and first closed states are the ones the quick cycle uses.{' '}
        {currentBackend() === 'server' ? 'They sync to your other devices.' : 'They are kept in this browser, with the outline.'}
      </p>
      {LISTS.map(({ name, title, about }) => (
        <StateList
          key={name}
          name={name}
          title={title}
          about={about}
          words={states[name]}
          states={states}
          onRemove={(w) => remove(name, w)}
          onMove={(i, by) => move(name, i, by)}
          onSwitch={(w) => switchList(name, w)}
          onAdd={(w) => add(name, w)}
        />
      ))}
      <p className="states-footer">
        <button type="button" onClick={reset} disabled={sameStates(states, DEFAULT_TODO_STATES)}>
          Reset states
        </button>{' '}
        <span className="states-message" aria-live="polite">
          {message}
        </span>
      </p>
    </section>
  )
}

type ListProps = {
  name: ListName
  title: string
  about: string
  words: readonly string[]
  states: TodoStates
  onRemove: (word: string) => void
  onMove: (i: number, by: -1 | 1) => void
  onSwitch: (word: string) => void
  onAdd: (word: string) => boolean
}

function StateList({ name, title, about, words, states, onRemove, onMove, onSwitch, onAdd }: ListProps) {
  const [draft, setDraft] = useState('')
  const other = name === 'active' ? 'closed' : 'active'
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (onAdd(draft)) setDraft('')
  }
  return (
    <div className="states-list" role="group" aria-labelledby={`states-${name}`}>
      <h3 id={`states-${name}`}>{title}</h3>
      <p className="help-note">{about}</p>
      <ul>
        {words.map((w, i) => (
          <li key={w} className="states-item">
            <span className={chipClass(w, states)}>{w}</span>
            <button type="button" className="states-icon" aria-label={`Move ${w} earlier`} disabled={i === 0} onClick={() => onMove(i, -1)}>
              ↑
            </button>
            <button
              type="button"
              className="states-icon"
              aria-label={`Move ${w} later`}
              disabled={i === words.length - 1}
              onClick={() => onMove(i, 1)}
            >
              ↓
            </button>
            <button type="button" className="states-switch" aria-label={`Make ${w} ${other}`} onClick={() => onSwitch(w)}>
              {other === 'closed' ? 'Make closed' : 'Make active'}
            </button>
            <button type="button" className="states-icon states-remove" aria-label={`Remove ${w}`} onClick={() => onRemove(w)}>
              ×
            </button>
          </li>
        ))}
      </ul>
      <form className="states-add" onSubmit={submit}>
        <input
          type="text"
          aria-label={`New ${name} state`}
          placeholder={name === 'active' ? 'e.g. DELEGATED' : 'e.g. WONTDO'}
          value={draft}
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          maxLength={24}
          onChange={(e) => setDraft(e.target.value.toUpperCase().replace(/\s/g, ''))}
        />
        <button type="submit">Add</button>
      </form>
    </div>
  )
}
