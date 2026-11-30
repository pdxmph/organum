import type { Todo } from '@/model/types'

type Props = {
  todo: Todo | null
  onCycle: () => void
  /** A secondary click (desktop): opens the task picker instead of the browser's menu. */
  onMenu?: () => void
  /** Shown in place of the state; a chip with a label renders even when the state is null. */
  label?: string
}

/** The TODO-state chip: a press cycles the state. Renders nothing for prose (no state, no label). */
export function StateChip({ todo, onCycle, onMenu, label }: Props) {
  if (todo === null && label === undefined) return null
  const text = label ?? todo!
  const className = todo ? `chip chip--${todo.toLowerCase()}` : 'chip'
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
