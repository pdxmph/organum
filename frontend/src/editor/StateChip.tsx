import { DEFAULT_TODO_STATES, isDone, todoStates, type TodoStates } from '@/model/todoStates'
import type { Todo } from '@/model/types'

/**
 * A state's chip classes (issue #39): the five built-in states keep their own colours while they keep their
 * meta-state; any other state takes TODO's chip when active and DONE's (`chip--closed`) when closed.
 */
export function chipClass(todo: Todo | null, states: TodoStates = todoStates()): string {
  if (todo === null) return 'chip'
  const done = isDone(todo, states)
  const builtIn = (done ? DEFAULT_TODO_STATES.closed : DEFAULT_TODO_STATES.active).includes(todo)
  return ['chip', builtIn && `chip--${todo.toLowerCase()}`, done && 'chip--closed'].filter(Boolean).join(' ')
}

type Props = {
  todo: Todo | null
  onCycle: () => void
  /** A secondary click (desktop): opens the task picker instead of the browser's menu. */
  onMenu?: () => void
  /** Shown in place of the state; a chip with a label renders even when the state is null. */
  label?: string
  /** Org look (issue #89): the bare keyword, no pill (index.css .chip--org). */
  org?: boolean
}

/** The TODO-state chip: a press cycles the state. Renders nothing for prose (no state, no label). */
export function StateChip({ todo, onCycle, onMenu, label, org = false }: Props) {
  if (todo === null && label === undefined) return null
  const text = label ?? todo!
  const className = org ? `${chipClass(todo)} chip--org` : chipClass(todo)
  return (
    <button
      type="button"
      className={className}
      aria-label={`State: ${text}. Cycle`}
      // A press must not take focus from the row: the caret (and the keyboard) stay, as with the toolbar.
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onCycle}
      onContextMenu={
        onMenu &&
        ((e) => {
          e.preventDefault()
          onMenu()
        })
      }
    >
      {text}
    </button>
  )
}
