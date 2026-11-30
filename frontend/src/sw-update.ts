type Listener = () => void

const listeners = new Set<Listener>()

/** Called when a new service worker has taken control and the page is about to reload. */
export function onUpdateReady(cb: Listener): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

function isEditing(): boolean {
  const el = document.activeElement
  if (!(el instanceof HTMLElement)) return false
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return true
  return el.isContentEditable || el.closest('[contenteditable]:not([contenteditable="false"])') !== null
}

/** Reload once, but never while someone is editing; flush buffered edits to IndexedDB first. */
function reloadWhenIdle(flush: () => Promise<void>, reload: () => void): void {
  let done = false
  let busy = false
  const hidden = () => document.visibilityState === 'hidden'
  // While the page is hidden nobody is typing, so a focused field does not hold the reload back.
  const blocked = () => isEditing() && !hidden()
  const attempt = async () => {
    if (done || busy || blocked()) return
    busy = true
    try {
      await flush()
      // Typing may have resumed during the flush; reloading now would drop those keystrokes.
      if (blocked()) return
      done = true
      clearInterval(timer)
      document.removeEventListener('focusout', onFocusOut)
      document.removeEventListener('visibilitychange', onVisibility)
      reload()
    } finally {
      busy = false
    }
  }
  // focusout fires while activeElement is still body; let the new focus target settle first.
  const onFocusOut = () => void setTimeout(() => void attempt(), 0)
  // Leaving the app (home screen, app switcher) is a good moment: nobody sees the reload.
  const onVisibility = () => {
    if (hidden()) void attempt()
  }
  const timer = setInterval(() => void attempt(), 1000)
  document.addEventListener('focusout', onFocusOut)
  document.addEventListener('visibilitychange', onVisibility)
  void attempt()
}

export function registerServiceWorker(flush: () => Promise<void>, reload: () => void = () => location.reload()): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  // The first install also fires controllerchange (clients.claim); only a later change is an update.
  let hadController = navigator.serviceWorker.controller !== null
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true
      return
    }
    if (reloading) return
    reloading = true
    listeners.forEach((cb) => cb())
    reloadWhenIdle(flush, reload)
  })
  navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('service worker registration failed', err))
}
