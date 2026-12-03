/**
 * A body is plain text with "\n" between lines. These helpers move it in and
 * out of an editable element's DOM, and find the light org markup in it for
 * the unfocused view.
 */

/** Elements that start a new line when a browser puts them in an editable. */
const BLOCKS = new Set(['DIV', 'P', 'LI'])

/**
 * The element's text. In a prefix (the text before a caret) every <br> counts
 * and the placeholder rule below does not apply, so its length is a caret offset.
 */
function collect(root: Node, prefix: boolean): string {
  let out = ''
  // Whether the last thing read was text (so a trailing "\n" is a placeholder).
  let lastFromText = false
  // A block just ended: the next content starts a new line (collapsed with the next block's own break).
  let pending = false
  const breakIfPending = () => {
    if (pending) out += '\n'
    pending = false
  }
  const walk = (parent: Node) => {
    const kids = parent.childNodes
    kids.forEach((child, i) => {
      if (child.nodeType === Node.TEXT_NODE) {
        const data = (child as Text).data
        if (!data) return
        breakIfPending()
        out += data
        lastFromText = true
      } else if (child.nodeName === 'BR') {
        breakIfPending()
        // A <br> ending its block only holds an empty line open.
        if (prefix || i < kids.length - 1) out += '\n'
        lastFromText = false
      } else if (BLOCKS.has(child.nodeName)) {
        if (out !== '') out += '\n'
        pending = false
        lastFromText = false
        walk(child)
        pending = true
      } else {
        walk(child)
      }
    })
  }
  walk(root)
  // A trailing "\n" draws no line under pre-wrap, so a browser that leaves the
  // caret on an empty last line keeps one extra "\n" there: it is not text.
  if (!prefix && lastFromText && out.endsWith('\n')) return out.slice(0, -1)
  return out
}

/** The element's text as "\n"-separated plain text, whatever <br>/<div> markup a browser left in it. */
export function readPlainText(el: Node): string {
  return collect(el, false)
}

/** The plain-text length of el's content before (node, offset): a caret offset that counts <br> and <div> lines. */
export function plainOffset(el: Node, node: Node, offset: number): number {
  const range = el.ownerDocument!.createRange()
  range.selectNodeContents(el)
  range.setEnd(node, offset)
  const holder = el.ownerDocument!.createElement('div')
  holder.append(range.cloneContents())
  return collect(holder, true).length
}

/** Where each blank line (empty or whitespace only, after a line) sits in a body: [start, end), its "\n" included. */
export function blankLines(text: string): [number, number][] {
  return [...text.matchAll(/(?<=\n)[ \t]*\n/g)].map((m) => [m.index, m.index + m[0].length])
}

/** The class on a blank line's span: drawn as a short break between paragraphs (index.css). */
export const GAP_CLASS = 'md-gap'

/** The class on a run of text beside blank-line spans: it carries the body's line height (index.css). */
export const RUN_CLASS = 'md-run'

/** The DOM text that shows text: a trailing newline gets the extra "\n" that makes its empty line visible. */
export function toDomText(text: string): string {
  return text.endsWith('\n') ? `${text}\n` : text
}

export { checkboxLineAt, checkboxTally, headingLinkIds, headingLinkSource, linkTriggerAt, headingLinkTitle, parseMarkup, shownText, sourceOffset, toggleCheckbox, type Segment, type TitleOf } from '@/model/markup'
