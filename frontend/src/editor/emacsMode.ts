import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useSyncExternalStore } from 'react'
import type { NavigateFunction } from 'react-router-dom'
import { parseMarkup } from '@/model/markup'
import type { Node, Priority } from '@/model/types'
import type { Store } from '@/store/store'
import { readPlainText } from './bodyText'
import { getCaretOffset } from './caret'
import { openHeading } from './editorActions'
import { writingAt } from '@/writing/mode'
import { EmacsKeymap, eventKey, previousTodo, priorityDown, priorityUp, type RowAction, type Target } from './emacs'

// --- The setting --------------------------------------------------------------------------------

export type KeyBindings = 'organon' | 'emacs'
const KEY = 'organon:keys'
let bindings: KeyBindings = read()
const listeners = new Set<() => void>()

function read(): KeyBindings {
  try {
    return localStorage.getItem(KEY) === 'emacs' ? 'emacs' : 'organon'
  } catch {
    return 'organon'
  }
}

export const emacsOn = () => bindings === 'emacs'

export function setKeyBindings(b: KeyBindings) {
  bindings = b
  try {
    if (b === 'emacs') localStorage.setItem(KEY, b)
    else localStorage.removeItem(KEY)
  } catch {
    // No storage: the setting lasts the session.
  }
  keymap.reset()
  setEcho('')
  for (const l of listeners) l()
}

/** Re-reads storage (tests). */
export function reloadKeyBindings() {
  setKeyBindings(read())
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

export const useKeyBindings = () => useSyncExternalStore(subscribe, () => bindings)

// --- The echo line ------------------------------------------------------------------------------

let echo = ''
let echoTimer: ReturnType<typeof setTimeout> | null = null

/** Shows text on the echo line; `fade` clears it after a moment (a pending prefix stays). */
function setEcho(text: string, fade = false) {
  if (echoTimer) clearTimeout(echoTimer)
  echoTimer = fade ? setTimeout(() => setEcho(''), 2500) : null
  echo = text
  for (const l of listeners) l()
}

export const useEcho = () => useSyncExternalStore(subscribe, () => echo)

/** A passing message on the echo line, in either key mode (a key that had nothing to act on). */
export const flashEcho = (text: string) => setEcho(text, true)

// --- The keymap ---------------------------------------------------------------------------------

export const keymap = new EmacsKeymap()

/** A field losing the keyboard drops a pending prefix. */
export function dropPrefix() {
  if (!keymap.isPending) return
  keymap.reset()
  setEcho('')
}

/** Keys the Emacs layer pressed itself, so it doesn't read them again. */
const synthetic = new WeakSet<Event>()

const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Fn', 'OS', 'Dead', 'Process'])

type Ctx = { store: Store; navigate: NavigateFunction; node: Node }

/**
 * A key in a row's title or body, in the capture phase, while Emacs keys are on. A binding runs and
 * the key goes no further; a prefix waits on the echo line; an unbound Option key types its
 * character (Option is Meta, so Organon's Opt chords don't apply here); anything else goes on to the
 * row as usual.
 */
export function onEmacsKeyDown(e: ReactKeyboardEvent<HTMLElement>, ctx: Ctx) {
  if (!emacsOn() || synthetic.has(e.nativeEvent) || e.nativeEvent.isComposing) return
  const el = e.target as HTMLElement
  const field = el.dataset?.field
  if (field !== 'title' && field !== 'body') return
  if (MODIFIERS.has(e.key)) return
  if (e.metaKey) {
    dropPrefix()
    return
  }
  const res = keymap.press(eventKey(e), field)
  switch (res.kind) {
    case 'passThrough':
      // Option is Meta: an unbound Option key types, and no Opt chord of Organon's sees it.
      if (e.altKey) e.stopPropagation()
      return
    case 'cancelled':
      e.preventDefault()
      e.stopPropagation()
      return setEcho('Quit', true)
    case 'pending':
      e.preventDefault()
      e.stopPropagation()
      return setEcho(res.echo)
    case 'unbound':
      e.preventDefault()
      e.stopPropagation()
      return setEcho(res.echo, true)
    case 'run':
      e.preventDefault()
      e.stopPropagation()
      setEcho('')
      return run(res.target, el, field, ctx)
  }
}

/** Presses an Organon key on el as if typed: the editable's, the row's and the app's handlers run it. */
function press(el: HTMLElement, c: { key?: string; code: string; alt?: boolean; shift?: boolean; ctrl?: boolean; meta?: boolean }): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', {
    key: c.key ?? '',
    code: c.code,
    altKey: !!c.alt,
    shiftKey: !!c.shift,
    ctrlKey: !!c.ctrl,
    metaKey: !!c.meta,
    bubbles: true,
    cancelable: true,
  })
  synthetic.add(ev)
  el.dispatchEvent(ev)
  return ev
}

type Modify = (alter: 'move' | 'extend', direction: 'forward' | 'backward', granularity: 'word' | 'line') => void
const modify: Modify = (alter, direction, granularity) => {
  const sel = document.getSelection() as (Selection & { modify?: (a: string, d: string, g: string) => void }) | null
  sel?.modify?.(alter, direction, granularity)
}

function run(target: Target, el: HTMLElement, field: 'title' | 'body', ctx: Ctx) {
  switch (target.kind) {
    case 'chord':
      return void press(el, target.chord)
    case 'line': {
      const ev = press(el, { key: target.dir === 'down' ? 'ArrowDown' : 'ArrowUp', code: target.dir === 'down' ? 'ArrowDown' : 'ArrowUp' })
      // The row declined it (not on the field's edge line): a line within the field.
      if (!ev.defaultPrevented) modify('move', target.dir === 'down' ? 'forward' : 'backward', 'line')
      return
    }
    case 'text':
      switch (target.op) {
        case 'wordForward':
          return modify('move', 'forward', 'word')
        case 'wordBackward':
          return modify('move', 'backward', 'word')
        case 'killWord':
          modify('extend', 'forward', 'word')
          return void document.execCommand('delete')
      }
      return
    case 'row':
      return void rowAction(target.action, ctx, { id: ctx.node.id, field, offset: getCaretOffset(el) }, el)
    case 'navigate':
      return ctx.navigate(target.to)
    case 'nothing':
      return
  }
}

/** The row actions org has that Organon's keys didn't. Whether it did anything. */
export function rowAction(
  action: RowAction,
  { store, navigate }: Ctx,
  here: { id: string; field: 'title' | 'body'; offset: number },
  el?: HTMLElement,
): boolean {
  const node = store.tree.nodes.get(here.id)
  if (!node) return false
  // The live caret first, so undo comes back to it.
  store.setFocus(here)
  const priority = (p: Priority | null) =>
    store.dispatch({ type: 'setTaskField', id: node.id, field: 'priority', value: p }) !== null
  const go = (id: string | undefined) => {
    if (!id) return false
    store.setFocus({ id, field: 'title', offset: 0 })
    return true
  }
  const rows = store.tree.visibleRows(store.zoomId).map((r) => r.node.id)
  const step = (list: string[], by: number) => {
    const i = list.indexOf(node.id)
    return i < 0 ? undefined : list[i + by]
  }
  switch (action) {
    case 'todoBack':
      return store.dispatch({ type: 'setTodo', id: node.id, todo: previousTodo(node.todo) }) !== null
    case 'priorityUp':
      return priority(priorityUp(node.priority))
    case 'priorityDown':
      return priority(priorityDown(node.priority))
    case 'priorityA':
      return priority('A')
    case 'priorityB':
      return priority('B')
    case 'priorityC':
      return priority('C')
    case 'priorityNone':
      return priority(null)
    case 'nextHeading':
      return go(step(rows, 1))
    case 'previousHeading':
      return go(step(rows, -1))
    case 'nextSibling':
    case 'previousSibling': {
      const sibs = store.tree.children(store.tree.effectiveParent(node.id)).map((n) => n.id)
      return go(step(sibs, action === 'nextSibling' ? 1 : -1))
    }
    case 'parent': {
      const parent = store.tree.effectiveParent(node.id)
      return go(parent !== null && rows.includes(parent) ? parent : undefined)
    }
    case 'newRowAfter':
      // The zoomed heading's own prose (Writing mode): a sibling would be outside the view, so the new
      // heading is its first child, right after the prose (issue #8).
      if (node.id === store.zoomId) {
        if (node.collapsed) store.dispatch({ type: 'setCollapsed', id: node.id, collapsed: false }, { history: false })
        return store.dispatch({ type: 'createChild', parentId: node.id, first: true }) !== null
      }
      return store.dispatch({ type: 'createSibling', afterId: node.id }) !== null
    case 'documentStart': {
      // Writing mode: the document starts with the zoomed heading's own prose.
      if (store.zoomId !== null && writingAt(store.tree, store.zoomId)) {
        store.setFocus({ id: store.zoomId, field: 'body', offset: 0 })
        return true
      }
      return go(rows[0])
    }
    case 'documentEnd': {
      const last = rows.length ? store.tree.nodes.get(rows[rows.length - 1]) : undefined
      if (!last) return false
      store.setFocus(last.body ? { id: last.id, field: 'body', offset: last.body.length } : { id: last.id, field: 'title', offset: last.title.length })
      return true
    }
    case 'widen':
      if (store.zoomId === null) return false
      navigate('/outline')
      store.setFocus({ ...here })
      return true
    case 'back':
      navigate(-1)
      return true
    case 'followLink': {
      const textHere = el ? readPlainText(el) : here.field === 'title' ? node.title : node.body
      const seg = parseMarkup(textHere).find((s) => (s.kind === 'link' || s.kind === 'headingLink') && s.start <= here.offset && here.offset <= s.end)
      if (seg?.kind === 'headingLink') return openHeading(store, navigate, seg.id)
      if (seg?.kind === 'link' && seg.href) {
        window.open(seg.href, '_blank', 'noopener')
        return true
      }
      return false
    }
  }
}
