import { expect, test } from '@playwright/test'

// Issue #44: the which-key menu groups its keys by kind under small headings, in smaller type, each
// group as wide as its entries, packed close (no wide gaps), and on a laptop-wide window it cuts no
// label short.

test.describe('which-key layout', () => {
  test.use({ viewport: { width: 1440, height: 900 } })
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('organon:keys', 'emacs')
      localStorage.setItem('organon:emacsWhichKey', '1')
    })
  })

  test('C-c: grouped under headings, packed close, nothing truncated', async ({ page }) => {
    await page.goto('/outline')
    const title = page.locator('[data-field="title"]').first()
    await expect(title).toBeFocused()
    await page.keyboard.press('Control+c')
    const menu = page.getByTestId('which-key')
    await expect(menu).toBeVisible()
    await expect(menu).toContainText('Tick the checkbox at the caret; in a table, realign it')
    await expect(menu.locator('.which-key-heading')).toHaveText(['Navigation', 'Structure', 'Tasks', 'Views'])
    // Tasks lists Cycle TODO; Navigation lists Next heading.
    await expect(menu.locator('.which-key-section', { hasText: 'Tasks' })).toContainText('Cycle TODO')
    await expect(menu.locator('.which-key-section', { hasText: 'Navigation' })).toContainText('Next heading')

    const cut = await menu
      .locator('li > span:last-child')
      .evaluateAll((spans) => spans.filter((s) => s.scrollWidth > s.clientWidth).map((s) => s.textContent))
    expect(cut).toEqual([])

    // Within a row of sections, and within a section's columns, the widest label sits close to
    // what follows it: no gap wider than 40px between a label's end and the next column's start.
    const gaps = await menu.evaluate((el) => {
      const lists = [...el.querySelectorAll('.which-key-entries')].map((ul) => {
        const r = ul.getBoundingClientRect()
        const right = Math.max(...[...ul.querySelectorAll('li')].map((li) => li.lastElementChild!.getBoundingClientRect().right))
        return { top: r.top, left: r.left, right }
      })
      const out: number[] = []
      for (const a of lists) {
        const next = lists.filter((b) => b.left > a.left && Math.abs(b.top - a.top) < 40).sort((x, y) => x.left - y.left)[0]
        if (next) out.push(next.left - a.right)
      }
      return out
    })
    expect(gaps.length).toBeGreaterThan(0)
    for (const g of gaps) expect(g).toBeLessThanOrEqual(40)

    const size = await menu.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
    expect(size).toBeLessThanOrEqual(13.5)
    const box = await menu.boundingBox()
    expect(box!.width).toBeLessThanOrEqual(1440 - 32)
    // Centred in the window.
    expect(Math.abs(box!.x + box!.width / 2 - 720)).toBeLessThanOrEqual(1)
  })

  test('narrow window: still centred, within the gutters', async ({ page }) => {
    await page.setViewportSize({ width: 700, height: 900 })
    await page.goto('/outline')
    await expect(page.locator('[data-field="title"]').first()).toBeFocused()
    await page.keyboard.press('Control+c')
    const box = (await page.getByTestId('which-key').boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(16 - 1)
    expect(box.x + box.width).toBeLessThanOrEqual(700 - 16 + 1)
    expect(Math.abs(box.x + box.width / 2 - 350)).toBeLessThanOrEqual(1)
  })
})
