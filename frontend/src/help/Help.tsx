import { useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { EMACS_BINDINGS, emacsNotation } from '@/editor/emacs'
import { useKeyBindings } from '@/editor/emacsMode'
import { useViewFocus } from '@/viewFocus'

type Key = [keys: string, action: string]

const DESKTOP: Key[] = [
  ['Enter', 'new row below; on a row with open children, their first; mid-title, splits it'],
  ['Opt+Shift+Enter', 'new row below with the same TODO state'],
  ['Shift+Enter / Ctrl+O', 'edit the body'],
  ['- [ ] in a body', 'a checkbox item; Enter adds the next, Opt+X ticks it; the heading shows [done/total]'],
  ['[[ in a title or body', 'link to a heading: pick it, Enter; the link shows its live title, a click opens it'],
  ['Tab / Shift+Tab', 'indent / outdent'],
  ['Opt+Up / Opt+Down', 'move the row up / down'],
  ['Opt+Enter or Cmd+Enter / Escape', 'zoom in / out (Escape from a body: back to the title)'],
  ['Opt+W', 'Writing mode for the zoomed heading and everything under it: Enter at a title\'s end goes into its prose; in prose Opt+Enter is the next heading and Opt+Shift+Enter a subheading'],
  ['Opt+Shift+P', 'preview the zoomed heading as a document, with Copy Markdown and Save .md'],
  ['Cmd+B / I / E', '*bold*, /italic/, ~code~: wrap or unwrap the selection, or insert the pair'],
  ['Opt+. / Opt+Shift+.', 'fold / unfold the row; fold all / unfold all in the view (hold the Fold button on touch)'],
  ['Opt+T', 'cycle none → TODO → DONE → none'],
  ['Opt+1 / 2 / 3', 'priority A / B / C; the same key again clears it'],
  ['Opt+K', 'task picker: priority, tags, scheduled, deadline, state'],
  ['Opt+Shift+K', 'teleport: move the row (and its children) under a heading picked by fuzzy search; the caret stays put, on the row after'],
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
  ['Opt+Shift+H', 'cycle the theme: Paper, Monokai Ristretto, Things Light, Things Dark, Things Black, Catppuccin Mocha, Catppuccin Latte'],
  ['Opt+H', 'these keys, docked beside the view (Opt+H or Escape closes them)'],
  ['Opt+,', 'Settings: Calm / Full, theme, fonts, org import / export'],
]

/** The Emacs table, as the keys panel lists it (aliases left out). */
const EMACS_KEYS: Key[] = EMACS_BINDINGS.filter((b) => b.label !== null).map((b) => [emacsNotation(b.sequence), b.label!])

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
  ['Task button', 'open the task picker'],
  ['Note button', 'add a dated note to the row (opens its log drawer)'],
  ['Hold Fold', 'fold all in the view; with nothing open, unfold all (also ⇈ / ⇊ in the Views nav)'],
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

/** The key reference: the key tables, and a link to Settings. As a page it closes itself on Escape and Opt+H. */
export function Help({ onClose, panel = false }: Props) {
  const keys = useKeyBindings()
  // The page takes focus; the docked panel leaves it with the view.
  const pageRef = useViewFocus<HTMLElement>()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (panel && (e.defaultPrevented || isTypingTarget(e.target))) return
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
      <p className="help-note">
        Calm / Full, the theme, fonts and org import / export are in{' '}
        <Link to="/settings" onClick={panel ? onClose : undefined}>
          Settings
        </Link>{' '}
        (<kbd>Opt+,</kbd>).
      </p>
      {keys === 'emacs' && (
        <>
          <Section title="Emacs keys (in a row)" keys={EMACS_KEYS} />
          <p className="help-note">
            Option is Meta. These work in Safari and Chrome on the Mac; on Windows and Linux the browser keeps Ctrl+N, Ctrl+T and
            Ctrl+W for itself. The keys below still work with no row focused.
          </p>
        </>
      )}
      <Section title="Keyboard" keys={DESKTOP} />
      <Section title="Mouse" keys={MOUSE} />
      <Section title="Phone" keys={PHONE} />
      <p className="help-note">
        Views: Agenda (overdue, today, the week), Open (open tasks by top-level item), Log (every note, newest first), Outline (everything).
      </p>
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
