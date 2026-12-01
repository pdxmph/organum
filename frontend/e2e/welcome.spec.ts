import { expect, test } from '@playwright/test'

// Issue #10. A fresh context on the browser-only backend: the first launch on / opens the welcome.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('organon:backend', 'local'))
})

test('a first launch walks the welcome, adds the sample and never opens it again', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/welcome$/)
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('radio', { name: /^Full/ }).check()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('radio', { name: /^Organon/ }).check()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('radio', { name: /^Outline/ }).check()
  // Writing mode, install, sample, done.
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next' }).click()
  await page.getByRole('button', { name: 'Start' }).click()
  await expect(page).toHaveURL(/\/n\/[^/]+$/)
  await expect(page.getByText('Tour of Organon').first()).toBeVisible()
  await page.evaluate(() => window.__organon!.flush())
  await page.goto('/')
  await expect(page).toHaveURL(/\/outline$/)
})

test('Skip ends it for good', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Skip' }).click()
  await expect(page.locator('main.agenda')).toBeVisible()
  await page.goto('/')
  await expect(page.locator('main.agenda')).toBeVisible()
})
