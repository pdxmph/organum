import { expect, test, type Page } from '@playwright/test'

// Org tables in a body (issue #18). Each test gets a fresh browser context, so IndexedDB starts empty.

function bodies(page: Page) {
  return page.evaluate(() => window.__organon!.bodies())
}

/** The caret's plain-text offset in the focused field. */
function offset(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement
    const sel = document.getSelection()!
    const range = document.createRange()
    range.selectNodeContents(el)
    range.setEnd(sel.focusNode!, sel.focusOffset)
    return range.toString().length
  })
}

const body = (page: Page) => page.locator('[data-field="body"]')

test.beforeEach(async ({ page }) => {
  await page.goto('/outline')
  await expect(page.locator('[data-field="title"]')).toBeFocused()
  await page.keyboard.type('Groceries')
  await page.keyboard.press('Shift+Enter')
  await expect(body(page)).toBeFocused()
})

test('Tab aligns a typed row and moves through cells, adding a row; Shift+Tab goes back; Opt+X realigns', async ({ page }) => {
  await page.keyboard.type('|item|qty')
  await page.keyboard.press('Tab')
  expect((await bodies(page)).Groceries).toBe('| item | qty |\n|      |     |')
  expect(await offset(page)).toBe(17)
  await expect(body(page)).toHaveClass(/row-body--table/)
  await page.keyboard.type('milk')
  await page.keyboard.press('Tab')
  await page.keyboard.type('2')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  expect(await offset(page)).toBe(9)
  await page.keyboard.press('Alt+KeyX')
  expect((await bodies(page)).Groceries).toBe('| item | qty |\n| milk | 2   |')
  // Still one row: no Tab reached the outline.
  await expect(page.locator('[data-node-id]')).toHaveCount(1)
})

test('|- then Tab draws a rule; leaving the body draws the table with its header', async ({ page }) => {
  await page.keyboard.type('|a|bb')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('|-')
  await page.keyboard.press('Tab')
  await page.keyboard.type('x')
  expect((await bodies(page)).Groceries).toBe('| a | bb |\n|---+----|\n| x  |    |')
  await page.keyboard.press('Escape')
  await expect(body(page)).toHaveCount(0)
  const table = page.locator('[data-body-view] table.md-table')
  await expect(table.locator('th')).toHaveText(['a', 'bb'])
  await expect(table.locator('td')).toHaveText(['x', ''])
})

test('off a table line the body keeps its own font', async ({ page }) => {
  await page.keyboard.type('plain | text')
  await expect(body(page)).not.toHaveClass(/row-body--table/)
})
