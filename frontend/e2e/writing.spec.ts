import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 1000, height: 700 } })

// Writing mode reads as one document: the zoomed heading's own prose opens it and scrolls with the
// rows under it, rather than staying pinned in the header while they slide beneath.
test('the zoomed heading prose scrolls with the rows', async ({ page }) => {
  await page.goto('/outline')
  await expect(page.locator('[data-field="title"]')).toBeFocused()
  await page.keyboard.type('Essay')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  for (let i = 0; i < 6; i++) {
    if (i) await page.keyboard.press('Enter')
    await page.keyboard.type(`Section ${i}`)
    await page.keyboard.press('Shift+Enter')
    await page.keyboard.type('Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor. '.repeat(4))
    await page.keyboard.press('Escape')
  }
  const id = await page.locator('[data-node-id]').first().getAttribute('data-node-id')
  await page.evaluate((id) => localStorage.setItem('organon:writing', JSON.stringify({ [id!]: true })), id)
  await page.evaluate(() => window.__organon!.flush())
  await page.goto(`/n/${id}`)
  await page.locator('.outline-zoom-body').click()
  await page.keyboard.type('The opening paragraph.')
  // Out of the prose without leaving the zoom (Escape would zoom out, issue #70).
  await page.locator('.outline-zoom-body [data-field="body"]').evaluate((e) => (e as HTMLElement).blur())

  const top = (sel: string) => page.locator(sel).first().evaluate((e) => e.getBoundingClientRect().top)
  const prose = await top('.outline-zoom-body')
  const section = await top('.row[data-depth="0"]')
  // The first section sits below the prose, not under it.
  expect(section).toBeGreaterThan(prose + 20)

  await page.mouse.move(500, 500)
  await page.mouse.wheel(0, 300)
  await expect.poll(() => top('.outline-zoom-body')).toBeLessThan(prose - 200)
  // Prose and rows moved together.
  expect((await top('.row[data-depth="0"]')) - (await top('.outline-zoom-body'))).toBeCloseTo(section - prose, 0)
})

// Issue #70: Escape always goes up a rung. From the zoomed heading's prose it zooms out, the caret
// on that heading; with no row focused (a click on the margin) it zooms out too.
test('Escape from Writing mode prose, and from nowhere, gets back to the outline', async ({ page }) => {
  await page.goto('/outline')
  await expect(page.locator('[data-field="title"]')).toBeFocused()
  await page.keyboard.type('Book')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Essay')
  const ids = await page.locator('[data-node-id]').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-node-id')!))
  const [book, essay] = ids
  await page.evaluate((id) => localStorage.setItem('organon:writing', JSON.stringify({ [id]: true })), essay)
  await page.evaluate(() => window.__organon!.flush())
  await page.goto(`/n/${essay}`)
  await page.locator('.outline-zoom-body').click()
  await page.keyboard.type('Prose.')
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(new RegExp(`/n/${book}$`))
  await expect(page.locator(`[data-node-id="${essay}"] [data-field="title"]`)).toBeFocused()
  // Nothing focused: Escape still goes up.
  await page.locator(`[data-node-id="${essay}"] [data-field="title"]`).evaluate((e) => (e as HTMLElement).blur())
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/outline$/)
  await expect(page.locator(`[data-node-id="${book}"] [data-field="title"]`)).toBeFocused()
})
