import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useStore, useStoreContext } from '@/store/useStore'
import { useViewFocus } from '@/viewFocus'
import { exportBlocks, exportMarkdown, markdownFileName } from './markdownExport'

/**
 * Preview as Document (/n/:id/preview, Opt+Shift+P): the zoomed heading as one read-only page, following
 * its edits live, with Copy Markdown and Save .md. TODO states, priorities, tags, dates and log notes
 * are left out, as in the Markdown. Escape, Opt+Shift+P or Back returns to the heading.
 */
export function PreviewPage() {
  const { id = '' } = useParams()
  const store = useStoreContext()
  const navigate = useNavigate()
  const tree = useStore(store, (s) => s.tree)
  const blocks = useMemo(() => exportBlocks(tree, id), [tree, id])
  const markdown = useMemo(() => (blocks ? exportMarkdown(blocks) : ''), [blocks])
  const [status, setStatus] = useState('')
  const pageRef = useViewFocus<HTMLElement>()
  const back = () => navigate(`/n/${id}`)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const optShiftP = e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyP'
      if (e.key === 'Escape' || optShiftP) {
        e.preventDefault()
        back()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(markdown)
      setStatus('Copied.')
    } catch {
      setStatus('The browser refused the clipboard.')
    }
  }
  const save = () => {
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = markdownFileName(tree.nodes.get(id)?.title ?? '')
    a.click()
    // Not at once: Safari can drop a download whose URL is already gone.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
    setStatus('')
  }

  return (
    <main className="preview" aria-label="Preview" ref={pageRef} tabIndex={-1} data-view-focus>
      <header className="preview-bar">
        <button type="button" onClick={back}>
          Back
        </button>
        <span className="preview-actions">
          <span aria-live="polite" className="preview-status">
            {status}
          </span>
          <button type="button" onClick={copy} disabled={!blocks}>
            Copy Markdown
          </button>
          <button type="button" onClick={save} disabled={!blocks}>
            Save .md
          </button>
        </span>
      </header>
      {blocks ? (
        <article className="preview-page">
          {blocks.map((b, i) => {
            if (b.kind === 'paragraph') return <Prose key={i} markdown={b.text} />
            const H = `h${b.level}` as 'h1'
            return <H key={i}>{inline(b.text)}</H>
          })}
        </article>
      ) : (
        <p className="preview-gone">This heading was deleted.</p>
      )}
    </main>
  )
}

/** A paragraph block: blank-line paragraphs, with list lines (- + 1. and checkboxes) as lists and tables as tables. */
function Prose({ markdown }: { markdown: string }) {
  const paras = markdown.split(/\n[ \t]*\n/)
  return (
    <>
      {paras.map((p, i) => {
        const lines = p.split('\n')
        // A GFM table, as the export writes one from an org table: header, | --- | rule, rows.
        if (lines.length >= 2 && lines.every((l) => l.startsWith('|')) && /^\|( --- \|)+$/.test(lines[1])) {
          const cells = (l: string) => l.slice(1, -1).split('|').map((c) => c.trim())
          return (
            <table key={i} className="md-table">
              <thead>
                <tr>
                  {cells(lines[0]).map((c, j) => (
                    <th key={j}>{inline(c)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lines.slice(2).map((l, r) => (
                  <tr key={r}>
                    {cells(l).map((c, j) => (
                      <td key={j}>{inline(c)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )
        }
        if (lines.every((l) => /^\s*([-+]|\d+\.)\s/.test(l))) {
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\s*([-+]|\d+\.)\s/, ''))}</li>
              ))}
            </ul>
          )
        }
        return <p key={i}>{inline(p)}</p>
      })}
    </>
  )
}

/**
 * Markdown's inline markup as the export writes it (**b**, *i*, `c`, [t](u), <u>), drawn for reading.
 * The export came from org, so this reads back only what it writes.
 */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|<(https?:[^>\s]+|mailto:[^>\s]+)>/g
  let last = 0
  let k = 0
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[1] !== undefined) out.push(<strong key={k++}>{m[1]}</strong>)
    else if (m[2] !== undefined) out.push(<em key={k++}>{m[2]}</em>)
    else if (m[3] !== undefined) out.push(<code key={k++}>{m[3]}</code>)
    else if (m[4] !== undefined) out.push(link(m[4], m[5], k++))
    else out.push(link(m[6], m[6], k++))
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

function link(label: string, href: string, key: number): ReactNode {
  // In-piece anchors (#slug) and safe schemes only, as the outline's own links.
  if (!/^(https?:|mailto:|#)/i.test(href)) return label
  return href.startsWith('#') ? (
    <span key={key} className="preview-anchor">
      {label}
    </span>
  ) : (
    <a key={key} href={href} target="_blank" rel="noopener">
      {label}
    </a>
  )
}
