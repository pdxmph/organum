import { useState } from 'react'
import { DEFAULT_LEADER, eventKey, leaderProblem } from '@/editor/emacs'
import { leaderNotation, setLeader, useLeader } from '@/editor/emacsMode'

/**
 * Settings > Keys, Doom: the leader (issue #27). Focus the field and press a chord; it becomes the
 * leader if it has Ctrl or Option and starts no Emacs binding, else the field says why. Escape (or
 * Tab) leaves the field without a change.
 */
export function LeaderField() {
  const leader = useLeader()
  const [problem, setProblem] = useState<string | null>(null)
  const [listening, setListening] = useState(false)
  const isDefault = leaderNotation(leader) === leaderNotation(DEFAULT_LEADER)
  return (
    <span className="leader-field">
      <label>
        Leader{' '}
        <input
          className="leader-input"
          readOnly
          aria-label="Leader key"
          aria-describedby="leader-hint"
          value={listening ? 'Press a chord…' : leaderNotation(leader)}
          onFocus={() => setListening(true)}
          onBlur={() => {
            setListening(false)
            setProblem(null)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey) return
            e.preventDefault()
            e.stopPropagation()
            if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) return e.currentTarget.blur()
            const k = { ...eventKey(e.nativeEvent), meta: e.metaKey }
            if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return
            const why = leaderProblem(k)
            if (why) return setProblem(why)
            setLeader(k)
            setProblem(null)
            e.currentTarget.blur()
          }}
        />
      </label>{' '}
      {!isDefault && (
        <button type="button" onClick={() => setLeader(DEFAULT_LEADER)}>
          Reset
        </button>
      )}{' '}
      <span id="leader-hint" className={problem ? 'leader-problem' : undefined} role={problem ? 'alert' : undefined}>
        {problem ?? 'Click the field and press a chord with Ctrl or Option. Doom’s is M-SPC (Option-Space).'}
      </span>
    </span>
  )
}
