import { isApple, keyLabel } from '@/keyLabels'
import source from './welcome.md?raw'

/** One step's words, read from welcome.md (issue #10): Mike edits that file, not this code. */
export type StepCopy = {
  title: string
  intro: string[]
  options: Array<{ id: string; label: string; note: string[] }>
  footer: string[]
}

const paragraphs = (lines: string[]) =>
  lines
    .join('\n')
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean)

/** Reads the copy file: `## id` steps, a `# ` title, paragraphs, `### id: Label` choices, `---` ending them. */
export function parseCopy(text: string): Record<string, StepCopy> {
  const out: Record<string, StepCopy> = {}
  const body = text.replace(/<!--[\s\S]*?-->/g, '')
  for (const chunk of body.split(/^## /m).slice(1)) {
    const [head, ...rest] = chunk.split('\n')
    const id = head.trim()
    const step: StepCopy = { title: '', intro: [], options: [], footer: [] }
    let part: 'intro' | 'option' | 'footer' = 'intro'
    let buf: string[] = []
    const flush = () => {
      const ps = paragraphs(buf)
      buf = []
      if (part === 'intro') step.intro.push(...ps)
      else if (part === 'footer') step.footer.push(...ps)
      else step.options[step.options.length - 1].note.push(...ps)
    }
    for (const line of rest) {
      const title = /^# (.*)$/.exec(line)
      const option = /^### ([\w-]+):\s*(.*)$/.exec(line)
      if (title && !step.title) step.title = title[1].trim()
      else if (option) {
        flush()
        part = 'option'
        step.options.push({ id: option[1], label: option[2].trim(), note: [] })
      } else if (/^---\s*$/.test(line)) {
        flush()
        part = 'footer'
      } else buf.push(line)
    }
    flush()
    out[id] = step
  }
  return out
}

export const COPY = parseCopy(source)

/**
 * A paragraph for this keyboard (issue #33): one opening "[mac] " shows only on Apple devices, one
 * opening "[other] " only elsewhere, each as written; every other paragraph says Alt for Opt off Apple.
 */
function forKeyboard(ps: string[], apple: boolean): string[] {
  return ps.flatMap((p) => {
    const only = /^\[(mac|other)\]\s*/.exec(p)
    if (!only) return [keyLabel(p, apple)]
    return (only[1] === 'mac') === apple ? [p.slice(only[0].length)] : []
  })
}

/** A step's words for this keyboard; a step missing from the file shows its id, so a typo is visible rather than blank. */
export function copyFor(id: string, apple: boolean = isApple()): StepCopy {
  const c = COPY[id]
  if (!c) return { title: id, intro: [], options: [], footer: [] }
  return {
    title: keyLabel(c.title, apple),
    intro: forKeyboard(c.intro, apple),
    options: c.options.map((o) => ({ ...o, label: keyLabel(o.label, apple), note: forKeyboard(o.note, apple) })),
    footer: forKeyboard(c.footer, apple),
  }
}

export type Inline = { kind: 'text' | 'key' | 'bold'; text: string } | { kind: 'link'; text: string; href: string }

/** The copy's inline marks: `key`, **bold**, [text](url). */
export function parseInline(s: string): Inline[] {
  const out: Inline[] = []
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g
  let at = 0
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m.index > at) out.push({ kind: 'text', text: s.slice(at, m.index) })
    if (m[1] !== undefined) out.push({ kind: 'key', text: m[1] })
    else if (m[2] !== undefined) out.push({ kind: 'bold', text: m[2] })
    else out.push({ kind: 'link', text: m[3], href: m[4] })
    at = m.index + m[0].length
  }
  if (at < s.length) out.push({ kind: 'text', text: s.slice(at) })
  return out
}
