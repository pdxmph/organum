import { useEffect, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useDensity, type Density } from '@/density'
import { setKeyBindings, useKeyBindings, type KeyBindings } from '@/editor/emacsMode'
import { START_VIEWS, setStartView, useStartView, type StartView } from '@/startView'
import { today } from '@/model/orgDate'
import { useStore, useStoreContext } from '@/store/useStore'
import { markOnboarded } from './onboarded'
import { addSample } from './sample'
import { useViewFocus } from '@/viewFocus'
import { copyFor, parseInline } from './copy'

/** Where to learn org-mode itself (Mike, issue #10). */
export const ORG_LEARN_URL = 'https://orgreps.puddingtime.net'

/** Running as an installed app (home screen, or a desktop PWA window): the install step has nothing to say. */
export function runningInstalled(): boolean {
  try {
    if (window.matchMedia?.('(display-mode: standalone)').matches) return true
  } catch {
    // No matchMedia.
  }
  return (navigator as Navigator & { standalone?: boolean }).standalone === true
}

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

/** One line of copy, with its `keys`, **bold** and [links]. */
export function Prose({ text }: { text: string }) {
  return (
    <>
      {parseInline(text).map((p, i) =>
        p.kind === 'key' ? (
          <kbd key={i}>{p.text}</kbd>
        ) : p.kind === 'bold' ? (
          <strong key={i}>{p.text}</strong>
        ) : p.kind === 'link' ? (
          <a key={i} href={p.href} target="_blank" rel="noopener">
            {p.text}
          </a>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  )
}

const paras = (ps: string[]) => ps.map((p, i) => <p key={i}><Prose text={p} /></p>)

/** What a choice shows besides its words (the metadata step's sample rows). */
const EXTRAS: Record<string, ReactNode> = {
  calm: <span className="welcome-sample">TODO Call the plumber</span>,
  full: <span className="welcome-sample">TODO [#A] Call the plumber :home: SCHEDULED Mon 30 Nov</span>,
}

type Step = { id: string; choice?: { value: string; onChange: (v: string) => void } }

function StepBody({ id, choice }: Step) {
  const c = copyFor(id)
  return (
    <>
      {paras(c.intro)}
      {choice && c.options.length > 0 && (
        <fieldset className="welcome-choice">
          <legend className="sr-only">{c.title}</legend>
          {c.options.map((o) => (
            <label key={o.id} className="welcome-option" data-checked={choice.value === o.id || undefined}>
              <input type="radio" name={id} value={o.id} checked={choice.value === o.id} onChange={() => choice.onChange(o.id)} />
              <span>
                <strong>{o.label}</strong>
                {o.note.map((n, i) => (
                  <span key={i} className="welcome-note">
                    <Prose text={n} />
                  </span>
                ))}
                {EXTRAS[o.id]}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {paras(c.footer)}
    </>
  )
}

/** The first-run welcome (/welcome, issue #10): sets this device's settings as it explains the app. Settings can run it again. */
export function Welcome() {
  const navigate = useNavigate()
  const store = useStoreContext()
  const empty = useStore(store, (s) => s.tree.children(null).length === 0)
  const { density, set: setDensity } = useDensity()
  const keys = useKeyBindings()
  const startView = useStartView()
  const [sample, setSample] = useState<boolean>(empty)
  const [at, setAt] = useState(0)
  const [installed] = useState(runningInstalled)
  // A page with no field: it takes focus so keys (Escape, the Opt chords) land without a click (issue #11).
  const pageRef = useViewFocus<HTMLElement>()

  const startPath = START_VIEWS.find((v) => v.id === startView)!.path
  const leave = (to: string) => {
    markOnboarded()
    navigate(to, { replace: true })
  }
  const finish = () => {
    const id = sample ? addSample(store, today()) : null
    leave(id ? `/n/${id}` : startPath)
  }
  const skip = () => leave(startPath)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key !== 'Escape') return
      e.preventDefault()
      skip()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const steps: Step[] = [
    { id: 'hello' },
    { id: 'density', choice: { value: density, onChange: (v) => setDensity(v as Density) } },
    { id: 'keys', choice: { value: keys, onChange: (v) => setKeyBindings(v as KeyBindings) } },
    { id: 'start', choice: { value: startView, onChange: (v) => setStartView(v as StartView) } },
    { id: 'writing' },
    ...(installed ? [] : [{ id: isIOS() ? 'install-ios' : 'install-other' }]),
    { id: 'sample', choice: { value: sample ? 'yes' : 'no', onChange: (v) => setSample(v === 'yes') } },
    { id: 'done' },
  ]

  const step = steps[Math.min(at, steps.length - 1)]
  const last = at >= steps.length - 1
  return (
    <main className="help welcome" aria-labelledby="welcome-title" ref={pageRef} tabIndex={-1} data-view-focus>
      <header className="help-header">
        <h1 id="welcome-title">{copyFor(step.id).title}</h1>
        <button type="button" className="help-close" onClick={skip}>
          Skip
        </button>
      </header>
      <p className="help-note welcome-progress" aria-label={`Step ${at + 1} of ${steps.length}`}>
        {steps.map((s, i) => (
          <span key={s.id} className="welcome-dot" data-on={i === at || undefined} />
        ))}
      </p>
      <section className="help-setting welcome-body">
        <StepBody {...step} />
      </section>
      <footer className="welcome-nav">
        <button type="button" onClick={() => setAt(at - 1)} disabled={at === 0}>
          Back
        </button>
        {last ? (
          <button type="button" className="welcome-primary" onClick={finish}>
            Start
          </button>
        ) : (
          <button type="button" className="welcome-primary" onClick={() => setAt(at + 1)}>
            Next
          </button>
        )}
      </footer>
    </main>
  )
}
