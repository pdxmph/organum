import { useEffect } from 'react'
import { keyLabel } from '@/keyLabels'
import { useLocation, useNavigate } from 'react-router-dom'
import { useDensity } from '@/density'
import { useLook } from '@/look'
import { THEMES, useTheme, type Theme } from '@/theme'
import { FAMILIES, ROLES, SIZES, isDefault, useTypography, type Family } from '@/typography'
import { OrgData } from '@/help/OrgData'
import { Storage } from './Storage'
import { leaderNotation, setKeyBindings, setWhichKey, useKeyBindings, useLeader, useWhichKeySetting, type KeyBindings } from '@/editor/emacsMode'
import { ArchiveSetting } from './ArchiveSetting'
import { ExperimentsSetting } from './ExperimentsSetting'
import { LeaderField } from './LeaderField'
import { StatesSettings } from './StatesSettings'
import { LINE_SPACINGS, WIDTHS, useWritingLayout, type WritingWidth } from '@/writing/layout'
import { useViewFocus } from '@/viewFocus'
import { START_VIEWS, setStartView, useStartView, type StartView } from '@/startView'
import { ORG_LEARN_URL } from '@/onboarding/Welcome'

/** Is this Opt+, (by key code: Opt rewrites the key)? Opens Settings, and closes it from there. */
export function isSettingsKey(e: KeyboardEvent): boolean {
  return e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'Comma'
}

/** The settings page (/settings): Escape, Opt+, or Close goes back where it was opened from. */
export function SettingsPage() {
  const navigate = useNavigate()
  // A fresh load straight onto /settings ('default' key) goes to the agenda.
  const { key } = useLocation()
  const back = () => (key === 'default' ? navigate('/') : navigate(-1))
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      if (e.key === 'Escape' || isSettingsKey(e)) {
        e.preventDefault()
        back()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  return <Settings onClose={back} />
}

/** Every per-device setting: metadata, theme, fonts, and the org file in and out. */
export function Settings({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const { density, toggle } = useDensity()
  const { look, set: setLook } = useLook()
  const { theme, setTheme } = useTheme()
  const { typography, setRole, reset } = useTypography()
  const { layout, setLayout } = useWritingLayout()
  const keys = useKeyBindings()
  const whichKey = useWhichKeySetting()
  const leader = useLeader()
  const startView = useStartView()
  const pageRef = useViewFocus<HTMLElement>()
  return (
    <main className="help settings" aria-labelledby="settings-title" ref={pageRef} tabIndex={-1} data-view-focus>
      <header className="help-header">
        <h1 id="settings-title">Settings</h1>
        <button type="button" className="help-close" onClick={onClose}>
          Close
        </button>
      </header>
      <p className="help-note">
        Settings are kept on this device, except States, which go with the outline. <kbd>{keyLabel('Opt+,')}</kbd> opens and
        closes this page.
      </p>
      <section className="help-setting">
        <h2>Metadata</h2>
        <p>
          {/* Both choices on show, the current one pressed: a button labelled with its own state read as an action. */}
          <span className="segmented" role="radiogroup" aria-label="Metadata">
            {(['calm', 'full'] as const).map((d) => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={density === d}
                onClick={() => density !== d && toggle()}
              >
                {d === 'calm' ? 'Calm' : 'Full'}
              </button>
            ))}
          </span>{' '}
          {density === 'calm'
            ? 'Rows show their state; priority, tags and dates appear on hover or on the row you are editing. Notes fold to a line.'
            : 'Rows show everything, always.'}{' '}
          <kbd>{keyLabel('Opt+M')}</kbd> flips it.
        </p>
      </section>
      <section className="help-setting">
        <h2>Look</h2>
        <p>
          <span className="segmented" role="radiogroup" aria-label="Look">
            {(['clean', 'org'] as const).map((l) => (
              <button key={l} type="button" role="radio" aria-checked={look === l} onClick={() => setLook(l)}>
                {l === 'clean' ? 'Clean' : 'Org'}
              </button>
            ))}
          </span>{' '}
          {look === 'clean'
            ? 'Bullets, state chips and plain words.'
            : 'The outline as org writes it: stars, bare keywords, [#A], [2/3], :tags: and planning lines. Writing mode stays clean.'}{' '}
          <kbd>{keyLabel('Opt+Shift+M')}</kbd> flips it.
        </p>
      </section>
      <StatesSettings />
      <section className="help-setting">
        <h2>Theme</h2>
        <p>
          <select aria-label="Theme" value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
            {THEMES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>{' '}
          Paper follows the system's light and dark; the others are fixed. <kbd>{keyLabel('Opt+Shift+H')}</kbd> cycles it.
        </p>
      </section>
      <section className="help-setting">
        <h2>Text</h2>
        <div className="settings-type">
          {ROLES.map((r) => (
            <div key={r.id} className="settings-type-row">
              <span className="settings-type-name">
                {r.name} <span className="settings-type-hint">{r.hint}</span>
              </span>
              <select
                aria-label={`${r.name} font`}
                value={typography[r.id].family}
                onChange={(e) => setRole(r.id, { family: e.target.value as Family })}
              >
                {FAMILIES.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
              <select
                aria-label={`${r.name} size`}
                value={typography[r.id].size ?? ''}
                onChange={(e) => setRole(r.id, { size: e.target.value === '' ? null : Number(e.target.value) })}
              >
                <option value="">Default size</option>
                {SIZES.map((s) => (
                  <option key={s} value={s}>
                    {s} px
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        <p>
          <button type="button" onClick={reset} disabled={isDefault(typography)}>
            Reset
          </button>{' '}
          Default is Inter for headings and iA Writer Quattro for the rest, at the sizes the app has always used.
        </p>
      </section>
      <section className="help-setting">
        <h2>Start</h2>
        <p>
          <select aria-label="Open on" value={startView} onChange={(e) => setStartView(e.target.value as StartView)}>
            {START_VIEWS.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>{' '}
          The view the app opens on. A link to a heading or a view still opens there.
        </p>
      </section>
      <section className="help-setting">
        <h2>Keys</h2>
        <p>
          <select aria-label="Key bindings" value={keys} onChange={(e) => setKeyBindings(e.target.value as KeyBindings)}>
            <option value="organon">Organon</option>
            <option value="emacs">Emacs (org-mode)</option>
            <option value="doom">Doom (Emacs + leader)</option>
          </select>{' '}
          {keyLabel(keys === 'emacs'
            ? "In a row, org-mode's keys: prefix chords (C-c C-t), Option as Meta, an echo line at the bottom, C-g to cancel, C-h b for the list. Organon's Opt chords still work with no row focused."
            : keys === 'doom'
              ? `Emacs's keys, plus Doom's leader (${leaderNotation(leader)}) from anywhere: ${leaderNotation(leader)} then a key opens a menu of what can follow (m for org, o to open a view, t to toggle, h b for the list).`
              : "Organon's own keys (Opt chords). Emacs (org-mode) gives a row org's bindings instead; Doom adds a leader key and its menus.")}{' '}
          To learn org-mode itself: <a href={ORG_LEARN_URL} target="_blank" rel="noopener">orgreps.puddingtime.net</a>.
        </p>
        {keys === 'emacs' && (
          <p>
            <label>
              <input type="checkbox" checked={whichKey} onChange={(e) => setWhichKey(e.target.checked)} /> Show the keys that can follow a
              prefix (which-key)
            </label>
          </p>
        )}
        {keys === 'doom' && (
          <p>
            <LeaderField />
          </p>
        )}
      </section>
      <section className="help-setting">
        <h2>Writing</h2>
        <p>
          <select aria-label="Text width" value={layout.width} onChange={(e) => setLayout({ width: e.target.value as WritingWidth })}>
            {WIDTHS.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>{' '}
          <select
            aria-label="Line spacing"
            value={layout.lineSpacing}
            onChange={(e) => setLayout({ lineSpacing: Number(e.target.value) })}
          >
            {LINE_SPACINGS.map((l) => (
              <option key={l} value={l}>
                {l.toFixed(1)} spacing
              </option>
            ))}
          </select>{' '}
          Writing mode only: the column's width, in characters of the Notes font, and the prose's line spacing.
          Zoom into a heading and press <kbd>{keyLabel('Opt+W')}</kbd> to write in it.
        </p>
      </section>
      <ExperimentsSetting />
      <section className="help-setting">
        <h2>Storage</h2>
        <Storage />
      </section>
      <section className="help-setting">
        <h2>Archive</h2>
        <ArchiveSetting />
      </section>
      <section className="help-setting">
        <h2>Data</h2>
        <OrgData />
      </section>
      <section className="help-setting">
        <h2>Welcome</h2>
        <p>
          <button type="button" onClick={() => navigate('/welcome')}>
            Run the welcome again
          </button>{' '}
          The first-run tour: Calm or Full, keys, the start page, Writing mode, installing, and a sample outline to play with.
        </p>
      </section>
    </main>
  )
}
