import { useEffect, useLayoutEffect, useRef, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react'
import { blankLines, checkboxLineAt, GAP_CLASS, RUN_CLASS, linkTriggerAt, plainOffset, readPlainText, toDomText, toggleCheckbox } from './bodyText'
import { setCaretOffset } from './caret'
import { tableMove, type TableMove } from '@/model/orgTable'
import { caretInTable, TABLE_CARET_CLASS } from './tableCaret'

/** Whether this browser accepts contenteditable="plaintext-only" (Firefox before 136 reads it back as "inherit"). */
const PLAINTEXT_ONLY = (() => {
  try {
    // Set the attribute and read the property back: an engine without
    // contentEditable (jsdom) would otherwise keep the assignment as a plain property.
    const probe = document.createElement('div')
    probe.setAttribute('contenteditable', 'plaintext-only')
    return probe.contentEditable === 'plaintext-only'
  } catch {
    return false
  }
})()

/** Inserts plain text at the caret as if typed (fires input, so the edit reaches the store). */
export function insertPlainText(text: string) {
  document.execCommand('insertText', false, text)
}

/** Without plaintext-only: paste and drop arrive as plain text. */
function pastePlain(e: ClipboardEvent<HTMLDivElement>) {
  e.preventDefault()
  insertPlainText(e.clipboardData.getData('text/plain'))
}

/** Without plaintext-only: refuse rich-text edits (bold, italic, ...) and rich drops. */
function guardRich(e: InputEvent) {
  if (e.inputType.startsWith('format') || e.inputType === 'insertFromDrop') e.preventDefault()
}

/** A title is one line: the browser's own line breaks (Option+Enter, Ctrl+O, Ctrl+Enter) are refused. */
function guardLineBreak(e: InputEvent) {
  if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') e.preventDefault()
}

/** The selection's start and end as plain-text offsets into el, or null when it is not in el. */
function selectionIn(el: HTMLElement): [number, number] | null {
  const sel = el.ownerDocument.getSelection()
  if (!sel || sel.rangeCount === 0) return null
  const range = sel.getRangeAt(0)
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return null
  return [plainOffset(el, range.startContainer, range.startOffset), plainOffset(el, range.endContainer, range.endOffset)]
}

/** The class on the blank line holding the caret: a full line, so a new paragraph doesn't jump as it starts. */
const GAP_CARET_CLASS = 'md-gap--caret'

/** Whether el is a body, whose blank lines are drawn as short breaks (GAP_CLASS spans). */
const hasGaps = (el: HTMLElement) => el.dataset.field === 'body'

/**
 * The DOM el should hold for text, in a notation that compares two layouts: plain text, or in a body with
 * blank lines, runs of text ("(...)", RUN_CLASS spans) and each blank line in its own GAP_CLASS span
 * ("[...]"), as the Apple apps' WritingType.shapeBlankLines shapes them.
 */
function layoutKey(dom: string, gaps: [number, number][]): string {
  if (gaps.length === 0) return dom
  let out = ''
  let at = 0
  for (const [start, end] of gaps) {
    if (start > at) out += `(${dom.slice(at, start)})`
    out += `[${dom.slice(start, end)}]`
    at = end
  }
  return at < dom.length ? `${out}(${dom.slice(at)})` : out
}

/** The layout el holds now, in layoutKey's notation; null when it holds anything else (a <br>, a <div>). */
function heldKey(el: HTMLElement): string | null {
  let out = ''
  for (const child of el.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) out += (child as Text).data
    else if (!(child instanceof HTMLElement) || child.firstElementChild) return null
    else if (child.classList.contains(GAP_CLASS)) out += `[${child.textContent}]`
    else if (child.classList.contains(RUN_CLASS)) out += `(${child.textContent})`
    else return null
  }
  return out
}

/** Writes text into el: one text node, or in a body with blank lines, runs and blank-line spans. */
function paint(el: HTMLElement, text: string) {
  const dom = toDomText(text)
  const gaps = hasGaps(el) ? blankLines(text) : []
  if (gaps.length === 0) {
    el.textContent = dom
    return
  }
  const doc = el.ownerDocument
  const span = (className: string, content: string) => {
    const s = doc.createElement('span')
    s.className = className
    s.textContent = content
    return s
  }
  const parts: Node[] = []
  let at = 0
  for (const [start, end] of gaps) {
    if (start > at) parts.push(span(RUN_CLASS, dom.slice(at, start)))
    parts.push(span(GAP_CLASS, dom.slice(start, end)))
    at = end
  }
  if (at < dom.length) parts.push(span(RUN_CLASS, dom.slice(at)))
  el.replaceChildren(...parts)
}

/** Whether el already holds the DOM paint would write for text. */
function painted(el: HTMLElement, text: string): boolean {
  if (!hasGaps(el)) return !el.firstElementChild
  return heldKey(el) === layoutKey(toDomText(text), blankLines(text))
}

/** Writes text into el and puts a collapsed caret at offset. */
function rewrite(el: HTMLElement, text: string, offset: number) {
  paint(el, text)
  setCaretOffset(el, offset)
}

/**
 * Marks the blank line holding a collapsed caret, so it draws as a full line. A caret at the end of a
 * blank line's span (after its "\n") belongs to the line below: it is moved there first.
 */
function markCaretGap(el: HTMLElement) {
  const sel = el.ownerDocument.getSelection()
  const node = sel && sel.rangeCount > 0 && sel.isCollapsed ? sel.focusNode : null
  let gap = node && el.contains(node) ? (node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element)) : null
  gap = gap?.closest(`.${GAP_CLASS}`) ?? null
  if (gap && !el.contains(gap)) gap = null
  if (gap && node!.nodeType === Node.TEXT_NODE && sel!.focusOffset === (node as Text).data.length && gap.nextSibling) {
    const at = plainOffset(el, node!, sel!.focusOffset)
    setCaretOffset(el, at)
    return
  }
  for (const g of el.querySelectorAll(`.${GAP_CARET_CLASS}`)) if (g !== gap) g.classList.remove(GAP_CARET_CLASS)
  gap?.classList.add(GAP_CARET_CLASS)
}

/**
 * Without plaintext-only, Enter in a body would add <div>s: put a "\n" in the
 * text at the caret instead, as plaintext-only does.
 */
function insertNewline(e: KeyboardEvent<HTMLDivElement>, onText: (text: string) => void) {
  if (e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return
  const el = e.currentTarget
  const at = selectionIn(el)
  if (!at) return
  e.preventDefault()
  const text = readPlainText(el)
  const next = `${text.slice(0, at[0])}\n${text.slice(at[1])}`
  rewrite(el, next, at[0] + 1)
  onText(next)
}

/**
 * Keys on a checkbox item in a body: Enter continues the list with a fresh
 * "- [ ] " (on an empty item it ends the list instead), Opt+X ticks or
 * unticks the item. Returns whether the key was handled.
 */
function checkboxKeys(e: KeyboardEvent<HTMLDivElement>, onText: (text: string) => void): boolean {
  if (e.nativeEvent.isComposing) return false
  const tick = e.altKey && e.code === 'KeyX' && !e.shiftKey && !e.metaKey && !e.ctrlKey
  const enter = e.key === 'Enter' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey
  if (!tick && !enter) return false
  const el = e.currentTarget
  const at = selectionIn(el)
  if (!at) return false
  const text = readPlainText(el)
  const line = checkboxLineAt(text, at[0])
  if (!line) return false
  e.preventDefault()
  e.stopPropagation()
  if (tick) {
    const next = toggleCheckbox(text, line.start)
    rewrite(el, next, at[0])
    onText(next)
  } else if (line.empty) {
    const next = text.slice(0, line.start) + text.slice(line.start + line.prefix.length)
    rewrite(el, next, line.start)
    onText(next)
  } else {
    const item = line.prefix.replace(/\[[xX]\]/, '[ ]')
    const next = `${text.slice(0, at[0])}\n${item}${text.slice(at[1])}`
    rewrite(el, next, at[0] + 1 + item.length)
    onText(next)
  }
  return true
}

/**
 * Keys on an org table line in a body, as org's: Tab realigns and goes to the next cell (a new row past
 * the end), Shift+Tab the previous cell, Enter the same column one row down (a new row at the end or
 * before an hline), Opt+X (C-c C-c) realigns in place. Returns whether the key was handled.
 */
function tableKeys(e: KeyboardEvent<HTMLDivElement>, onText: (text: string) => void): boolean {
  if (e.nativeEvent.isComposing || e.metaKey || e.ctrlKey) return false
  let move: TableMove | null = null
  if (e.key === 'Tab' && !e.altKey) move = e.shiftKey ? 'prev' : 'next'
  else if (e.key === 'Enter' && !e.altKey && !e.shiftKey) move = 'down'
  else if (e.altKey && e.code === 'KeyX' && !e.shiftKey) move = 'align'
  if (!move) return false
  const el = e.currentTarget
  const at = selectionIn(el)
  if (!at) return false
  const text = readPlainText(el)
  const r = tableMove(text, at[0], move)
  if (!r) return false
  e.preventDefault()
  e.stopPropagation()
  rewrite(el, r.text, r.caret)
  if (r.text !== text) onText(r.text)
  return true
}

type Props = {
  text: string
  /** A title is one line; a body or a note (in the log drawer) takes line breaks. */
  field: 'title' | 'body' | 'note'
  label: string
  className: string
  onText: (text: string) => void
  onFocus: () => void
  /** Takes over paste: receives the clipboard's plain text instead of the browser inserting it. */
  onPasteText?: (text: string) => void
  /** On blur, before the field catches up with the store: the text as left, and the element. */
  onLeave?: (text: string, el: HTMLElement) => void
  /** "[[" was just typed (a keystroke, not a paste): where it starts in the text, after onText has the text. */
  onLinkTrigger?: (start: number) => void
}

/**
 * A plain-text editable field. The DOM owns the text while the element has
 * focus: React renders no children, and the store's text is written in only
 * when the element is not focused (or on blur) and differs, so re-renders
 * never move the caret.
 */
export function Editable({ text, field, label, className, onText, onFocus, onPasteText, onLeave, onLinkTrigger }: Props) {
  const ref = useRef<HTMLDivElement>(null)

  const latest = useRef(text)
  useLayoutEffect(() => {
    latest.current = text
    const el = ref.current!
    if (el.ownerDocument.activeElement !== el && (readPlainText(el) !== text || !painted(el, text))) paint(el, text)
  }, [text])

  // A command can change this field's text while it still has focus (a split
  // rewrites the title, then moves the caret away): catch up on the way out.
  const syncOnBlur = () => {
    const el = ref.current!
    if (readPlainText(el) !== latest.current || !painted(el, latest.current)) paint(el, latest.current)
  }

  // The text goes to the store as plain lines. Markup a browser put in (a
  // <div> or <br> without plaintext-only) is flattened to one text node first,
  // so caret offsets keep counting plain characters.
  const onInput = (e: FormEvent<HTMLDivElement>) => {
    const el = ref.current!
    let text = readPlainText(el)
    // A line break that got past the guard (an IME, a drop) becomes a space in a title.
    const broken = field === 'title' && /[\r\n]/.test(text)
    if (broken) text = text.replace(/\r?\n|\r/g, ' ')
    // Markup a browser put in is flattened, and a body's blank-line spans follow the text (not mid-IME).
    const composing = (e.nativeEvent as InputEvent).isComposing
    if (broken || (!composing && !painted(el, text))) {
      const at = selectionIn(el)
      rewrite(el, text, at ? Math.min(at[1], text.length) : text.length)
    }
    onText(text)
    const typed = e.nativeEvent as InputEvent
    if (onLinkTrigger && typed.inputType === 'insertText' && typed.data === '[') {
      const at = selectionIn(el)
      const start = at && at[0] === at[1] ? linkTriggerAt(text, at[1]) : null
      if (start !== null) onLinkTrigger(start)
    }
  }

  // A body goes monospaced while its caret is on a table line, so the aligned columns line up. Set on the
  // element from selectionchange, not through React, so typing never re-renders the field.
  useEffect(() => {
    if (field !== 'body') return
    const el = ref.current!
    const doc = el.ownerDocument
    const update = () => {
      el.classList.toggle(TABLE_CARET_CLASS, caretInTable(el))
      markCaretGap(el)
    }
    // An IME's text lands wherever the caret was, a blank line's span included: lay out once it settles.
    const settle = () => {
      const text = readPlainText(el)
      if (painted(el, text)) return
      const at = selectionIn(el)
      rewrite(el, text, at ? Math.min(at[1], text.length) : text.length)
    }
    doc.addEventListener('selectionchange', update)
    el.addEventListener('input', update)
    el.addEventListener('blur', update)
    el.addEventListener('compositionend', settle)
    return () => {
      doc.removeEventListener('selectionchange', update)
      el.removeEventListener('input', update)
      el.removeEventListener('blur', update)
      el.removeEventListener('compositionend', settle)
      el.classList.remove(TABLE_CARET_CLASS)
    }
  }, [field])
  // A render that sets className drops the class: put it back.
  useLayoutEffect(() => {
    if (field === 'body') ref.current!.classList.toggle(TABLE_CARET_CLASS, caretInTable(ref.current))
  })

  // React's onBeforeInput is a keypress polyfill without inputType; listen natively.
  useEffect(() => {
    const el = ref.current!
    const guards = [...(PLAINTEXT_ONLY ? [] : [guardRich]), ...(field === 'title' ? [guardLineBreak] : [])]
    for (const g of guards) el.addEventListener('beforeinput', g)
    return () => {
      for (const g of guards) el.removeEventListener('beforeinput', g)
    }
  }, [field])

  return (
    <div
      ref={ref}
      // Explicit so the field is focusable everywhere contenteditable is not
      // implemented (jsdom); browsers treat it as their default.
      tabIndex={0}
      contentEditable={PLAINTEXT_ONLY ? 'plaintext-only' : true}
      role="textbox"
      aria-label={label}
      aria-multiline={field !== 'title'}
      spellCheck
      data-field={field}
      className={className}
      onInput={onInput}
      onKeyDown={
        field === 'title'
          ? undefined
          : (e) => {
              if (field === 'body' && (tableKeys(e, onText) || checkboxKeys(e, onText))) return
              if (!PLAINTEXT_ONLY) insertNewline(e, onText)
            }
      }
      onFocus={onFocus}
      onBlur={() => {
        const el = ref.current!
        onLeave?.(readPlainText(el), el)
        // The window losing focus blurs the field but leaves it active: the DOM still owns the text.
        if (el.ownerDocument.activeElement !== el) syncOnBlur()
      }}
      onPaste={
        onPasteText
          ? (e) => {
              e.preventDefault()
              onPasteText(e.clipboardData.getData('text/plain'))
            }
          : PLAINTEXT_ONLY
            ? undefined
            : pastePlain
      }
    />
  )
}
