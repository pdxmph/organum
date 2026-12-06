import { expect, test, type Page } from '@playwright/test'

// Desktop project. Org look (issue #89) in a real browser: the stars' column lines the body up under the
// title text, and the look flips with Opt+Shift+M.

async function outline(page: Page) {
  await page.goto('/outline')
  await expect(page.locator('[data-field="title"]')).toBeFocused()
  await page.keyboard.type('Project')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Write the draft')
  await page.keyboard.press('Alt+KeyT')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('Some *bold* prose under it.')
  await page.keyboard.press('Escape')
}

const rowNamed = (page: Page, title: string) =>
  page.locator('.outline-page [data-node-id]').filter({ has: page.locator('[data-field="title"]', { hasText: title }) })

test('Org look: stars by level, the bare keyword, and the body under the title text', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('organon:look', 'org'))
  await outline(page)
  const task = rowNamed(page, 'Write the draft')
  await expect(task.locator('.bullet--stars')).toHaveText('**')
  await expect(task.locator('.chip')).toHaveText('TODO')
  const chipBox = (await task.locator('.chip').boundingBox())!
  const bodyBox = (await task.locator('.row-body').boundingBox())!
  const starsBox = (await task.locator('.bullet--stars').boundingBox())!
  // The body starts where the stars' column ends: under the keyword, as org-adapt-indentation puts it.
  expect(Math.abs(bodyBox.x - chipBox.x)).toBeLessThan(2)
  expect(Math.abs(starsBox.x + starsBox.width - chipBox.x)).toBeLessThan(10)
  // No chip pill: the keyword has no background.
  expect(await task.locator('.chip').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
  // The emphasis markers stay on show around the bold.
  await expect(task.locator('.row-body .md-mark').first()).toBeVisible()
})

// A picture of the look in Paper and Catppuccin Mocha, for review: ORG_LOOK_SHOTS=<dir> npx playwright test org-look.
for (const theme of ['paper', 'catppuccin-mocha']) {
  test(`screenshot: ${theme}`, async ({ page }) => {
    test.skip(!process.env.ORG_LOOK_SHOTS, 'only when asked for')
    await page.addInitScript(
      ([t]) => {
        localStorage.setItem('organon:look', 'org')
        localStorage.setItem('organon:density', 'full')
        localStorage.setItem('organon:theme', t)
      },
      [theme],
    )
    await outline(page)
    // A sibling task with a priority, a deadline and a checklist, and a folded heading after it.
    await page.locator('[data-field="title"]', { hasText: 'Write the draft' }).click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Send it to the editor')
    await page.keyboard.press('Alt+KeyT')
    await page.keyboard.press('Alt+KeyT')
    await page.keyboard.press('Alt+Digit1')
    await page.keyboard.press('Shift+Enter')
    await page.keyboard.type('- [x] proofread\n- [ ] attach the photos')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    await page.locator('[data-field="title"]', { hasText: 'Project' }).click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.type('Reading list')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    await page.keyboard.type('Middlemarch')
    await page.locator('.outline-page [data-node-id]').filter({ hasText: 'Reading list' }).first().locator('.bullet--stars').waitFor()
    await page.locator('[data-field="title"]', { hasText: 'Reading list' }).click()
    await page.keyboard.press('Escape')
    await page.mouse.click(5, 5)
    await page.screenshot({ path: `${process.env.ORG_LOOK_SHOTS}/org-look-${theme}.png` })
  })
}

test('Opt+Shift+M flips Clean and Org', async ({ page }) => {
  await outline(page)
  const task = rowNamed(page, 'Write the draft')
  await expect(task.locator('.bullet--stars')).toHaveCount(0)
  await page.keyboard.press('Alt+Shift+KeyM')
  await expect(task.locator('.bullet--stars')).toHaveText('**')
  await page.keyboard.press('Alt+Shift+KeyM')
  await expect(task.locator('.bullet--stars')).toHaveCount(0)
})
