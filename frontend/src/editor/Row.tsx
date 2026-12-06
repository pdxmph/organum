import { memo, useRef, type PointerEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { archiveOrigin } from '@/model/archive'
import { isDone, type Node } from '@/model/types'
import { useDensity } from '@/density'
import { orgStars, useLook } from '@/look'
import { useStore, useStoreContext } from '@/store/useStore'
import { checkboxTally, headingLinkIds, toggleCheckbox } from './bodyText'
import { BodyView } from './BodyView'
import { TitleView } from './TitleView'
import { useShownTitle } from './useLinkTitles'
import { CheckboxCookie } from './CheckboxCookie'
import { Editable, insertPlainText } from './Editable'
import { openPicker, zoomIn } from './editorActions'
import { LogDrawer } from './LogDrawer'
import type { RowFocus } from './Outline'
import { onRowKeyDown } from './rowKeys'
import { onEmacsKeyDown } from './emacsMode'
import { StateChip } from './StateChip'
import { isSwipeRight } from './swipe'
import { HeadlineTags, PriorityCookie, TaskMeta } from './TaskMeta'

type Props = {
  node: Node
  depth: number
  /** The heading's org level: 1 at the top of the file, whatever the zoom (Org look's stars). Defaults to depth + 1. */
  level?: number
  /** The row is in a Writing mode view, which is always drawn Clean (no Org look). */
  writing?: boolean
  /** Whether the node has live children (so it can fold). */
  hasChildren: boolean
  /** The field of this row that store.focus points at ('note': one of its notes), if any. */
  focused: 'title' | 'body' | 'note' | null
  /** The note that store.focus points at, when it is one of this row's. */
  focusedEntry: string | null
  /** Whether this row is the Jump bar's current hit. */
  jumpHit: boolean
  onFocus: (focus: RowFocus) => void
}

/**
 * One outline row: fold toggle, bullet (zooms in), title and, when it has one
 * or holds the caret, body; then its log drawer when it has notes or the drawer is open.
 */
export const Row = memo(function Row({ node, depth, level = depth + 1, hasChildren, focused, focusedEntry, jumpHit, writing = false, onFocus }: Props) {
  const store = useStoreContext()
  const drawerOpen = useStore(store, (s) => s.openDrawers.has(node.id))
  // Selected so a change to the TODO states (issue #39) restyles the row; isDone reads the same set.
  useStore(store, (s) => s.todoStates)
  const panelOpen = useStore(store, (s) => s.notesPanel === node.id)
  const hasNotes = node.log.some((e) => !e.deleted)
  const navigate = useNavigate()
  // The fold and zoom buttons' labels: the title as shown (heading links by live title).
  const name = useShownTitle(node.title) || 'untitled'
  const folded = hasChildren && node.collapsed
  const { density } = useDensity()
  // Org look (issue #89): drawn as org writes it. Writing mode stays Clean.
  const org = useLook().look === 'org' && !writing
  const stars = orgStars(level)
  const origin = archiveOrigin(node)
  const tally = checkboxTally(node.body)
  const hasMeta = node.priority !== null || node.tags.length > 0 || node.scheduled !== null || node.deadline !== null || (isDone(node.todo) && node.closed !== null)

  // Swipe right zooms in, caret on the first child, as the toolbar's Zoom in does. Touch and pen only; the row's
  // touch-action leaves vertical pans to the browser, which cancels the pointer.
  const swipeFrom = useRef<{ id: number; x: number; y: number } | null>(null)
  const onPointerDown = (e: PointerEvent) => {
    swipeFrom.current = e.pointerType === 'mouse' ? null : { id: e.pointerId, x: e.clientX, y: e.clientY }
  }
  const onPointerUp = (e: PointerEvent) => {
    const from = swipeFrom.current
    swipeFrom.current = null
    if (from && from.id === e.pointerId && isSwipeRight(e.clientX - from.x, e.clientY - from.y)) {
      zoomIn({ store, navigate, focus: { id: node.id, field: 'title', offset: 0 } })
    }
  }

  // Review Focus 1: the first line goes in at the caret; each further
  // non-empty line becomes a following sibling, and the caret ends in the last.
  const pasteIntoTitle = (text: string) => {
    const [first, ...rest] = text.split(/\r\n|\r|\n/)
    if (first) insertPlainText(first)
    let afterId = node.id
    for (const line of rest) {
      if (!line.trim()) continue
      afterId = store.dispatch({ type: 'createSibling', afterId, title: line })?.focus?.id ?? afterId
    }
  }

  return (
    <div
      className={['row', folded && 'row--collapsed', isDone(node.todo) && 'row--done', org && 'row--org', focused && 'row--focused', jumpHit && 'row--jump']
        .filter(Boolean)
        .join(' ')}
      data-node-id={node.id}
      data-todo={node.todo ?? undefined}
      data-depth={depth}
      // --depth: Writing mode indents each level less (index.css).
      // Org look: no indent, the stars carry the level (--level sizes their column, index.css).
      style={{ paddingLeft: org ? 0 : `${depth * 1.5}rem`, ['--depth' as string]: depth, ['--level' as string]: level }}
      onKeyDownCapture={(e) => onEmacsKeyDown(e, { store, navigate, node })}
      onKeyDown={(e) => onRowKeyDown(e, { store, navigate, node, depth })}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (swipeFrom.current = null)}
    >
      <div className="row-line">
        {hasChildren && !org && (
          <button
            type="button"
            className="fold"
            aria-label={`${node.collapsed ? 'Expand' : 'Collapse'} ${name}`}
            aria-expanded={!node.collapsed}
            onClick={() => store.dispatch({ type: 'setCollapsed', id: node.id, collapsed: !node.collapsed })}
          >
            <svg viewBox="0 0 10 10" aria-hidden="true">
              <path d="M3 2 L7 5 L3 8" />
            </svg>
          </button>
        )}
        {org ? (
          <button type="button" className="bullet bullet--stars" aria-label={`Zoom into ${name}`} onClick={() => navigate(`/n/${node.id}`)}>
            <span className="stars-lead" aria-hidden="true">{stars.lead}</span>
            <span className="stars-last" aria-hidden="true">{stars.last}</span>
          </button>
        ) : (
          <button type="button" className="bullet" aria-label={`Zoom into ${name}`} onClick={() => navigate(`/n/${node.id}`)} />
        )}
        <StateChip
          todo={node.todo}
          org={org}
          onCycle={() => store.dispatch({ type: 'cycleTodo', id: node.id })}
          // The picker is for this row; the caret (store.focus) stays wherever it is, and closing returns it there.
          onMenu={() => openPicker({ store, navigate, focus: { id: node.id, field: 'title', offset: 0 } })}
        />
        <PriorityCookie node={node} org={org} />
        {/* A title holding a heading link draws it (live title) while it does not hold the caret. */}
        {focused !== 'title' && headingLinkIds(node.title).length > 0 ? (
          <TitleView text={node.title} onPlace={(offset) => store.setFocus({ id: node.id, field: 'title', offset })} />
        ) : (
          <Editable
            text={node.title}
            field="title"
            label="Title"
            className="row-title"
            onText={(title) => store.dispatch({ type: 'setTitle', id: node.id, title })}
            onFocus={() => onFocus({ id: node.id, field: 'title' })}
            onPasteText={pasteIntoTitle}
            onLinkTrigger={(start) => store.setLinkPicker({ id: node.id, field: 'title', start })}
          />
        )}
        <CheckboxCookie tally={tally} org={org} />
        <HeadlineTags node={node} org={org} />
        {/* Calm: the planning stamps join the line (shown on hover or focus, so the row's height never changes)
            and a dot marks a row with hidden metadata. */}
        {density === 'calm' && <TaskMeta node={node} inline org={org} />}
        {density === 'calm' && (hasMeta || hasNotes) && <span className="row-meta-dot" aria-hidden="true" />}
        {/* Org look: a folded heading ends in org's ellipsis, which unfolds it (the fold toggle's job in Clean). */}
        {org && folded && (
          <button
            type="button"
            className="org-ellipsis"
            aria-label={`Expand ${name}`}
            aria-expanded={false}
            onClick={() => store.dispatch({ type: 'setCollapsed', id: node.id, collapsed: false })}
          >
            ...
          </button>
        )}
      </div>
      {density === 'full' && <TaskMeta node={node} org={org} />}
      {/* Issue #84: an archived row says where it came from, in Calm and Full alike. */}
      {origin && <div className="row-origin">{origin}</div>}
      {/* The body is plain text while it holds the caret, rendered markup otherwise. */}
      {focused === 'body' ? (
        <Editable
          text={node.body}
          field="body"
          label="Body"
          className="row-body"
          onText={(body) => store.dispatch({ type: 'setBody', id: node.id, body })}
          onFocus={() => onFocus({ id: node.id, field: 'body' })}
          onLinkTrigger={(start) => store.setLinkPicker({ id: node.id, field: 'body', start })}
        />
      ) : (
        node.body !== '' && (
          <BodyView
            text={node.body}
            onPlace={(offset) => store.setFocus({ id: node.id, field: 'body', offset })}
            onToggle={(start) => store.dispatch({ type: 'setBody', id: node.id, body: toggleCheckbox(node.body, start) })}
          />
        )
      )}
      {(hasNotes || drawerOpen) && (
        <LogDrawer
          node={node}
          open={drawerOpen}
          rowFocused={focused !== null}
          focusedEntry={focusedEntry}
          onFocus={onFocus}
          entriesHidden={panelOpen}
        />
      )}
    </div>
  )
})
