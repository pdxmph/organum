import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/react-virtual'
import { keyLabel } from '@/keyLabels'
import type React from 'react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { isNoteFocus, type EditorFocus, type Store } from '@/store/store'
import { useStore, useStoreContext } from '@/store/useStore'
import { ViewsNav } from '@/agenda/ViewsNav'
import { Breadcrumbs } from './Breadcrumbs'
import { readPlainText } from './bodyText'
import { getCaretOffset, getSelectionOffsets, setCaretOffset } from './caret'
import { OPEN_JUMP_EVENT } from '@/App'
import { foldedAncestors } from '@/search/jump'
import { focusSelector, liveFocus } from './editorActions'
import { JumpBar } from './JumpBar'
import { MobileToolbar } from './MobileToolbar'
import { Picker } from './Picker'
import { FocusedPicker } from './FocusedPicker'
import { LinkPicker } from '@/search/LinkPicker'
import { TeleportPalette } from '@/search/TeleportPalette'
import { useRemoteFocusGuard, useRowsCache } from './remoteFocus'
import { Row } from './Row'
import { StateChip } from './StateChip'
import { checkboxTally } from './bodyText'
import { CheckboxCookie } from './CheckboxCookie'
import { HeadlineTags, PriorityCookie, TaskMeta } from './TaskMeta'
import { ShownTitle } from '@/editor/useLinkTitles'
import { toggleWriting, useWriting, writingAt } from '@/writing/mode'
import { BodyView } from './BodyView'
import { Editable } from './Editable'
import { onRowKeyDown } from './rowKeys'
import { onEmacsKeyDown } from './emacsMode'
import { useCoarsePointer } from './coarsePointer'
import { toggleCheckbox } from './bodyText'
import type { Node } from '@/model/types'
import { orgStars, useLook } from '@/look'

/** A first guess at a one-line row's height, before it is measured. */
const ESTIMATED_ROW_PX = 28
const estimateSize = () => ESTIMATED_ROW_PX
/**
 * Space above the first row, inside the scroll container, in rem. Tight in
 * every view: the root has the Views nav above it and a zoom its header, and
 * each of those already carries the page's top margin.
 */
const TOP_PADDING_REM = { root: 0.75, zoomed: 0.75 }

/** The root font size in px (it changes with the viewport breakpoint in index.css). */
function remPx(): number {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
}

/** The outline under zoomId (null = the whole outline), virtualized in its own scroll container. */
export function Outline({ zoomId }: { zoomId: string | null }) {
  const store = useStoreContext()
  const navigate = useNavigate()
  const tree = useStore(store, (s) => s.tree)
  // The zoomed heading's chip and meta follow the TODO states (issue #39).
  useStore(store, (s) => s.todoStates)
  const focus = useStore(store, (s) => s.focus)
  const picker = useStore(store, (s) => s.picker)
  const pickerKind = useStore(store, (s) => s.pickerKind)
  const teleport = useStore(store, (s) => s.teleport)
  const linkPicker = useStore(store, (s) => s.linkPicker)
  const notesPanel = useStore(store, (s) => s.notesPanel)
  const rowsCache = useRowsCache()
  const rows = useMemo(() => rowsCache.get(tree, zoomId), [rowsCache, tree, zoomId])
  const zoomed = zoomId === null ? null : tree.nodes.get(zoomId)
  const zoomMissing = zoomId !== null && (!zoomed || zoomed.deleted_at !== null)
  const writing = useWriting(tree, zoomId)
  // Org look (issue #89), not in Writing mode. Stars show a heading's level in the file, so a zoom's rows
  // count from the zoomed heading's own level.
  const org = useLook().look === 'org' && !writing
  const zoomLevel = zoomId === null ? 0 : tree.ancestors(zoomId).length + 1
  // A deep link to a node not here yet (a fresh device, or one behind) waits
  // for the first sync run to settle before giving up on it; a deleted one
  // goes home at once.
  const settled = useStore(store, (s) => s.firstSyncSettled)
  const fallBack = zoomMissing && (!!zoomed || settled)
  const scrollRef = useRef<HTMLDivElement>(null)
  const focusIndex = useMemo(
    () => (focus ? rows.findIndex((r) => r.node.id === focus.id) : -1),
    [focus, rows],
  )

  // Stable callbacks: react-virtual memoizes measurements on them.
  const getItemKey = useCallback((i: number) => rows[i].node.id, [rows])
  // The focused row stays mounted wherever it is scrolled, so it keeps DOM focus.
  const rangeExtractor = useCallback(
    (range: Range) => {
      const indexes = defaultRangeExtractor(range)
      if (focusIndex < 0 || indexes.includes(focusIndex)) return indexes
      return [...indexes, focusIndex].sort((a, b) => a - b)
    },
    [focusIndex],
  )

  // Read once per view, not per keystroke: getComputedStyle can force a style recalc.
  const paddingStart = useMemo(
    () => (zoomId === null ? TOP_PADDING_REM.root : TOP_PADDING_REM.zoomed) * remPx(),
    [zoomId],
  )

  // Writing mode: the zoomed heading's own prose opens the document and scrolls with it, above the
  // rows (not pinned in the header). The rows start below it: its height is the virtualizer's margin.
  const leadRef = useRef<HTMLDivElement>(null)
  const [leadHeight, setLeadHeight] = useState(0)
  const hasLead = writing && !!zoomed
  useLayoutEffect(() => {
    const el = leadRef.current
    if (!hasLead || !el) {
      setLeadHeight(0)
      return
    }
    const measure = () => setLeadHeight(el.offsetHeight)
    measure()
    if (typeof ResizeObserver !== 'function') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [hasLead])

  const virtualizer = useVirtualizer({
    count: rows.length,
    scrollMargin: leadHeight,
    getScrollElement: () => scrollRef.current,
    estimateSize,
    getItemKey,
    rangeExtractor,
    overscan: 10,
    paddingStart,
  })

  useLayoutEffect(() => {
    store.setZoom(zoomId)
    scrollRef.current?.scrollTo?.({ top: 0 })
  }, [store, zoomId])

  // The caret where the DOM has it now, while the focused field still holds it.
  const caretOffset = useCallback((f: EditorFocus) => {
    const el = fieldElement(store, scrollRef.current, f)
    return el && el.ownerDocument.activeElement === el ? getCaretOffset(el) : null
  }, [])
  useRemoteFocusGuard(store, zoomId, rowsCache, caretOffset)

  useEffect(() => {
    if (fallBack) navigate('/outline', { replace: true })
  }, [fallBack, navigate])

  // A view never sits empty: a new outline, a zoom into a leaf, or a view
  // emptied by undo gets one empty row holding the caret. Scaffolding, not an
  // edit, so it stays off the undo stack (the first Cmd+Z must not take it
  // away), and its create is held out of the outbox: other devices get it
  // only once something is put in it, and an unused one is purged without a trace.
  const empty = rows.length === 0
  /** The row the effect below made for this view, so leaving the view can take it back if it was never used. */
  const scaffold = useRef<string | null>(null)
  // In Writing mode the zoomed heading's own prose holds the caret instead: no scaffold, and an unused
  // one goes when the mode comes on.
  useEffect(() => {
    if (writing) {
      const id = scaffold.current
      const held = id !== null && store.focus?.id === id
      if (id !== null && store.purgeScaffold(id)) {
        scaffold.current = null
        if (held) store.setFocus({ id: zoomId!, field: 'body', offset: 0 })
      } else if (empty && store.focus === null && zoomId !== null) {
        // A leaf zoomed into in Writing mode: the caret goes to the end of its prose.
        store.setFocus({ id: zoomId, field: 'body', offset: store.tree.nodes.get(zoomId)?.body.length ?? 0 })
      }
      return
    }
    if (!empty || zoomMissing || store.tree.visibleRows(zoomId).length > 0) return
    scaffold.current =
      store.dispatch({ type: 'createChild', parentId: zoomId }, { history: false, held: true })?.focus?.id ?? null
  }, [store, zoomId, empty, zoomMissing, writing])

  // Leaving a zoom (or unmounting) with the scaffold row still untouched removes
  // it, so a look inside a leaf leaves no empty child behind. The root's sole row stays.
  useEffect(() => {
    if (zoomId === null) return
    /** An unused scaffold: still the empty, bodyless, childless child of this zoom. */
    const unused = (id: string) => {
      const n = store.tree.nodes.get(id)
      return (
        !!n &&
        n.deleted_at === null &&
        store.tree.effectiveParent(id) === zoomId &&
        n.title === '' &&
        n.body === '' &&
        store.tree.children(id).length === 0
      )
    }
    // A scaffold from before a reload or app kill (no cleanup ran then): a view
    // whose only row is an unused child is adopted, so leaving it cleans up too.
    const rows = store.tree.visibleRows(zoomId)
    if (scaffold.current === null && rows.length === 1 && unused(rows[0].node.id)) scaffold.current = rows[0].node.id
    const remove = () => {
      const id = scaffold.current
      scaffold.current = null
      if (id === null) return
      const focus = store.focus
      // Held and unused: gone with no op. A caret left in it goes to the end
      // of the zoomed node's title, as for any row removed under it.
      if (store.purgeScaffold(id)) {
        const parent = store.tree.nodes.get(zoomId)
        if (focus?.id === id && parent) store.setFocus({ id: zoomId, field: 'title', offset: parent.title.length })
        return
      }
      if (!unused(id)) return
      // A scaffold from before held creates (already pushed): deleted with an op.
      // Scaffolding again: off the undo stack, and the caret is not moved by it.
      store.dispatch({ type: 'deleteNode', id }, { history: false })
      store.setFocus(focus)
    }
    // Unload runs no React cleanup: remove it on pagehide, then write it out.
    const onPageHide = () => {
      remove()
      void store.flush()
    }
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      remove()
    }
  }, [store, zoomId])

  /** The caret the rows last held before focus left them, for a stray key to put back (issue #8). */
  const lastLeft = useRef<EditorFocus | null>(null)
  // Focus that leaves the rows (the iOS keyboard dismissed, a breadcrumb or
  // bullet tapped) clears store.focus, so the toolbar goes and no action
  // runs on a stale row. Checked a frame later: a keyed DOM move blurs the
  // field and the focus effect puts the caret back in the same commit.
  const onBlur = useCallback((e: React.FocusEvent) => {
    const left = store.focus
    if (!left) return
    // The caret as the field had it, read now: once the field has lost focus its selection may be gone.
    // Only the field the focus names: a caret moving between rows blurs the old one with store.focus already on the new.
    const field = !isNoteFocus(left) && e.target === fieldElement(store, scrollRef.current, left) ? (e.target as HTMLElement) : null
    const sel = field ? getSelectionOffsets(field) : null
    if (field) lastLeft.current = { ...left, offset: sel ? sel.end : (left.offset ?? 0) }
    requestAnimationFrame(() => {
      if (store.focus !== left) return
      const active = document.activeElement
      const inRow = active instanceof HTMLElement && active.matches('.outline [data-field], .notes-panel [data-field]')
      // The toolbar, the task picker and the teleport palette act on the focused row: focus in them keeps it.
      const inControls = active instanceof HTMLElement && active.closest('[role="toolbar"], [role="dialog"]') !== null
      if (!inRow && !inControls) store.setFocus(null)
    })
  }, [store])

  // Where a caret goes when none is chosen: the zoomed heading's prose in Writing mode, else the first row.
  const homeFocus = useCallback((): EditorFocus | null => {
    if (zoomId !== null && writingAt(store.tree, zoomId)) {
      return { id: zoomId, field: 'body', offset: store.tree.nodes.get(zoomId)?.body.length ?? 0 }
    }
    const first = store.tree.visibleRows(zoomId)[0]
    return first ? { id: first.node.id, field: 'title', offset: 0 } : null
  }, [store, zoomId])

  // Arriving at the outline with no caret (Opt+L from the Agenda, the Views nav) puts it on the first row,
  // so the next keys land (issue #8). Not on a phone, where a caret raises the keyboard unasked. An empty
  // view's scaffold row (above) takes the caret itself.
  const coarse = useCoarsePointer()
  useLayoutEffect(() => {
    if (coarse || store.focus !== null || fallBack) return
    const f = homeFocus()
    if (f) store.setFocus(f)
    // Once per view: a caret cleared later (focus left the rows) is the stray-key handler's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, zoomId])

  // A key that lands on the page with no field holding the keyboard (focus left the rows) puts the caret
  // back: in the row it left, if that row still shows, else at home (issue #8). A character still types
  // there (the field is focused during keydown); Enter and the arrows only bring the caret back.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
      // No field holds the keyboard, whether or not store.focus has been cleared yet (a frame after the blur).
      if (store.picker !== null || store.teleport !== null || store.linkPicker !== null) return
      const active = document.activeElement
      if (active !== null && active !== document.body && active !== document.documentElement) return
      const printable = e.key.length === 1
      const moving = e.key === 'Enter' || e.key.startsWith('Arrow')
      if (!printable && !moving) return
      const back = lastLeft.current
      const shown = back !== null && (back.id === zoomId || store.tree.visibleRows(zoomId).some((r) => r.node.id === back.id))
      const f = shown ? back : homeFocus()
      if (!f) return
      if (moving) e.preventDefault()
      store.setFocus(f)
      // Focus the field now, inside the keydown, so the browser types the character into it.
      const el = fieldElement(store, scrollRef.current, f)
      if (el) {
        el.focus({ preventScroll: true })
        placeCaret(el, f)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [store, zoomId, homeFocus])

  // Closing the picker puts the caret back where store.focus says (it never
  // moved while the picker had DOM focus). Focused before the picker unmounts,
  // so its tags field still gets the blur that commits it.
  const refocus = useCallback(() => {
    const f = store.focus
    const el = f && fieldElement(store, scrollRef.current, f)
    if (f && el) {
      el.focus({ preventScroll: true })
      placeCaret(el, f)
    }
  }, [store])
  const closePicker = useCallback(() => {
    refocus()
    store.setPicker(null)
  }, [store, refocus])
  // The palette has set store.focus by now: back where it opened (Escape) or to the row after the moved one (Enter).
  const closeTeleport = useCallback(() => {
    refocus()
    store.setTeleport(null)
  }, [store, refocus])
  // The [[ picker has set store.focus too: after the "[[" (Escape) or after the inserted link (Enter).
  const closeLinkPicker = useCallback(() => {
    refocus()
    store.setLinkPicker(null)
  }, [store, refocus])

  // The picker belongs to this view: leaving it (another route, a zoom in or
  // out) closes it, so the next outline does not open on it and pull focus
  // in. A picker on a node not among this view's rows closes too.
  useEffect(() => () => store.setPicker(null), [store, zoomId])
  const pickerInView = picker !== null && (picker === zoomId || rows.some((r) => r.node.id === picker))
  useEffect(() => {
    if (picker !== null && !pickerInView) store.setPicker(null)
  }, [store, picker, pickerInView])
  // The teleport palette likewise. It opens only on a focused row, never on
  // the zoomed heading (which is not a row), so only the rows are checked.
  useEffect(() => () => store.setTeleport(null), [store, zoomId])
  const teleportInView = teleport !== null && rows.some((r) => r.node.id === teleport)
  useEffect(() => {
    if (teleport !== null && !teleportInView) store.setTeleport(null)
  }, [store, teleport, teleportInView])
  // The [[ picker likewise: it belongs to a row's field in this view.
  useEffect(() => () => store.setLinkPicker(null), [store, zoomId])
  const linkPickerInView = linkPicker !== null && rows.some((r) => r.node.id === linkPicker.id)
  useEffect(() => {
    if (linkPicker !== null && !linkPickerInView) store.setLinkPicker(null)
  }, [store, linkPicker, linkPickerInView])

  /** The focus last placed in the DOM, by this effect or by the user; not placed again. */
  const applied = useRef<EditorFocus | null>(null)

  // A picker that goes without closePicker (its node deleted remotely, which
  // prunes it) or whose row field was not there to take focus back leaves no
  // field with DOM focus while store.focus still names one: forget the
  // placed focus so the effect below places it again (scrolling the row in
  // if need be). A layout effect, so its cleanup runs before that effect does.
  // The teleport palette the same.
  const dialog = picker ?? teleport ?? linkPicker?.id ?? null
  useLayoutEffect(() => {
    if (dialog === null) return
    return () => {
      const active = document.activeElement
      if (!(active instanceof HTMLElement && active.matches('.outline [data-field], .notes-panel [data-field]'))) applied.current = null
    }
  }, [dialog])

  const onRowFocus = useCallback(
    (focus: RowFocus) => {
      const cur = store.focus
      let next: EditorFocus
      if (focus.field === 'note') {
        if (isNoteFocus(cur) && cur.id === focus.id && cur.entryId === focus.entryId) return
        next = { kind: 'note', id: focus.id, entryId: focus.entryId }
      } else {
        if (cur && !isNoteFocus(cur) && cur.id === focus.id && cur.field === focus.field) return
        const el = fieldElement(store, scrollRef.current, { ...focus, offset: 0 })
        next = { id: focus.id, field: focus.field, offset: el ? getCaretOffset(el) : 0 }
      }
      applied.current = next
      store.setFocus(next)
    },
    [store],
  )

  // A focused row hidden by a fold above it (or anything else that leaves an
  // ancestor showing): the caret moves to the end of the nearest visible ancestor's title.
  // A note in the notes panel is not on the row: a fold (or zoom) hiding the row leaves the caret in the panel.
  useLayoutEffect(() => {
    if (!focus || focusIndex >= 0) return
    if (isNoteFocus(focus) && focus.id === notesPanel) return
    const visible = new Set(rows.map((r) => r.node.id))
    const ancestor = tree.ancestors(focus.id).reverse().find((a) => visible.has(a.id))
    if (ancestor) store.setFocus({ id: ancestor.id, field: 'title', offset: ancestor.title.length })
  }, [store, tree, rows, focus, focusIndex, notesPanel])

  // The panel opening, closing or moving to another row moves a note's element between the row's
  // drawer and the panel while store.focus stays the same object (Ctrl+Opt+J from a drawer note):
  // forget the placed focus when it is a note on either row, so the effect below places it again.
  // Declared before that effect, so it runs first in the same commit.
  const panelWas = useRef(notesPanel)
  useLayoutEffect(() => {
    const was = panelWas.current
    panelWas.current = notesPanel
    if (was === notesPanel) return
    const cur = store.focus
    if (isNoteFocus(cur) && (cur.id === was || cur.id === notesPanel)) applied.current = null
  }, [store, notesPanel])

  /** The focus a scroll was already requested for, so a retry does not scroll again. */
  const scrolledFor = useRef<EditorFocus | null>(null)
  const range = virtualizer.range

  // Place the caret where store.focus says. A row scrolled out of the
  // virtual window is scrolled to first; the placement is retried on the next
  // frame and whenever the rendered range changes, until the row is there.
  useLayoutEffect(() => {
    if (!focus || focus === applied.current) return
    // A dialog (the task picker, the teleport palette) owns DOM focus: a store
    // write while it is open (the typing buffer flushing, a remote pull) must
    // not pull the caret back to the row. It is placed when the dialog closes.
    if (dialog !== null) return
    const index = focusIndex
    // A note in the notes panel takes the caret wherever its row is (folded away, outside the zoom),
    // and the outline does not scroll for it; nor does the zoomed heading's own body, in the header.
    const inPanel = (isNoteFocus(focus) && focus.id === notesPanel) || (!isNoteFocus(focus) && focus.id === zoomId && focus.field === 'body')
    if (index < 0 && !inPanel) return
    const place = () => {
      if (applied.current === focus) return true
      const el = fieldElement(store, scrollRef.current, focus)
      if (!el) return false
      applied.current = focus
      el.focus({ preventScroll: true })
      placeCaret(el, focus)
      // Mounted is not visible: an overscan row can sit just outside the viewport.
      if (!inPanel && !inViewport(virtualizer.measurementsCache[index], scrollRef.current)) {
        virtualizer.scrollToIndex(index, { align: 'auto' })
      }
      return true
    }
    if (place()) return
    if (!inPanel && scrolledFor.current !== focus) {
      scrolledFor.current = focus
      virtualizer.scrollToIndex(index)
    }
    const frame = requestAnimationFrame(place)
    return () => cancelAnimationFrame(frame)
    // dialog: its closing may have reset `applied` (above).
  }, [focus, focusIndex, virtualizer, range?.startIndex, range?.endIndex, dialog, notesPanel, zoomId, writing])

  // Jump (Opt+/, from App as OPEN_JUMP_EVENT): the focus and scroll it opened
  // on, for Escape to put back; the current hit, highlighted; and the hit a
  // scroll is owed to once its unfolded rows are in.
  const [jump, setJump] = useState<{ focus: EditorFocus | null; scrollTop: number } | null>(null)
  const [jumpHitId, setJumpHitId] = useState<string | null>(null)
  const [jumpScroll, setJumpScroll] = useState<{ id: string } | null>(null)
  const jumpOpen = useRef(false)
  useEffect(() => {
    const open = () => {
      // Already open: Opt+/ puts the caret back in it.
      if (jumpOpen.current) {
        scrollRef.current?.parentElement?.querySelector<HTMLInputElement>('.jump input')?.focus()
        return
      }
      jumpOpen.current = true
      const focus = liveFocus(store)
      // The DOM caret is already there: the focus effect must not place it again and pull focus off the bar.
      applied.current = focus
      setJump({ focus, scrollTop: scrollRef.current?.scrollTop ?? 0 })
    }
    window.addEventListener(OPEN_JUMP_EVENT, open)
    return () => window.removeEventListener(OPEN_JUMP_EVENT, open)
  }, [store])
  // A zoom in or out closes it, like the picker.
  useEffect(
    () => () => {
      jumpOpen.current = false
      setJump(null)
      setJumpHitId(null)
    },
    [zoomId],
  )
  const closeJump = useCallback(() => {
    jumpOpen.current = false
    setJump(null)
    setJumpHitId(null)
    setJumpScroll(null)
  }, [])
  // Unfolds stay (they are synced ops, off the undo stack); the scroll waits for the rows.
  const scrollToJump = useCallback(
    (id: string) => {
      for (const a of foldedAncestors(store.tree, id, zoomId)) {
        store.dispatch({ type: 'setCollapsed', id: a, collapsed: false }, { history: false })
      }
      setJumpScroll({ id })
    },
    [store, zoomId],
  )
  useLayoutEffect(() => {
    if (!jumpScroll) return
    const i = rows.findIndex((r) => r.node.id === jumpScroll.id)
    if (i < 0) return
    virtualizer.scrollToIndex(i, { align: 'center' })
    setJumpScroll(null)
  }, [jumpScroll, rows, virtualizer])
  // Enter lands the caret and unfolds the hit (off the undo stack, like the
  // ancestors on the way); Cmd+Enter zooms into it instead.
  const landJump = useCallback(
    (id: string, zoom: boolean) => {
      const node = store.tree.nodes.get(id)
      closeJump()
      if (!node) return
      if (zoom) {
        navigate(`/n/${id}`)
        return
      }
      if (node.collapsed && store.tree.children(id).length > 0) {
        store.dispatch({ type: 'setCollapsed', id, collapsed: false }, { history: false })
      }
      store.setFocus({ id, field: 'title', offset: node.title.length })
    },
    [store, closeJump, navigate],
  )
  const cancelJump = useCallback(() => {
    const was = jump
    closeJump()
    if (!was) return
    scrollRef.current?.scrollTo?.({ top: was.scrollTop })
    // A fresh object, so the focus effect places the caret (and DOM focus) again.
    if (was.focus) store.setFocus({ ...was.focus })
  }, [store, jump, closeJump])

  // Waiting on the first sync run for a deep link's node: say so, in words (no spinner).
  if (zoomMissing) return fallBack ? null : <p className="notice">Loading…</p>

  return (
    <div className={writing ? 'outline outline--writing' : 'outline'} onBlur={onBlur}>
      {/* At the root the views lead elsewhere; under a zoom the breadcrumbs lead back. */}
      {zoomId === null && <ViewsNav />}
      {zoomed && (
        <header className="outline-header" data-zoom-id={zoomed.id} data-todo={zoomed.todo ?? undefined}>
          <Breadcrumbs zoomId={zoomId} />
          {/* The zoomed node is a row too: its chip cycles, right-click opens the picker, its metadata shows under. */}
          <div className="row-line outline-heading-line">
            {org && (
              <span className="org-stars" aria-hidden="true">
                <span className="stars-lead">{orgStars(zoomLevel).lead}</span>
                <span className="stars-last">{orgStars(zoomLevel).last}</span>
              </span>
            )}
            <StateChip
              todo={zoomed.todo}
              org={org}
              onCycle={() => store.dispatch({ type: 'cycleTodo', id: zoomed.id })}
              onMenu={() => store.setPicker(zoomed.id)}
            />
            <PriorityCookie node={zoomed} org={org} />
            <h1 className="outline-heading">
              <ShownTitle title={zoomed.title} />
            </h1>
            <CheckboxCookie tally={checkboxTally(zoomed.body)} org={org} />
            <HeadlineTags node={zoomed} org={org} />
            <span className="outline-header-tools">
              <button
                type="button"
                className="outline-writing"
                aria-pressed={writing}
                title={keyLabel('Writing mode (Opt+W)')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => toggleWriting(store.tree, zoomed.id)}
              >
                Writing
              </button>
              <button
                type="button"
                className="outline-preview"
                title={keyLabel('Preview as Document (Opt+Shift+P)')}
                onClick={() => navigate(`/n/${zoomed.id}/preview`)}
              >
                Preview
              </button>
            </span>
          </div>
          <TaskMeta node={zoomed} org={org} />
        </header>
      )}
      {jump && (
        <JumpBar
          tree={tree}
          zoomId={zoomId}
          fromId={jump.focus?.id ?? null}
          onHit={setJumpHitId}
          scrollTo={scrollToJump}
          onLand={landJump}
          onCancel={cancelJump}
          onLeave={closeJump}
        />
      )}
      <div ref={scrollRef} className="outline-scroll">
        {hasLead && (
          <div ref={leadRef} className="outline-lead">
            <ZoomBody node={zoomed} focused={!!focus && !isNoteFocus(focus) && focus.id === zoomed.id && focus.field === 'body'} onFocus={onRowFocus} />
          </div>
        )}
        <div className="outline-page" style={{ height: virtualizer.getTotalSize() }}>
          {virtualizer.getVirtualItems().map((item) => {
            const { node, depth } = rows[item.index]
            return (
              <div
                key={item.key}
                ref={virtualizer.measureElement}
                data-index={item.index}
                className="outline-item"
                style={{ transform: `translateY(${item.start - leadHeight}px)` }}
              >
                <Row
                  node={node}
                  depth={depth}
                  level={zoomLevel + depth + 1}
                  writing={writing}
                  hasChildren={tree.children(node.id).length > 0}
                  focused={focus?.id === node.id ? (isNoteFocus(focus) ? 'note' : focus.field) : null}
                  focusedEntry={isNoteFocus(focus) && focus.id === node.id ? focus.entryId : null}
                  jumpHit={jumpHitId === node.id}
                  onFocus={onRowFocus}
                />
              </div>
            )
          })}
        </div>
      </div>
      <MobileToolbar />
      {picker !== null &&
        pickerInView &&
        (pickerKind === 'task' ? (
          <Picker key={picker} nodeId={picker} onClose={closePicker} />
        ) : (
          <FocusedPicker key={`${picker}:${pickerKind}`} nodeId={picker} kind={pickerKind} onClose={closePicker} />
        ))}
      {teleport !== null && teleportInView && <TeleportPalette key={teleport} id={teleport} onClose={closeTeleport} />}
      {linkPicker !== null && linkPickerInView && (
        <LinkPicker key={`${linkPicker.id}:${linkPicker.field}:${linkPicker.start}`} state={linkPicker} onClose={closeLinkPicker} />
      )}
    </div>
  )
}

/** Whether a row's laid-out span lies fully inside the scroller's visible span. */
function inViewport(item: { start: number; end: number } | undefined, scroller: HTMLElement | null): boolean {
  if (!item || !scroller) return true
  const top = scroller.scrollTop
  return item.start >= top && item.end <= top + scroller.clientHeight
}

/**
 * The zoomed heading's own prose, in the header, in Writing mode: edited in place, as a row's body is,
 * with the same keys (Opt+Shift+Enter makes the first subheading); empty, a "Write…" to click into.
 */
function ZoomBody({ node, focused, onFocus }: { node: Node; focused: boolean; onFocus: (f: RowFocus) => void }) {
  const store = useStoreContext()
  const navigate = useNavigate()
  const place = (offset: number) => store.setFocus({ id: node.id, field: 'body', offset })
  return (
    <div
      className="outline-zoom-body"
      data-node-id={node.id}
      onKeyDownCapture={(e) => onEmacsKeyDown(e, { store, navigate, node })}
      onKeyDown={(e) => onRowKeyDown(e, { store, navigate, node, depth: 0 })}
    >
      {focused ? (
        <Editable
          text={node.body}
          field="body"
          label="Body"
          className="row-body"
          onText={(body) => store.dispatch({ type: 'setBody', id: node.id, body })}
          onFocus={() => onFocus({ id: node.id, field: 'body' })}
          onLinkTrigger={(start) => store.setLinkPicker({ id: node.id, field: 'body', start })}
        />
      ) : node.body !== '' ? (
        <BodyView
          text={node.body}
          onPlace={place}
          onToggle={(start) => store.dispatch({ type: 'setBody', id: node.id, body: toggleCheckbox(node.body, start) })}
        />
      ) : (
        <div className="row-body row-body--view outline-zoom-placeholder" onMouseDown={(e) => (e.preventDefault(), place(0))}>
          Write…
        </div>
      )}
    </div>
  )
}

function fieldElement(store: Store, root: HTMLElement | null, focus: EditorFocus): HTMLElement | null {
  // The zoomed heading's body lives in the header, outside the scroll container.
  if (!isNoteFocus(focus) && focus.id === store.zoomId) return document.querySelector<HTMLElement>(`.outline-zoom-body ${focusSelector(focus).replace(/^\[data-node-id="[^"]*"\] /, '')}`)
  // The panel's row shows its notes in the panel, outside the scroll container.
  if (isNoteFocus(focus) && focus.id === store.notesPanel) return document.querySelector<HTMLElement>(focusSelector(focus))
  return root?.querySelector<HTMLElement>(focusSelector(focus)) ?? null
}

/** The caret where a focus says: its offset, or the end of a note that has none. */
function placeCaret(el: HTMLElement, focus: EditorFocus) {
  setCaretOffset(el, focus.offset ?? readPlainText(el).length)
}

/** What a row reports when one of its fields takes DOM focus. */
export type RowFocus = { id: string; field: 'title' | 'body' } | { id: string; field: 'note'; entryId: string }
