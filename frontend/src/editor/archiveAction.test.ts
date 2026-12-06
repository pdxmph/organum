import { afterEach, describe, expect, it } from 'vitest'
import { Store } from '@/store/store'
import { archive } from './editorActions'
import { echoText, setKeyBindings } from './emacsMode'

/** A, B, then an Archive heading holding C, open on screen as Mike had it (issue #45). */
async function seeded() {
  const store = await Store.boot(null)
  const add = (parentId: string | null, title: string) => store.dispatch({ type: 'createChild', parentId, title })!.focus!.id
  const A = add(null, 'A')
  const B = add(null, 'B')
  const C = add(null, 'C')
  const at = (id: string) => ({ store, focus: { id, field: 'title' as const, offset: 0 } })
  // The first archive makes the Archive heading, folded; open it.
  archive(at(C))
  const target = store.tree.effectiveParent(C)!
  store.dispatch({ type: 'setCollapsed', id: target, collapsed: false })
  return { store, at, A, B, C, target }
}

afterEach(() => setKeyBindings('organon'))

describe('archive (issue #45)', () => {
  it('leaves the caret on the next row even when the archive is open on screen', async () => {
    const { store, at, A, B, target } = await seeded()
    expect(store.tree.nodes.get(target)!.collapsed).toBe(false)
    archive(at(A))
    expect(store.tree.effectiveParent(A)).toBe(target)
    expect(store.tree.visibleRows(null).some((r) => r.node.id === A)).toBe(true)
    expect(store.focus).toMatchObject({ id: B, field: 'title' })
  })

  it('flashes where the row went and the undo key for the key mode', async () => {
    const { at, A, B } = await seeded()
    archive(at(A))
    expect(echoText()).toBe('Archived under Archive · ⌘Z to undo')
    setKeyBindings('emacs')
    archive(at(B))
    expect(echoText()).toBe('Archived under Archive · C-/ to undo')
  })

  it('dearchive puts the row back, leaves the caret in the archive and says where it went', async () => {
    const { store, at, A, C } = await seeded()
    archive(at(A))
    // In the archive: C, then A. Dearchive C; the caret goes on to A.
    archive(at(C))
    expect(store.tree.effectiveParent(C)).toBeNull()
    expect(store.focus).toMatchObject({ id: A })
    expect(echoText()).toBe('Restored to the top level · ⌘Z to undo')
  })

  it('the in-place tag toggle keeps the caret on the row', async () => {
    const { store, at, B } = await seeded()
    store.setFocus({ id: B, field: 'title', offset: 0 })
    archive(at(B), 'toggleArchiveTag')
    expect(store.focus).toMatchObject({ id: B })
  })
})
