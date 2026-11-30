import { getSelectionOffsets, setSelectionOffsets } from '@/editor/caret'
import { readPlainText } from '@/editor/bodyText'

/** Org's inline markers for the markup keys: Cmd+B bold, Cmd+I italic, Cmd+E code (org's ~code~). */
export type Mark = '*' | '/' | '~'

/** One edit: replace [from, to) with `insert`, then select [selStart, selEnd). */
export type MarkupEdit = { from: number; to: number; insert: string; selStart: number; selEnd: number }

/**
 * The Mac's markup toggle. With a selection: unwrap it when it is already wrapped (the markers inside
 * the selection or just around it), else wrap it, keeping the text selected. With none: insert the
 * pair and put the caret between.
 */
export function toggleMarkup(text: string, start: number, end: number, mark: Mark): MarkupEdit {
  if (start === end) return { from: start, to: start, insert: mark + mark, selStart: start + 1, selEnd: start + 1 }
  const sel = text.slice(start, end)
  if (sel.length >= 2 && sel.startsWith(mark) && sel.endsWith(mark)) {
    return { from: start, to: end, insert: sel.slice(1, -1), selStart: start, selEnd: end - 2 }
  }
  if (text[start - 1] === mark && text[end] === mark) {
    return { from: start - 1, to: end + 1, insert: sel, selStart: start - 1, selEnd: end - 1 }
  }
  return { from: start, to: end, insert: mark + sel + mark, selStart: start + 1, selEnd: end + 1 }
}

/**
 * Applies a markup key in a focused title or body: the edit goes in as typing does (execCommand, so
 * the field's input handler sends it to the store), and the selection is put back.
 */
export function applyMarkup(el: HTMLElement, mark: Mark) {
  const range = getSelectionOffsets(el)
  if (!range) return
  const edit = toggleMarkup(readPlainText(el), range.start, range.end, mark)
  setSelectionOffsets(el, edit.from, edit.to)
  if (edit.insert === '') document.execCommand('delete')
  else document.execCommand('insertText', false, edit.insert)
  setSelectionOffsets(el, edit.selStart, edit.selEnd)
}
