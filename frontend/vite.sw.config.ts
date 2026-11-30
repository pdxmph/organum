import { defineConfig } from 'vite'
import { resolve } from 'path'
import { execSync } from 'node:child_process'

function buildHash(): string {
  try {
    const sha = execSync('git rev-parse --short HEAD').toString().trim()
    const dirty = execSync('git status --porcelain').toString().trim().length > 0
    return dirty ? `${sha}-dirty-${Date.now()}` : sha
  } catch {
    return `t${Date.now()}`
  }
}

// Second build step (after the app build): bundles src/sw.ts to dist/sw.js as a classic-script IIFE.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    rollupOptions: {
      input: resolve(__dirname, 'src/sw.ts'),
      output: { entryFileNames: 'sw.js', format: 'iife', inlineDynamicImports: true },
    },
  },
  define: { __BUILD_HASH__: JSON.stringify(buildHash()) },
})
