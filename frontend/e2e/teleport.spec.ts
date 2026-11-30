import { expect, test, type Page } from '@playwright/test'

function rows(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-node-id]')].map((row) => [
      row.querySelector('[data-field="title"]')!.textContent,
      Number(row.dataset.depth),
    ]),
  )
}

function caret(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    const row = el?.closest<HTMLElement>('[data-node-id]')
    return { row: row?.querySelector('[data-field="title"]')?.textContent ?? null, field: el?.dataset.field ?? null }
  })
}

async function typeRows(page: Page, ...lines: string[]) {
  for (const [i, line] of lines.entries()) {
    if (i > 0) await page.keyboard.press('Enter')
    await page.keyboard.type(line)
  }
}

test.beforeEach(async ({ page }) => {
  await page.clock.install()
  await page.goto('/outline')
  await expect(page.locator('[data-field="title"]')).toBeFocused()
})

test('Opt+Shift+K, a target and Enter move the row under it; the caret holds its place on the row after', async ({ page }) => {
  await typeRows(page, 'alpha', 'beta', 'gamma')
  await page.keyboard.press('ArrowUp')
  expect(await caret(page)).toEqual({ row: 'beta', field: 'title' })
  await page.keyboard.press('Alt+Shift+K')
  const dialog = page.getByRole('dialog', { name: 'Teleport' })
  await expect(dialog).toBeVisible()
  await page.keyboard.type('alpha')
  await expect(dialog.getByRole('option', { name: /alpha/ })).toHaveAttribute('aria-selected', 'true')
  // The typing buffer of the rows just typed flushes while the palette is open; focus stays in it.
  await page.clock.runFor(1000)
  await expect(dialog.getByRole('searchbox')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
  expect(await rows(page)).toEqual([['alpha', 0], ['beta', 1], ['gamma', 0]])
  expect(await caret(page)).toEqual({ row: 'gamma', field: 'title' })
})

test('Opt+Enter moves the row like Enter, no zoom', async ({ page }) => {
  await typeRows(page, 'alpha', 'beta', 'gamma')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Alt+Shift+K')
  await page.keyboard.type('alpha')
  await page.keyboard.press('Alt+Enter')
  await expect(page.getByRole('dialog', { name: 'Teleport' })).toBeHidden()
  await expect(page).toHaveURL(/\/outline$/)
  expect(await rows(page)).toEqual([['alpha', 0], ['beta', 1], ['gamma', 0]])
  expect(await caret(page)).toEqual({ row: 'gamma', field: 'title' })
})

test('teleporting the last row: caret goes to the row before', async ({ page }) => {
  await typeRows(page, 'alpha', 'beta', 'gamma')
  await page.keyboard.press('Alt+Shift+K')
  await page.keyboard.type('alpha')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Teleport' })).toBeHidden()
  expect(await rows(page)).toEqual([['alpha', 0], ['gamma', 1], ['beta', 0]])
  expect(await caret(page)).toEqual({ row: 'beta', field: 'title' })
})

test('teleporting under a folded heading unfolds it; caret on the row after', async ({ page }) => {
  await typeRows(page, 'alpha', 'child', 'beta', 'gamma')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Tab')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Alt+Period')
  expect(await rows(page)).toEqual([['alpha', 0], ['beta', 0], ['gamma', 0]])
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Alt+Shift+K')
  await page.keyboard.type('alpha')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Teleport' })).toBeHidden()
  expect(await rows(page)).toEqual([['alpha', 0], ['child', 1], ['beta', 1], ['gamma', 0]])
  expect(await caret(page)).toEqual({ row: 'gamma', field: 'title' })
})

test('a long outline: the row after the moved one takes the caret', async ({ page }) => {
  const lines = ['target', ...Array.from({ length: 120 }, (_, i) => `row ${i}`), 'moving', 'after']
  await typeRows(page, ...lines)
  await page.keyboard.press('ArrowUp')
  expect(await caret(page)).toEqual({ row: 'moving', field: 'title' })
  await page.keyboard.press('Alt+Shift+K')
  await page.keyboard.type('target')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Teleport' })).toBeHidden()
  expect(await caret(page)).toEqual({ row: 'after', field: 'title' })
})
