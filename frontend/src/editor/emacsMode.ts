import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useSyncExternalStore } from 'react'
import type { NavigateFunction } from 'react-router-dom'
import { parseMarkup } from '@/model/markup'
import type { Node, Priority } from '@/model/types'
import type { Store } from '@/store/store'
import { readPlainText } from './bodyText'
import { caretInTable } from './tableCaret'
import { getCaretOffset } from './caret'
import { archive, openHeading } from './editorActions'
import { writingAt } from '@/writing/mode'
import {
  DEFAULT_LEADER,
  EmacsKeymap,
  emacsNotation,
  eventKey,
  leaderProblem,
  onPage,
  nextTodo,
  previousTodo,
  priorityDown,
  priorityUp,
  type EKey,
  type Field,
  type Resolution,
  type RowAction,
  type Target,
  type WhichKeyEntry,
} from './emacs'

// --- The setting --------------------------------------------------------------------------------

/** Organon's Opt chords; Emacs (org-mode); Doom: Emacs plus a leader key and its which-key menu (issue #27). */
export type KeyBindings = 'organon' | 'emacs' | 'doom'
const KEY = 'organon:keys'
const WHICH_KEY = 'organon:emacsWhichKey'
const LEADER_KEY = 'organon:doomLeader'
const listeners = new Set<() => void>()

function get(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function put(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // No storage: the setting lasts the session.
  }
}

const readBindings = (): KeyBindings => {
  const v = get(KEY)
  return v === 'emacs' || v === 'doom' ? v : 'organon'
}

function readLeader(): EKey {
  try {
    const k = JSON.parse(get(LEADER_KEY) ?? 'null') as EKey | null
    if (k && typeof k.key === 'string' && leaderProblem(k) === null) return { key: k.key, ctrl: !!k.ctrl, alt: !!k.alt, shift: !!k.shift }
  } catch {
    // A bad value: the default.
  }
  return DEFAULT_LEADER
}

let bindings: KeyBindings = readBindings()
let whichKey = get(WHICH_KEY) === '1'
let leader: EKey = readLeader()

/** Org-mode's keys in rows: Emacs or Doom. */
export const emacsOn = () => bindings !== 'organon'

/** Whether a prefix shows the which-key menu: always in Doom, in Emacs when Settings says so. */
export const whichKeyOn = () => bindings === 'doom' || (bindings === 'emacs' && whichKey)

function rebuild() {
  keymap.use(bindings === 'doom' ? EmacsKeymap.doom(leader) : EmacsKeymap.emacs(whichKey))
  setEcho('')
}

export function setKeyBindings(b: KeyBindings) {
  bindings = b
  put(KEY, b === 'organon' ? null : b)
  rebuild()
}

/** Settings > Keys, Emacs: show the keys that can follow a prefix. */
export function setWhichKey(on: boolean) {
  whichKey = on
  put(WHICH_KEY, on ? '1' : null)
  rebuild()
}

/** Settings > Keys, Doom: the leader. The caller checks it with leaderProblem first; a bad one is refused. */
export function setLeader(k: EKey): boolean {
  if (leaderProblem(k) !== null) return false
  leader = { key: normalizedKey(k.key), ctrl: !!k.ctrl, alt: !!k.alt, shift: !!k.shift }
  const isDefault = emacsNotation([leader]) === emacsNotation([DEFAULT_LEADER])
  put(LEADER_KEY, isDefault ? null : JSON.stringify(leader))
  rebuild()
  return true
}

export const getLeader = () => leader

const normalizedKey = (key: string) => (key.length === 1 ? key.toLowerCase() : key)

/** Re-reads storage (tests). */
export function reloadKeyBindings() {
  bindings = readBindings()
  whichKey = get(WHICH_KEY) === '1'
  leader = readLeader()
  rebuild()
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

export const useKeyBindings = () => useSyncExternalStore(subscribe, () => bindings)
export const useWhichKeySetting = () => useSyncExternalStore(subscribe, () => whichKey)
export const useLeader = () => useSyncExternalStore(subscribe, () => leader)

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

/** What the echo line shows now (tests). */
export const echoText = () => echo

/** The undo key in the key mode in use, for messages: ⌘Z, or C-/ in Emacs and Doom. */
export const undoKeyLabel = () => (bindings === 'organon' ? '⌘Z' : 'C-/')

/** A passing message on the echo line, in either key mode (a key that had nothing to act on). */
export const flashEcho = (text: string) => setEcho(text, true)

// --- The keymap ---------------------------------------------------------------------------------

export const keymap = bindings === 'doom' ? EmacsKeymap.doom(leader) : EmacsKeymap.emacs(whichKey)

/** A field losing the keyboard drops a pending prefix. */
export function dropPrefix() {
  if (!keymap.isPending) return
  keymap.reset()
  setEcho('')
  setMenu(null)
}

// --- The which-key menu -------------------------------------------------------------------------

/** The which-key panel: the prefix so far ("C-c-") and what can follow it. */
export type WhichKeyMenu = { prefix: string; entries: WhichKeyEntry[] }

/** How long a prefix waits before the menu opens (Doom's which-key-idle-delay). */
export const MENU_DELAY_MS = 300

let menu: WhichKeyMenu | null = null
let menuTimer: ReturnType<typeof setTimeout> | null = null

function setMenu(m: WhichKeyMenu | null) {
  if (menuTimer) clearTimeout(menuTimer)
  menuTimer = null
  if (m === null && menu === null) return
  menu = m
  for (const l of listeners) l()
}

/** A pending prefix: the menu opens after the delay, or at once if it is already open. */
function offerMenu(field: Field, echoText: string) {
  if (!whichKeyOn()) return
  const show = () => setMenu({ prefix: echoText, entries: keymap.continuations(field) })
  if (menu !== null) return show()
  if (menuTimer) clearTimeout(menuTimer)
  menuTimer = setTimeout(show, MENU_DELAY_MS)
}

export const useWhichKeyMenu = () => useSyncExternalStore(subscribe, () => menu)

/** Shows what a press came to on the echo line and the menu. Whether the key was the keymap's. */
function show(res: Resolution, field: Field): boolean {
  switch (res.kind) {
    case 'passThrough':
      return false
    case 'pending':
      setEcho(res.echo)
      offerMenu(field, res.echo)
      return true
    case 'cancelled':
      setMenu(null)
      setEcho('Quit', true)
      return true
    case 'closed':
      setMenu(null)
      setEcho('')
      return true
    case 'unbound':
      setMenu(null)
      setEcho(res.echo, true)
      return true
    case 'run':
      setMenu(null)
      setEcho('')
      return true
  }
}

/** The leader's notation, for Settings and the key reference: "M-SPC". */
export const leaderNotation = (k: EKey = leader) => emacsNotation([k])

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
  // On a table line, TAB / S-TAB / RET are org's table keys (the editable runs them), not folding.
  if (field === 'body' && !keymap.isPending && !e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'Tab' || e.key === 'Enter') && caretInTable(el)) return
  if (e.metaKey) {
    dropPrefix()
    return
  }
  const res = keymap.press(eventKey(e), field)
  if (!show(res, field)) {
    // Option is Meta: an unbound Option key types, and no Opt chord of Organon's sees it.
    if (e.altKey) e.stopPropagation()
    return
  }
  e.preventDefault()
  e.stopPropagation()
  if (res.kind === 'run') run(res.target, el, field, ctx)
}

/** A form field, or a row's editable (rows run onEmacsKeyDown themselves). */
function isField(el: Element | null): boolean {
  return (
    el instanceof HTMLElement &&
    (el.isContentEditable ||
      el.closest('[contenteditable]:not([contenteditable="false"]), [data-field]') !== null ||
      el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement)
  )
}

/**
 * A key on a page with no field focused (the Agenda, Open, Log, Help, Settings, or the outline with no
 * caret), while Emacs keys are on: the bindings that need no row (C-c a a / t / l / o, C-s, C-h b,
 * C-c C-x m and t, C-c C-e) run, a prefix waits on the echo line, anything else goes on to Organon's
 * own handling (its Opt chords still work here). Listen on window in the capture phase (issue #11).
 * Off the outline (`onOutline` false) the outline's own keys and the row keys aren't bound at all, so
 * the which-key menu doesn't offer them (issue #47).
 */
export function onEmacsPageKey(e: KeyboardEvent, navigate: NavigateFunction, onOutline = true) {
  if (!emacsOn() || synthetic.has(e) || e.isComposing || e.defaultPrevented) return
  if (isField(e.target as Element) || isField(document.activeElement)) return
  if (MODIFIERS.has(e.key)) return
  if (e.metaKey) return dropPrefix()
  const key = eventKey(e)
  const field: Field = onOutline ? 'page' : 'view'
  // Not a pending prefix and no Ctrl: a plain or Opt key, Organon's own unless it is the leader.
  if (!keymap.isPending && !e.ctrlKey && !keymap.starts(key, field)) return
  const res = keymap.press(key, field)
  if (!show(res, field)) return
  e.preventDefault()
  e.stopPropagation()
  if (res.kind !== 'run') return
  const t = res.target
  if (!onPage(t)) return flashEcho(`${keymap.lastSequence}: put the caret in a row first`)
  if (t.kind === 'navigate') return navigate(t.to)
  if (t.kind === 'history') return navigate(t.delta)
  if (t.kind === 'chord') return void press(document.body, t.chord)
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
    case 'history':
      return ctx.navigate(target.delta)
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
    case 'todoForward':
      return store.dispatch({ type: 'setTodo', id: node.id, todo: nextTodo(node.todo) }) !== null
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
    case 'promote':
      return store.dispatch({ type: 'outdent', id: node.id }) !== null
    case 'archiveTag':
      return archive({ store, focus: { ...here } }, 'toggleArchiveTag')
    case 'demote':
      return store.dispatch({ type: 'indent', id: node.id }) !== null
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
