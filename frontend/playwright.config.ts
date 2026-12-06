import { defineConfig, devices } from '@playwright/test'

/**
 * Real-browser tests on WebKit, against the Vite dev server: the desktop project for the Mac
 * Safari target, the mobile one (iPhone 15, touch) for the installed iPhone PWA. mobile.spec
 * runs only on mobile, everything else only on desktop.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  reporter: 'list',
  projects: [
    {
      name: 'desktop webkit',
      use: { browserName: 'webkit', baseURL: 'http://localhost:5173' },
      testIgnore: [/mobile\.spec\.ts/],
    },
    {
      name: 'mobile webkit',
      use: { ...devices['iPhone 15'], browserName: 'webkit', baseURL: 'http://localhost:5173' },
      testMatch: /mobile\.spec\.ts/,
    },
  ],
  webServer: [
    {
      command: 'npm run dev -- --strictPort',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
    },
  ],
})
