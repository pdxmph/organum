import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useCoarsePointer } from '@/editor/coarsePointer'
import { getCaretOffset } from '@/editor/caret'
import { EMACS_BINDINGS, doomLeader, emacsNotation, type EKey } from '@/editor/emacs'
import { useKeyBindings, useLeader } from '@/editor/emacsMode'
import { filterKeys, type Key, type KeySection } from '@/help/keysSearch'
import { keyLabel, optKeyNote } from '@/keyLabels'
import { isNoteFocus, type EditorFocus } from '@/store/store'
import { useStoreContext } from '@/store/useStore'
import { useViewFocus } from '@/viewFocus'

const DESKTOP: Key[] = [
  ['Enter', 'new row below; on a row with open children, their first; mid-title, splits it'],
  ['Opt+Shift+Enter', 'new row below with the same TODO state'],
  ['Shift+Enter / Ctrl+O', 'edit the body'],
  ['- [ ] in a body', 'a checkbox item; Enter adds the next, Opt+X ticks it; the heading shows [done/total]'],
  ['| in a body', 'an org table: Tab aligns it and goes to the next cell (a new row past the end), Shift+Tab back, Enter down a row, Opt+X realigns; |- then Tab draws a rule'],
  ['[[ in a title or body', 'link to a heading: pick it, Enter; the link shows its live title, a click opens it'],
  ['Tab / Shift+Tab', 'indent / outdent'],
  ['Opt+Up / Opt+Down', 'move the row up / down'],
  ['Opt+Enter or Cmd+Enter / Escape', 'zoom in / out (Escape from a body: back to the title; from Writing mode\'s opening prose, or with no row focused: out, onto the heading)'],
  ['Opt+W', 'Writing mode for the zoomed heading and everything under it: Enter at a title\'s end goes into its prose; in prose Opt+Enter is the next heading and Opt+Shift+Enter a subheading'],
  ['Opt+Shift+P', 'preview the zoomed heading as a document, with Copy Markdown and Save .md'],
  ['Cmd+S / Cmd+Shift+S', 'save / save as: the outline as one .org file (in Chrome and Edge, later saves write the same file; in Safari each is a new download)'],
  ['Cmd+B / I / E', '*bold*, /italic/, ~code~: wrap or unwrap the selection, or insert the pair'],
  ['Opt+. / Opt+Shift+.', 'fold / unfold the row; fold all / unfold all in the view (Fold all in the toolbar’s More menu on touch)'],
  ['Opt+T', 'cycle none → first active state → first closed state → none (Settings > States)'],
  ['Opt+1 / 2 / 3', 'priority A / B / C; the same key again clears it'],
  ['Opt+K', 'task picker: priority, tags, scheduled, deadline, state'],
  ['Opt+S / Opt+D', 'schedule / deadline: type a date as org reads one (fri, +3d, dec 15, 2pm) or pick a day; Shift+arrows step a day or a week; Enter sets it, Enter on an empty field removes it'],
  ['Opt+Q', 'tags: Tab completes from the outline\'s tags, Backspace removes the last; Enter sets them'],
  ['Opt+Shift+T', 'state: each state\'s letter sets it (Space for none), or arrows and Enter'],
  ['Opt+Shift+K', 'teleport: move the row (and its children) under a heading picked by fuzzy search; the caret stays put, on the row after'],
  ['Opt+Shift+A', 'archive: file the row (and its children) under the archive heading, inside copies of the headings it sat under, stamped as org stamps it; on an archived row, restore it to where it came from'],
  ['Opt+J', 'add a dated note to the row (opens its log drawer)'],
  ['Opt+Shift+J', 'show / hide the row\'s notes'],
  ['Ctrl+Opt+J', 'the row\'s notes in a panel beside the view (every note, editable; Escape or Ctrl+Opt+J closes)'],
  ['Backspace on an empty row', 'delete it'],
  ['Opt+Shift+Backspace', 'delete the row with its children'],
  ['Opt+Z / Opt+Shift+Z', 'undo / redo (Cmd+Z works too)'],
  ['Opt+A / P / L', 'Agenda / Open (pending) tasks / the List (outline)'],
  ['Opt+Shift+[ / ]', 'previous / next view'],
  ['Opt+Shift+/', 'search: fuzzy over headings; Tab flips to everything (body lines show under their heading)'],
  ['Opt+/', 'jump to a heading: type to move the outline to the first match (Opt+/ or ↓ next, ↑ previous, Enter lands and unfolds the hit, Opt+Enter zooms into it, Escape returns)'],
  ['Opt+M', 'metadata: calm / full'],
  ['Opt+Shift+M', 'look: clean / org (stars, keywords, [#A], :tags: and planning lines, as org writes them)'],
  ['Opt+Shift+H', 'cycle the theme: Paper, Monokai Ristretto, Things Light, Things Dark, Things Black, Catppuccin Mocha, Catppuccin Latte'],
  ['Opt+H', 'these keys, docked beside the view (Opt+H or Escape closes them)'],
  ['Opt+,', 'Settings: Calm / Full, theme, fonts, org import / export'],
]

const EMACS_TITLE = 'Emacs keys (in a row)'

/** The Emacs table, as the keys panel lists it (aliases left out). */
const EMACS_KEYS: Key[] = EMACS_BINDINGS.filter((b) => b.label !== null).map((b) => [emacsNotation(b.sequence), b.label!])

/** Doom's leader keys under the leader Settings chose (issue #27). */
const leaderKeys = (leader: EKey): Key[] => doomLeader(leader).map((b) => [emacsNotation(b.sequence), b.label!])

const MOUSE: Key[] = [
  ['Click the bullet', 'zoom in'],
  ['Click the state chip', 'cycle its state'],
  ['Click a checkbox in a note', 'tick / untick it'],
  ['Click a tag', 'its tag page: everything carrying the tag'],
  ['Right-click the state chip', 'open the task picker'],
]

const PHONE: Key[] = [
  ['Swipe a row right', 'zoom in'],
  ['TODO button', 'cycle the state; hold it for a new row with the same state'],
  ['More button', 'Undo, Task picker, Teleport, Add note, Fold, Fold all, Zoom in, Delete'],
  ['Add note (More)', 'a dated note on the row (opens its log drawer)'],
  ['Fold all (More)', 'fold all in the view; with nothing open, unfold all (also the fold button in the Views nav)'],
  ['Done', 'put the keyboard away'],
]

/** A field or editable the user is typing in: the panel leaves its Escape to that. */
function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)
  )
}

/** The key reference as its own page (/help): the phone reaches it from the Views nav. Escape, Opt+H or Close returns. */
export function HelpPage() {
  const navigate = useNavigate()
  // Back to where it was opened from; a fresh load straight onto /help ('default' key) goes to the agenda.
  const { key } = useLocation()
  const back = () => (key === 'default' ? navigate('/') : navigate(-1))
  return <Help onClose={back} />
}

type Props = {
  onClose: () => void
  /** Docked over the view (Opt+H on the desktop): the view keeps working; Escape closes it only when nothing is being typed, and the shell owns Opt+H. */
  panel?: boolean
}

/**
 * The docked panel hands the keyboard back when it closes (issue #24): to the row that had the caret
 * when it opened, at the caret's place, or else to whatever held focus then. Not when focus has
 * moved somewhere on purpose meanwhile (a click in the view).
 */
function useGiveFocusBack(panel: boolean) {
  const store = useStoreContext()
  // Read at the first render, before the search field takes the caret (an effect runs twice in
  // StrictMode, the second time with the field already focused). No writes here: the caret is read
  // from the field, as liveFocus would.
  const [back] = useState(() => {
    if (!panel) return null
    const held = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const cur = store.focus
    // A row's caret only when a row's field really holds the keyboard; store.focus can lag a frame.
    const row: EditorFocus | null =
      cur && held?.matches('[data-field]') ? (isNoteFocus(cur) ? cur : { ...cur, offset: getCaretOffset(held) }) : null
    return { held, row }
  })
  useEffect(() => {
    if (!back) return
    // The row lets go of the caret, or the outline would put it back over the search field.
    if (back.row) store.setFocus(null)
    return () => {
      // Focus somewhere on purpose (a click in the view, or StrictMode's rehearsal with the field focused): leave it.
      const active = document.activeElement
      if (active && active !== document.body && active.isConnected) return
      const row = back.row
      const node = row ? store.tree.nodes.get(row.id) : undefined
      // A fresh object, so the outline's focus effect places the caret (and DOM focus) again.
      if (row && node && node.deleted_at === null) store.setFocus({ ...row })
      else if (back.held?.isConnected) back.held.focus({ preventScroll: true })
    }
  }, [back, store])
}

/**
 * The key reference: a search field over the key tables, and a link to Settings. As a page it closes
 * itself on Escape and Opt+H. The field takes the caret on arrival, except on a touch screen, where
 * that would put the keyboard up over the list. In the field Escape clears the search, then closes.
 */
export function Help({ onClose, panel = false }: Props) {
  const keys = useKeyBindings()
  const leader = useLeader()
  const coarse = useCoarsePointer()
  const [query, setQuery] = useState('')
  // The page takes focus; the docked panel leaves it with the view.
  const pageRef = useViewFocus<HTMLElement>()
  const searchRef = useRef<HTMLInputElement>(null)
  useGiveFocusBack(panel)
  useEffect(() => {
    if (!coarse) searchRef.current?.focus({ preventScroll: true })
    // Only on arrival: a finger moving to a mouse later doesn't take the caret.
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented || (panel && isTypingTarget(e.target))) return
        e.preventDefault()
        onClose()
      } else if (!panel && e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyH') {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const sections: KeySection[] = [
    ...(keys === 'doom' ? [{ title: 'Leader (from anywhere)', keys: leaderKeys(leader) }] : []),
    ...(keys !== 'organon' ? [{ title: EMACS_TITLE, keys: EMACS_KEYS }] : []),
    { title: 'Keyboard', keys: DESKTOP },
    { title: 'Mouse', keys: MOUSE },
    { title: 'Phone', keys: PHONE },
  ]
  const searching = query.trim() !== ''
  // Off the Mac, Opt reads Alt (issue #33); search still finds either word.
  const labelled = sections.map((s) => ({ ...s, keys: s.keys.map(([k, action]): Key => [keyLabel(k), keyLabel(action)]) }))
  const shown = filterKeys(labelled, query)
  const Root = panel ? 'aside' : 'main'
  return (
    <Root
      className={panel ? 'help help--panel side-panel' : 'help'}
      aria-labelledby="help-title"
      {...(panel ? {} : { ref: pageRef, tabIndex: -1, 'data-view-focus': true })}
    >
      <header className="help-header">
        <h1 id="help-title">Keys</h1>
        <button type="button" className="help-close" onClick={onClose}>
          Close
        </button>
      </header>
      <input
        ref={searchRef}
        type="search"
        className="help-search"
        placeholder="Find a key or command"
        aria-label="Find a key or command"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          e.preventDefault()
          if (query !== '') setQuery('')
          else onClose()
        }}
      />
      {!searching && <p className="help-note help-opt">{optKeyNote()}</p>}
      {!searching && (
        <p className="help-note">
          Calm / Full, the theme, fonts and org import / export are in{' '}
          <Link to="/settings" onClick={panel ? onClose : undefined}>
            Settings
          </Link>{' '}
          (<kbd>{keyLabel('Opt+,')}</kbd>).
        </p>
      )}
      {shown.length === 0 && <p className="help-none">No keys match</p>}
      {shown.map((section) => (
        <div key={section.title}>
          <Section title={section.title} keys={section.keys} />
          {section.title === EMACS_TITLE && !searching && (
            <p className="help-note">
              {keyLabel('Option')} is Meta. These work in Safari and Chrome on the Mac; on Windows and Linux the browser keeps Ctrl+N, Ctrl+T and
              Ctrl+W for itself. The keys below still work with no row focused.
            </p>
          )}
        </div>
      ))}
      {!searching && (
        <p className="help-note">
          Views: Agenda (overdue, today, the week), Open (open tasks by top-level item), Log (every note, newest first), Outline (everything).
        </p>
      )}
    </Root>
  )
}

function Section({ title, keys }: { title: string; keys: Key[] }) {
  return (
    <section>
      <h2>{title}</h2>
      <dl className="help-keys">
        {keys.map(([k, action]) => (
          <div key={k}>
            <dt>
              <kbd>{k}</kbd>
            </dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
