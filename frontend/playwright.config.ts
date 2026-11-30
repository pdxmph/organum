import { existsSync } from 'node:fs'
import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test'

/**
 * Real-browser tests on WebKit, against the Vite dev server: the desktop project for the Mac
 * Safari target, the mobile one (iPhone 15, touch) for the installed iPhone PWA. mobile.spec
 * runs only on mobile, everything else only on desktop.
 *
 * With the server backend (e2e/server, absent from the public organum export, issue #12) a
 * third project, `sync`, runs the two-device specs against the real Worker.
 */
type Project = NonNullable<PlaywrightTestConfig['projects']>[number]
type WebServer = Extract<NonNullable<PlaywrightTestConfig['webServer']>, unknown[]>[number]
// A path in a variable, so the typecheck passes in the export, where the file is absent.
const SERVER_PROJECT = './e2e/server/project.ts'
const server: { project: Project; webServer: WebServer } | null = existsSync(new URL(SERVER_PROJECT, import.meta.url))
  ? await import(SERVER_PROJECT)
  : null

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  reporter: 'list',
  projects: [
    {
      name: 'desktop webkit',
      use: { browserName: 'webkit', baseURL: 'http://localhost:5173' },
      testIgnore: [/mobile\.spec\.ts/, /server\//],
    },
    {
      name: 'mobile webkit',
      use: { ...devices['iPhone 15'], browserName: 'webkit', baseURL: 'http://localhost:5173' },
      testMatch: /mobile\.spec\.ts/,
    },
    ...(server ? [server.project] : []),
  ],
  webServer: [
    {
      command: 'npm run dev -- --strictPort',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
    },
    ...(server ? [server.webServer] : []),
  ],
})
