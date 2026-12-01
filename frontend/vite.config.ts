import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { withShareTags } from './src/share/og.ts'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // The link-preview tags (issue #17): organum's for the standalone build, organon's otherwise.
    {
      name: 'organon-og-tags',
      transformIndexHtml: (html) => withShareTags(html, process.env.VITE_STANDALONE === '1' ? 'organum' : 'organon'),
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8787',
        changeOrigin: true,
      },
    },
  },
})
