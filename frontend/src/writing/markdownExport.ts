import { headingLinkTitle, parseMarkup } from '@/model/markup'
import type { Tree } from '@/model/tree'

/**
 * A heading and its subtree as a Markdown document (Preview as Document), ported from the Mac's
 * OrganonCore MarkdownExport: the heading's title is `#`, its children `##`, and so on to `######`;
 * bodies are paragraphs with org's inline markup in Markdown's. TODO states, priorities, tags, dates
 * and log notes are the writer's, not the reader's, and are left out.
 */
export type ExportBlock = { kind: 'heading'; level: number; text: string } | { kind: 'paragraph'; text: string }

/**
 * Org inline markup as Markdown: *b* → **b**, /i/ → *i*, =c= and ~c~ → `c`, [[url][label]] →
 * [label](url), [[url]] → <url>. Checkbox lines, lists and line breaks pass through, so Markdown
 * joins a paragraph's lines as org-export does. A heading link shows its target's live title, and
 * links to it as `#slug` when the target is one of `anchors` (a heading in the exported piece).
 */
export function orgInlineToMarkdown(text: string, tree?: Tree, anchors: ReadonlySet<string> = new Set()): string {
  const titleOf = (id: string) => (tree?.isLive(id) ? tree.nodes.get(id)!.title : null)
  let out = ''
  for (const seg of parseMarkup(text)) {
    switch (seg.kind) {
      case 'text':
      case 'checkbox':
        out += text.slice(seg.start, seg.end)
        break
      case 'bold':
        out += `**${seg.text}**`
        break
      case 'italic':
        out += `*${seg.text}*`
        break
      case 'code':
        out += `\`${seg.text}\``
        break
      case 'link':
        if (!seg.href) out += seg.text
        else out += seg.text === seg.href ? `<${seg.href}>` : `[${seg.text}](${seg.href})`
        break
      case 'headingLink': {
        const title = headingLinkTitle(seg, titleOf)
        out += anchors.has(seg.id) ? `[${title}](#${headingSlug(title)})` : title
        break
      }
    }
  }
  return out
}

/** The blocks for rootId and everything under it, depth first in rank order; null when it isn't a live node. */
export function exportBlocks(tree: Tree, rootId: string): ExportBlock[] | null {
  if (!tree.isLive(rootId)) return null
  const root = tree.nodes.get(rootId)!
  // The headings that get a line, so links to them become anchors.
  const anchors = new Set(
    tree.subtreeIds(rootId).filter((id) => id === rootId || (tree.nodes.get(id)?.title.trim() ?? '') !== ''),
  )
  const md = (t: string) => orgInlineToMarkdown(t, tree, anchors)
  const out: ExportBlock[] = []
  const visit = (id: string, title: string, body: string, depth: number) => {
    // An empty heading below the root adds no line; its prose and children still go out, at their own levels.
    const t = title.trim()
    if (t !== '') out.push({ kind: 'heading', level: Math.min(depth + 1, 6), text: md(t) })
    else if (depth === 0) out.push({ kind: 'heading', level: 1, text: 'Untitled' })
    const b = body.replace(/^\n+|\n+$/g, '')
    if (b.trim() !== '') out.push({ kind: 'paragraph', text: md(b) })
    for (const child of tree.children(id)) visit(child.id, child.title, child.body, depth + 1)
  }
  visit(root.id, root.title, root.body, 0)
  return out
}

/** The blocks as one Markdown text: a blank line between blocks, a newline at the end. */
export function exportMarkdown(blocks: ExportBlock[]): string {
  return blocks.map((b) => (b.kind === 'heading' ? `${'#'.repeat(b.level)} ${b.text}` : b.text)).join('\n\n') + '\n'
}

/** GitHub's anchor for a heading's text: lowercase; letters, digits, `-` and `_` kept; each space a `-`; the rest dropped. */
export function headingSlug(text: string): string {
  let out = ''
  for (const ch of text.toLowerCase()) {
    if (ch === ' ') out += '-'
    else if (/[\p{L}\p{N}_-]/u.test(ch)) out += ch
  }
  return out
}

/** A file name for the piece: its title without characters file systems refuse, `.md`. */
export function markdownFileName(title: string): string {
  const base = title.replace(/[/\\:*?"<>|]/g, '').trim()
  return `${base || 'Untitled'}.md`
}
