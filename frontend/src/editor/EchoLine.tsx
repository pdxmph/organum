import { useEffect } from 'react'
import { dropPrefix, useEcho, useKeyBindings, useWhichKeyMenu } from './emacsMode'

/**
 * Emacs keys' echo area, at the bottom of the window: a pending prefix ("C-c C-x-"), "Quit" after
 * C-g, "C-c C-y is undefined". A field losing the keyboard drops a pending prefix. Above it, with
 * which-key on (Doom, or Emacs with the setting), the keys that can follow the prefix (issue #27).
 */
export function EchoLine() {
  const keys = useKeyBindings()
  const echo = useEcho()
  const menu = useWhichKeyMenu()
  const on = keys !== 'organon'
  useEffect(() => {
    if (!on) return
    document.addEventListener('focusout', dropPrefix)
    return () => document.removeEventListener('focusout', dropPrefix)
  }, [on])
  if (!on && echo === '') return null
  return (
    <>
      {menu && (
        <div className="which-key" data-testid="which-key" aria-label={`Keys after ${menu.prefix}`}>
          <div className="which-key-prefix">{menu.prefix}</div>
          <ul className="which-key-entries">
            {menu.entries.map((entry) => (
              <li key={entry.key}>
                <kbd>{entry.key}</kbd>
                <span className="which-key-arrow" aria-hidden="true">
                  →
                </span>
                <span className={entry.isGroup ? 'which-key-group' : undefined}>{entry.label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="echo-line" role="status" aria-live="polite">
        {echo}
      </div>
    </>
  )
}
