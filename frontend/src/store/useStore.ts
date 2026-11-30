import { createContext, useContext, useSyncExternalStore } from 'react'
import type { Store } from './store'

/**
 * Subscribes a component to part of the store. The selector must return a
 * value that is referentially stable while the state it reads is unchanged:
 * select existing objects (`s.tree`, `s.focus`, a node from `s.tree.nodes`) or
 * primitives, never a freshly built array or object, or React re-renders
 * forever. The store replaces `tree` and `focus` on change and leaves them
 * alone otherwise, so selecting them directly is safe; derive lists from the
 * selected tree with useMemo.
 */
export function useStore<T>(store: Store, selector: (s: Store) => T): T {
  return useSyncExternalStore(store.subscribe, () => selector(store))
}

export const StoreContext = createContext<Store | null>(null)

/** The store provided by the nearest StoreContext. Throws outside one. */
export function useStoreContext(): Store {
  const store = useContext(StoreContext)
  if (!store) throw new Error('useStoreContext needs a StoreContext provider')
  return store
}
