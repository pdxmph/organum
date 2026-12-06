import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { withShareTags } from './src/share/og.ts'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // The link-preview tags (issue #17): organum's for the organum build (VITE_SITE=organum), organon's otherwise.
    {
      name: 'organon-og-tags',
      transformIndexHtml: (html) => withShareTags(html, process.env.VITE_SITE === 'organum' ? 'organum' : 'organon'),
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
  },
})
