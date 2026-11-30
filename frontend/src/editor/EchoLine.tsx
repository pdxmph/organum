import { useEffect } from 'react'
import { dropPrefix, useEcho, useKeyBindings } from './emacsMode'

/**
 * Emacs keys' echo area, at the bottom of the window: a pending prefix ("C-c C-x-"), "Quit" after
 * C-g, "C-c C-y is undefined". A field losing the keyboard drops a pending prefix.
 */
export function EchoLine() {
  const keys = useKeyBindings()
  const echo = useEcho()
  useEffect(() => {
    if (keys !== 'emacs') return
    document.addEventListener('focusout', dropPrefix)
    return () => document.removeEventListener('focusout', dropPrefix)
  }, [keys])
  if (keys !== 'emacs' && echo === '') return null
  return (
    <div className="echo-line" role="status" aria-live="polite">
      {echo}
    </div>
  )
}
