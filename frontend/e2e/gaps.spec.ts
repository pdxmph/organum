import { expect, test, type Page } from '@playwright/test'

// A blank line between paragraphs is a short break (0.6em), in the read view and while editing; the blank
// line holding the caret stays a full line, so a new paragraph doesn't jump as it gets its first letter.

const body = (page: Page) => page.locator('[data-field="body"]')
const bodies = (page: Page) => page.evaluate(() => window.__organon!.bodies())

/** The body's content height (padding off), its line height and its font size, in px. */
const metrics = (page: Page, sel: string) =>
  page.locator(sel).evaluate((e) => {
    const s = getComputedStyle(e)
    const height = e.getBoundingClientRect().height - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom)
    const size = parseFloat(s.fontSize)
    return { height, line: parseFloat(s.getPropertyValue('--body-leading')) * size, size }
  })

test.beforeEach(async ({ page }) => {
  await page.goto('/outline')
  await expect(page.locator('[data-field="title"]')).toBeFocused()
  await page.keyboard.type('a')
  await page.keyboard.press('Shift+Enter')
  await expect(body(page)).toBeFocused()
})

test('typing paragraphs: the blank line is short once the caret leaves it, and the text is exact', async ({ page }) => {
  await page.keyboard.type('One.')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  // The caret's blank line is a full line.
  let m = await metrics(page, '[data-field="body"]')
  expect(await page.locator('[data-field="body"] .md-gap--caret').count()).toBe(0) // caret is on the empty last line
  await page.keyboard.type('Two.')
  expect(await bodies(page)).toEqual({ a: 'One.\n\nTwo.' })
  m = await metrics(page, '[data-field="body"]')
  // Two lines and a short break.
  expect(m.height).toBeCloseTo(2 * m.line + 0.6 * m.size, 0)
  // Up onto the blank line: it opens to a full line.
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('[data-field="body"] .md-gap--caret')).toHaveCount(1)
  m = await metrics(page, '[data-field="body"]')
  expect(m.height).toBeCloseTo(3 * m.line, 0)
  // Typing there makes it a paragraph of its own.
  await page.keyboard.type('Mid.')
  expect(await bodies(page)).toEqual({ a: 'One.\nMid.\nTwo.' })
  await expect(page.locator('[data-field="body"] .md-gap')).toHaveCount(0)
  m = await metrics(page, '[data-field="body"]')
  expect(m.height).toBeCloseTo(3 * m.line, 0)
})

test('the read view draws the same short break', async ({ page }) => {
  await page.keyboard.type('One.')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Two.')
  const editing = await metrics(page, '[data-field="body"]')
  await page.keyboard.press('Escape')
  await page.locator('[data-body-view]').waitFor()
  await page.evaluate(() => document.documentElement.setAttribute('data-density', 'full'))
  const view = await metrics(page, '[data-body-view]')
  expect(view.height).toBeCloseTo(editing.height, 0)
})

test('Writing mode: the zoomed heading prose gets the same short break', async ({ page }) => {
  await page.keyboard.type('Essay')
  const id = await page.locator('[data-node-id]').first().getAttribute('data-node-id')
  await page.evaluate((id) => localStorage.setItem('organon:writing', JSON.stringify({ [id!]: true })), id)
  await page.evaluate(() => window.__organon!.flush())
  await page.goto(`/n/${id}`)
  await page.locator('.outline-zoom-body').click()
  await page.keyboard.type('One.')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Two.')
  const m = await metrics(page, '.outline-zoom-body [data-field="body"]')
  expect(m.height).toBeCloseTo(2 * m.line + 0.6 * m.size, 0)
})
