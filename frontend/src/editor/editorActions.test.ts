import { describe, expect, it, vi } from 'vitest'
import { liveLog } from '@/model/log'
import { Store } from '@/store/store'
import { cycleTodo, deleteNode, done, foldToggle, indent, moveDown, moveUp, openPicker, outdent, popNotes, toggleNotes, undo, zoomIn } from './editorActions'

/** A (with A1), then B. Focus starts on B's title. */
async function seeded() {
  const store = await Store.boot(null)
  const add = (parentId: string | null, title: string) => {
    store.dispatch({ type: 'createChild', parentId, title })
    return store.focus!.id
  }
  const A = add(null, 'A')
  const A1 = add(A, 'A1')
  const B = add(null, 'B')
  const navigate = vi.fn()
  const at = (id: string, offset = 0) => ({ store, navigate, focus: { id, field: 'title' as const, offset } })
  return { store, navigate, at, ids: { A, A1, B } }
}

const titles = (store: Store, parentId: string | null) => store.tree.children(parentId).map((n) => n.title)

describe('editorActions', () => {
  it('indent puts the row under its previous sibling; outdent brings it back', async () => {
    const { store, at, ids } = await seeded()
    indent(at(ids.B))
    expect(titles(store, ids.A)).toEqual(['A1', 'B'])
    outdent(at(ids.B))
    expect(titles(store, null)).toEqual(['A', 'B'])
  })

  it('outdent does nothing at the top of the view (it would leave the zoom)', async () => {
    const { store, at, ids } = await seeded()
    store.setZoom(ids.A)
    expect(outdent(at(ids.A1))).toBe(false)
    expect(titles(store, ids.A)).toEqual(['A1'])
  })

  it('moveUp and moveDown swap with a sibling and keep the caret on the moved row', async () => {
    const { store, at, ids } = await seeded()
    moveUp(at(ids.B, 1))
    expect(titles(store, null)).toEqual(['B', 'A'])
    expect(store.focus).toEqual({ id: ids.B, field: 'title', offset: 1 })
    moveDown(at(ids.B, 1))
    expect(titles(store, null)).toEqual(['A', 'B'])
  })

  it('foldToggle folds and unfolds a row with children, and ignores a leaf', async () => {
    const { store, at, ids } = await seeded()
    foldToggle(at(ids.A))
    expect(store.tree.nodes.get(ids.A)!.collapsed).toBe(true)
    foldToggle(at(ids.A))
    expect(store.tree.nodes.get(ids.A)!.collapsed).toBe(false)
    expect(foldToggle(at(ids.B))).toBe(false)
  })

  it('zoomIn navigates to the row and puts the caret on its first child', async () => {
    const { store, navigate, at, ids } = await seeded()
    zoomIn(at(ids.A))
    expect(navigate).toHaveBeenCalledWith(`/n/${ids.A}`)
    expect(store.focus).toEqual({ id: ids.A1, field: 'title', offset: 0 })
  })

  it('deleteNode removes the row with its children in one undo step; never the whole view', async () => {
    const { store, at, ids } = await seeded()
    expect(deleteNode(at(ids.A))).toBe(true)
    expect(titles(store, null)).toEqual(['B'])
    expect(store.focus).toEqual({ id: ids.B, field: 'title', offset: 0 })
    undo(at(ids.B))
    expect(store.tree.visibleRows(null).map((r) => r.node.title)).toEqual(['A', 'A1', 'B'])
    store.setZoom(ids.A)
    expect(deleteNode(at(ids.A1))).toBe(false)
    expect(titles(store, ids.A)).toEqual(['A1'])
  })

  it('undo reverses the last command', async () => {
    const { store, at, ids } = await seeded()
    indent(at(ids.B))
    undo(at(ids.B))
    expect(titles(store, null)).toEqual(['A', 'B'])
  })

  it('done blurs the field and clears the focus', async () => {
    const { store, at, ids } = await seeded()
    const el = document.createElement('div')
    el.tabIndex = 0
    document.body.append(el)
    el.focus()
    done(at(ids.B))
    expect(document.activeElement).not.toBe(el)
    expect(store.focus).toBeNull()
    el.remove()
  })

  it('openPicker opens the picker for the focused row', async () => {
    const { store, at, ids } = await seeded()
    expect(openPicker(at(ids.B))).toBe(true)
    expect(store.picker).toBe(ids.B)
  })

  it('cycleTodo cycles the focused row through TODO, DONE and back to none', async () => {
    const { store, at, ids } = await seeded()
    expect(cycleTodo(at(ids.B))).toBe(true)
    expect(store.tree.nodes.get(ids.B)!.todo).toBe('TODO')
    cycleTodo(at(ids.B))
    expect(store.tree.nodes.get(ids.B)).toMatchObject({ todo: 'DONE' })
    expect(store.tree.nodes.get(ids.B)!.closed).not.toBeNull()
    cycleTodo(at(ids.B))
    expect(store.tree.nodes.get(ids.B)).toMatchObject({ todo: null, closed: null })
  })
})

describe('toggleNotes and popNotes', () => {
  const live = (store: Store, id: string) => liveLog(store.tree.nodes.get(id)!)
  const titleFocus = (id: string, offset = 0) => ({ id, field: 'title' as const, offset })

  describe('toggleNotes', () => {
    it('opens a closed drawer and leaves the caret', async () => {
      const { store, ids } = await seeded()
      store.setFocus(titleFocus(ids.B, 1))
      expect(toggleNotes({ store, focus: store.focus })).toBe(true)
      expect(store.openDrawers.has(ids.B)).toBe(true)
      expect(store.focus).toEqual(titleFocus(ids.B, 1))
    })

    it('closing the drawer from one of its notes settles it and lands on the title', async () => {
      const { store, ids } = await seeded()
      const entryId = store.addNote(ids.B)!
      store.openDrawer(ids.B)
      store.setNoteText(ids.B, entryId, 'kept')
      store.setFocus({ kind: 'note', id: ids.B, entryId })
      expect(toggleNotes({ store, focus: store.focus })).toBe(true)
      expect(store.openDrawers.has(ids.B)).toBe(false)
      expect(live(store, ids.B).map((e) => e.text)).toEqual(['kept'])
      expect(store.focus).toEqual({ id: ids.B, field: 'title', offset: store.tree.nodes.get(ids.B)!.title.length })
    })

    it('with the panel on the row, closes the panel and leaves openDrawers alone', async () => {
      const { store, ids } = await seeded()
      store.openDrawer(ids.B)
      store.openNotesPanel(ids.B)
      expect(toggleNotes({ store, focus: titleFocus(ids.B) })).toBe(true)
      expect(store.notesPanel).toBeNull()
      expect(store.openDrawers.has(ids.B)).toBe(true)
    })

    it('is false with no focus', async () => {
      const { store } = await seeded()
      expect(toggleNotes({ store, focus: null })).toBe(false)
    })
  })

  describe('popNotes', () => {
    it('opens the panel on the row and puts the caret in its newest note', async () => {
      const { store, ids } = await seeded()
      store.addNote(ids.B)
      const newest = store.addNote(ids.B)!
      expect(popNotes({ store, focus: titleFocus(ids.B) })).toBe(true)
      expect(store.notesPanel).toBe(ids.B)
      expect(store.focus).toEqual({ kind: 'note', id: ids.B, entryId: newest })
      expect(store.openDrawers.has(ids.B)).toBe(false)
    })

    it('keeps the caret on the focused note of that row', async () => {
      const { store, ids } = await seeded()
      const first = store.addNote(ids.B)!
      store.addNote(ids.B)
      const here = { kind: 'note' as const, id: ids.B, entryId: first }
      store.setFocus(here)
      expect(popNotes({ store, focus: here })).toBe(true)
      expect(store.notesPanel).toBe(ids.B)
      expect(store.focus).toEqual(here)
    })

    it('with no notes leaves the caret where it is', async () => {
      const { store, ids } = await seeded()
      store.setFocus(titleFocus(ids.B, 1))
      expect(popNotes({ store, focus: store.focus })).toBe(true)
      expect(store.notesPanel).toBe(ids.B)
      expect(store.focus).toEqual(titleFocus(ids.B, 1))
    })

    it('on the panel row again closes the panel', async () => {
      const { store, ids } = await seeded()
      popNotes({ store, focus: titleFocus(ids.B) })
      expect(popNotes({ store, focus: titleFocus(ids.B) })).toBe(true)
      expect(store.notesPanel).toBeNull()
    })

    it('is false with no focus', async () => {
      const { store } = await seeded()
      expect(popNotes({ store, focus: null })).toBe(false)
    })
  })
})
