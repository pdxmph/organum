import { tableBlockAt } from '@/model/orgTable'
import { readPlainText } from './bodyText'
import { getSelectionOffsets } from './caret'

/** Whether el (a focused body) has its caret on a line of an org table. */
export function caretInTable(el: HTMLElement | null): boolean {
  if (!el || el.dataset.field !== 'body' || el.ownerDocument.activeElement !== el) return false
  const sel = getSelectionOffsets(el)
  if (!sel) return false
  const text = readPlainText(el)
  return text.includes('|') && tableBlockAt(text, sel.start) !== null
}

/** The class a body carries while its caret is on a table line: the editable goes monospaced so columns line up. */
export const TABLE_CARET_CLASS = 'row-body--table'
