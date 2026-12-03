import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import type { Store } from '@/store/store'
import { useStore, useStoreContext } from '@/store/useStore'
import { useCoarsePointer } from './coarsePointer'
import { caretInTable } from './tableCaret'
import { getCaretOffset } from './caret'
import {
  addNote,
  canFoldAll,
  chainTodo,
  coversView,
  cycleTodo,
  deleteNode,
  done,
  fieldElement,
  foldAllToggle,
  foldToggle,
  indent,
  liveFocus,
  moveDown,
  moveUp,
  openPicker,
  outdent,
  rowFocus,
  teleport,
  undo,
  zoomIn,
  type ActionContext,
} from './editorActions'

/** The CSS variable the outline's scroll container pads its bottom by, so its last row can scroll above the toolbar. */
const INSET_VAR = '--mobile-toolbar-inset'

/**
 * How far the visual viewport's bottom sits above the layout viewport's: the
 * on-screen keyboard's height on iOS, which overlays the page instead of resizing it.
 */
function keyboardInset(): number {
  const vv = window.visualViewport
  if (!vv) return 0
  return Math.max(0, window.innerHeight - (vv.height + vv.offsetTop))
}

/**
 * Scrolls the outline so the focused field's bottom sits above `limit` (a
 * layout-viewport y), when the keyboard and toolbar would otherwise cover it.
 */
function revealFocused(store: Store, limit: number) {
  const el = store.focus && fieldElement(store.focus)
  const scroller = el?.closest<HTMLElement>('.outline-scroll')
  if (!el || !scroller) return
  const over = el.getBoundingClientRect().bottom - limit
  // Whole pixels: scrollTop rounds a fraction down, which left the row a hair under the toolbar.
  if (over > 0) scroller.scrollTop += Math.ceil(over)
}

/**
 * The phone's Tab key: editing actions for the focused row, shown for a
 * coarse pointer while a row is focused, sitting just above the on-screen keyboard.
 *
 * The bar keeps the keys pressed again and again while typing, in three groups
 * (level, order, state): Outdent, Indent; Move up, Move down; TODO and More; then
 * Done. More opens a menu of the rest, in words: Undo; Task picker, Teleport, Add
 * note; Fold, Fold all, Zoom in; Delete (organon-apple#80: twelve glyphs were too
 * many, too small targets). The iOS bar (EditorToolbar.swift) is the same.
 */
export function MobileToolbar() {
  const store = useStoreContext()
  const focused = useStore(store, (s) => s.focus !== null)
  const coarse = useCoarsePointer()
  return coarse && focused ? <Toolbar store={store} /> : null
}

type Button = {
  key: string
  label: string
  glyph: string
  /** A gap before the key: it starts a group. */
  group?: boolean
  action: (ctx: ActionContext) => boolean
  /** Run instead of `action` when the button is held (LONG_PRESS_MS). */
  hold?: (ctx: ActionContext) => boolean
  disabled?: boolean
  /** The hold works even while the press is disabled (Fold's hold acts on the view, not the row). */
  holdAlways?: boolean
}

/**
 * Whether the focused body's caret is on a table line, followed through selectionchange (the caret moves
 * without the store hearing of it).
 */
function useCaretInTable(store: Store): boolean {
  const [inTable, setInTable] = useState(false)
  useEffect(() => {
    const update = () => setInTable(caretInTable(store.focus && fieldElement(store.focus)))
    update()
    document.addEventListener('selectionchange', update)
    document.addEventListener('input', update, true)
    const unsubscribe = store.subscribe(update)
    return () => {
      document.removeEventListener('selectionchange', update)
      document.removeEventListener('input', update, true)
      unsubscribe()
    }
  }, [store])
  return inTable
}

/** The phone's Tab in a table: presses Tab (or Shift+Tab) on the focused body, whose table keys move the caret. */
function tableTab(shift: boolean) {
  return ({ store }: ActionContext): boolean => {
    const el = store.focus && fieldElement(store.focus)
    if (!el) return false
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', shiftKey: shift, bubbles: true, cancelable: true }))
    // The press recorded the old caret in the store (liveFocus); record the cell it moved to, so a
    // re-render puts the caret there and not back.
    if (store.focus) store.setFocus({ ...store.focus, offset: getCaretOffset(el) })
    return true
  }
}

/** How long a press must last to count as a hold. */
export const LONG_PRESS_MS = 450

/** One of More's items; `group` starts a new section (a divider above it). */
type MenuItem = {
  key: string
  label: string
  action: (ctx: ActionContext) => boolean
  disabled?: boolean
  group?: boolean
  destructive?: boolean
}

function Toolbar({ store }: { store: Store }) {
  const navigate = useNavigate()
  const ref = useRef<HTMLDivElement>(null)
  const [bottom, setBottom] = useState(keyboardInset)
  const focus = useStore(store, (s) => s.focus)
  const collapsed = useStore(store, (s) => (s.focus ? (s.tree.nodes.get(s.focus.id)?.collapsed ?? false) : false))
  const canFold = useStore(store, (s) => (s.focus ? s.tree.children(s.focus.id).length > 0 : false))
  // Memoized on the row, tree and view coversView reads from store (not re-read per notify): it walks the visible rows.
  const tree = useStore(store, (s) => s.tree)
  const zoomId = useStore(store, (s) => s.zoomId)
  const focusId = focus?.id ?? null
  const inTable = useCaretInTable(store)
  const canDelete = useMemo(
    () => focusId !== null && !coversView(store, focusId),
    [store, focusId, tree, zoomId],
  )
  const foldsAll = useMemo(() => canFoldAll(store), [store, tree, zoomId])
  const [menuOpen, setMenuOpen] = useState(false)

  /** Pads the outline by the toolbar plus the keyboard, so every row can scroll into the visible part. */
  const setInset = useCallback((inset: number) => {
    const height = ref.current?.offsetHeight ?? 0
    document.documentElement.style.setProperty(INSET_VAR, `${height + inset}px`)
    return height
  }, [])

  // Follow the visual viewport: the keyboard opening or closing resizes it,
  // and iOS scrolls it when the caret would go under the keyboard. Rendered
  // synchronously, so the toolbar moves in the same frame as the keyboard.
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const onScroll = () => flushSync(() => setBottom(keyboardInset()))
    const onResize = () => {
      const inset = keyboardInset()
      flushSync(() => setBottom(inset))
      const height = setInset(inset)
      revealFocused(store, vv.offsetTop + vv.height - height)
    }
    vv.addEventListener('resize', onResize)
    vv.addEventListener('scroll', onScroll)
    return () => {
      vv.removeEventListener('resize', onResize)
      vv.removeEventListener('scroll', onScroll)
    }
  }, [store, setInset])

  // Cleared in a layout cleanup, not a passive one: on a zoom the outline
  // remounts, and the old toolbar's passive cleanup would run after the new
  // toolbar's layout effect had set the variable, leaving the outline unpadded.
  useLayoutEffect(() => {
    setInset(bottom)
    return () => {
      document.documentElement.style.removeProperty(INSET_VAR)
    }
  }, [bottom, setInset])

  // A focus that moves while the toolbar shows (Enter at the end, Down)
  // stays above it: checked after Outline has placed and scrolled the caret.
  useEffect(() => {
    if (!focus) return
    const frame = requestAnimationFrame(() => {
      const vv = window.visualViewport
      const visibleBottom = vv ? vv.offsetTop + vv.height : window.innerHeight
      revealFocused(store, visibleBottom - (ref.current?.offsetHeight ?? 0))
    })
    return () => cancelAnimationFrame(frame)
  }, [store, focus])

  const buttons: Button[] = [
    // In a table, the phone's Shift+Tab and Tab: org's previous and next cell.
    inTable
      ? { key: 'prevCell', label: 'Previous cell', glyph: '⇠', action: tableTab(true) }
      : { key: 'outdent', label: 'Outdent', glyph: '⇤', action: outdent },
    inTable
      ? { key: 'nextCell', label: 'Next cell', glyph: '⇢', action: tableTab(false) }
      : { key: 'indent', label: 'Indent', glyph: '⇥', action: indent },
    { key: 'moveUp', label: 'Move up', glyph: '↑', action: moveUp, group: true },
    { key: 'moveDown', label: 'Move down', glyph: '↓', action: moveDown },
    { key: 'todo', label: 'TODO', glyph: 'TODO', action: cycleTodo, hold: chainTodo, group: true },
  ]

  const items: MenuItem[] = [
    { key: 'undo', label: 'Undo', action: undo },
    { key: 'task', label: 'Task picker…', action: openPicker, group: true },
    // No coversView rule (unlike Delete): the view's only row may teleport out.
    { key: 'teleport', label: 'Teleport…', action: teleport },
    // A dated note in the row's log drawer, the caret in it (Cmd+Shift+N).
    { key: 'note', label: 'Add note', action: addNote },
    { key: 'fold', label: collapsed ? 'Unfold' : 'Fold', action: foldToggle, disabled: !canFold, group: true },
    // Fold all in the view, or unfold all when nothing is open to fold; from a leaf too.
    { key: 'foldAll', label: foldsAll ? 'Fold all' : 'Unfold all', action: foldAllToggle },
    { key: 'zoomIn', label: 'Zoom in', action: zoomIn },
    { key: 'delete', label: 'Delete row and children', action: deleteNode, disabled: !canDelete, group: true, destructive: true },
  ]

  const run = (action: (ctx: ActionContext) => boolean) => {
    const f = liveFocus(store)
    if (f) action({ store, navigate, focus: rowFocus(f) })
  }

  // A press anywhere outside the menu and its More key closes it.
  useEffect(() => {
    if (!menuOpen) return
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (target && ref.current?.contains(target)) return
      setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [menuOpen])

  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label="Editing"
      className={bottom > 0 ? 'mobile-toolbar mobile-toolbar--keyboard' : 'mobile-toolbar'}
      style={{ bottom }}
    >
      {menuOpen && (
        <div role="menu" aria-label="More" className="mobile-toolbar-menu">
          {items.map(({ key, label, action, disabled, group, destructive }, i) => (
            <button
              key={key}
              type="button"
              role="menuitem"
              aria-disabled={disabled || undefined}
              className={[
                'mobile-toolbar-menu__item',
                group && i > 0 ? 'mobile-toolbar-menu__item--group' : '',
                destructive ? 'mobile-toolbar-menu__item--destructive' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              // As the keys: a press must not take focus from the row.
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (disabled) return
                setMenuOpen(false)
                run(action)
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {/* The keys scroll inside their own row, so the menu above them is never clipped. */}
      <div className="mobile-toolbar__keys">
        {buttons.map(({ key, label, glyph, action, hold, disabled, holdAlways, group }) => (
          <HoldButton
            key={key}
            label={label}
            glyph={glyph}
            disabled={disabled}
            group={group}
            onPress={() => {
              if (disabled) return
              setMenuOpen(false)
              run(action)
            }}
            onHold={
              hold &&
              (() => {
                if (disabled && !holdAlways) return
                setMenuOpen(false)
                run(hold)
              })
            }
          />
        ))}
        <HoldButton
          label="More"
          glyph="⋯"
          expanded={menuOpen}
          onPress={() => setMenuOpen((open) => !open)}
        />
        <HoldButton
          label="Done"
          glyph="Done"
          onPress={() => {
            setMenuOpen(false)
            run(done)
          }}
        />
      </div>
    </div>
  )
}

type HoldProps = {
  label: string
  glyph: string
  disabled?: boolean
  /** Starts a group: a gap before it. */
  group?: boolean
  /** For More: whether its menu is open (aria-haspopup and aria-expanded). */
  expanded?: boolean
  onPress: () => void
  onHold?: () => void
}

/** A toolbar button; with `onHold`, a press held LONG_PRESS_MS fires that instead of the click. */
function HoldButton({ label, glyph, disabled, group, expanded, onPress, onHold }: HoldProps) {
  const timer = useRef<number | null>(null)
  const held = useRef(false)
  const cancel = () => {
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = null
  }
  useEffect(() => cancel, [])
  return (
    <button
      type="button"
      aria-label={label}
      className={group ? 'mobile-toolbar__group' : undefined}
      aria-haspopup={expanded === undefined ? undefined : 'menu'}
      aria-expanded={expanded}
      // aria-disabled, not disabled: a disabled button would let the press through to the page.
      aria-disabled={disabled || undefined}
      // A press must not take focus from the row: the caret (and the keyboard) stay.
      onPointerDown={(e) => {
        e.preventDefault()
        if (!onHold) return
        held.current = false
        cancel()
        timer.current = window.setTimeout(() => {
          timer.current = null
          held.current = true
          onHold()
        }, LONG_PRESS_MS)
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onMouseDown={(e) => e.preventDefault()}
      onContextMenu={(e) => onHold && e.preventDefault()}
      onClick={() => {
        if (held.current) {
          held.current = false
          return
        }
        onPress()
      }}
    >
      <span aria-hidden="true">{glyph}</span>
    </button>
  )
}
