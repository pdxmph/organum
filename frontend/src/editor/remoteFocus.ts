import { useEffect, useRef } from 'react'
import type { Tree } from '@/model/tree'
import { isNoteFocus, type EditorFocus, type Store } from '@/store/store'

/** Whether id is a live node shown under zoomId (null = the whole outline), folds aside. */
function inView(tree: Tree, id: string, zoomId: string | null): boolean {
  const node = tree.nodes.get(id)
  if (!node || node.deleted_at !== null) return false
  if (zoomId === null) return true
  // The effective-parent graph is acyclic; the bound only guards against a bug looping forever.
  let parentId = tree.effectiveParent(id)
  for (let steps = tree.nodes.size; parentId !== null && steps > 0; steps--) {
    if (parentId === zoomId) return true
    parentId = tree.effectiveParent(parentId)
  }
  return false
}

type Rows = ReturnType<Tree['visibleRows']>

/**
 * tree.visibleRows(zoomId), remembering the last two answers, so the guard
 * (which runs before a render) and the Outline (which renders) list the
 * rows of a tree once between them.
 */
export class RowsCache {
  private entries: Array<{ tree: Tree; zoomId: string | null; rows: Rows }> = []

  get(tree: Tree, zoomId: string | null): Rows {
    const hit = this.entries.find((e) => e.tree === tree && e.zoomId === zoomId)
    if (hit) return hit.rows
    const rows = tree.visibleRows(zoomId)
    this.entries = [{ tree, zoomId, rows }, ...this.entries].slice(0, 2)
    return rows
  }
}

/** A RowsCache that lives as long as the component. */
export function useRowsCache(): RowsCache {
  const ref = useRef<RowsCache | null>(null)
  ref.current ??= new RowsCache()
  return ref.current
}

function indexIn(rows: Rows, id: string): number {
  return rows.findIndex((r) => r.node.id === id)
}

function live(tree: Tree, id: string): boolean {
  const node = tree.nodes.get(id)
  return !!node && node.deleted_at === null
}

/**
 * Where the caret goes after the tree changed from `before` to `after` under
 * it, or undefined to leave it be. Only a focused row that was in the view
 * is considered:
 * - the zoom target itself gone: no focus (the view goes home);
 * - the row deleted (with its subtree, as a delete arrives): the end of the
 *   nearest earlier row of the old view that still shows, else the start of
 *   the view's first row, else no focus;
 * - the row still live but moved out of the zoom: no focus;
 * - the row still in the view but at another row index or under another
 *   effective parent: the same focus at the live caret offset
 *   (`caretOffset`), as a fresh object. React moves the keyed row's DOM,
 *   which drops the caret; a new focus makes the focus effect put it back.
 * Rows are listed through `rows`, which the Outline renders from too.
 */
export function refocus(
  before: Tree,
  after: Tree,
  focus: EditorFocus,
  zoomId: string | null,
  rows: RowsCache,
  caretOffset: (focus: EditorFocus) => number | null,
): EditorFocus | null | undefined {
  if (zoomId !== null && !live(after, zoomId)) return null
  if (!inView(before, focus.id, zoomId)) return undefined
  if (inView(after, focus.id, zoomId)) {
    const moved =
      before.effectiveParent(focus.id) !== after.effectiveParent(focus.id) ||
      indexIn(rows.get(before, zoomId), focus.id) !== indexIn(rows.get(after, zoomId), focus.id)
    if (!moved) return undefined
    // A note's caret goes back to the end of its text.
    return isNoteFocus(focus) ? { ...focus } : { ...focus, offset: caretOffset(focus) ?? focus.offset }
  }
  if (live(after, focus.id)) return null
  const oldRows = rows.get(before, zoomId)
  const newRows = rows.get(after, zoomId)
  const showing = new Set(newRows.map((r) => r.node.id))
  const at = indexIn(oldRows, focus.id)
  for (let i = at - 1; i >= 0; i--) {
    const id = oldRows[i].node.id
    if (showing.has(id)) {
      const title = after.nodes.get(id)!.title
      return { id, field: 'title', offset: title.length }
    }
  }
  const [first] = newRows
  return first ? { id: first.node.id, field: 'title', offset: 0 } : null
}

/**
 * Keeps store.focus on a row of this view when a change it did not make
 * (a pulled op) deletes the focused row, its zoom, moves it away, or moves
 * it within the view. Runs synchronously on every store change, before
 * React renders the new tree (so the DOM still holds the caret to read),
 * and the focus effect places the caret in the same commit. Local commands
 * set their own focus before they notify; a local move that leaves the
 * focus as it was gets a fresh copy, which places the caret where it is.
 */
export function useRemoteFocusGuard(
  store: Store,
  zoomId: string | null,
  rows: RowsCache,
  caretOffset: (focus: EditorFocus) => number | null,
) {
  useEffect(() => {
    let prev = store.tree
    const check = () => {
      const tree = store.tree
      if (tree === prev) return
      const before = prev
      prev = tree
      const focus = store.focus
      if (!focus) return
      const next = refocus(before, tree, focus, zoomId, rows, caretOffset)
      if (next !== undefined) store.setFocus(next)
    }
    return store.subscribe(check)
  }, [store, zoomId, rows, caretOffset])
}
