import "@testing-library/jest-dom/vitest";

// The tests are written against a Mac's key labels (Opt, not Alt: issue #33); jsdom's platform is
// whatever runs it. A test that wants another keyboard redefines navigator.platform itself.
Object.defineProperty(globalThis.navigator, 'platform', { configurable: true, value: 'MacIntel' })

// This jsdom has no localStorage; a Map-backed stand-in for the density setting.
if (typeof globalThis.localStorage === 'undefined') {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: (i: number) => [...store.keys()][i] ?? null,
      get length() {
        return store.size
      },
    },
  })
}
