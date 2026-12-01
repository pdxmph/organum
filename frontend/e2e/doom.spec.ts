import { expect, test } from '@playwright/test'

// Issue #27: Doom mode's leader and which-key menu, in a real browser (Option-Space types a
// no-break space, so the leader must be read by its physical key).

test.describe('Doom keys', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('organon:keys', 'doom'))
  })

  test('from the Agenda, the leader opens the menu; o t opens Open tasks', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('main.agenda')).toBeVisible()
    await page.keyboard.press('Alt+Space')
    await expect(page.locator('.echo-line')).toHaveText('M-SPC-')
    const menu = page.getByTestId('which-key')
    await expect(menu).toContainText('+open')
    await expect(menu).toContainText('+org')
    await page.keyboard.press('o')
    await expect(menu).toContainText('Open tasks')
    await page.keyboard.press('t')
    await expect(page).toHaveURL(/\/open$/)
    await expect(menu).toHaveCount(0)
  })

  test('in a row, the leader runs org keys and types nothing; Escape closes the menu', async ({ page }) => {
    await page.goto('/outline')
    const title = page.locator('[data-field="title"]').first()
    await expect(title).toBeFocused()
    await page.keyboard.type('task')
    await page.keyboard.press('Alt+Space')
    await page.keyboard.press('m')
    await page.keyboard.press('t')
    await expect(page.locator('[data-todo="TODO"]')).toHaveCount(1)
    await expect(title).toHaveText('task')
    await page.keyboard.press('Alt+Space')
    await expect(page.getByTestId('which-key')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('which-key')).toHaveCount(0)
    // Escape closed the menu only: the caret is still in the row.
    await expect(title).toBeFocused()
  })

  test('Settings: a new leader takes over from Option-Space', async ({ page }) => {
    await page.goto('/settings')
    const field = page.getByLabel('Leader key')
    await field.click()
    await page.keyboard.press('Control+Space')
    await expect(field).toHaveValue('C-SPC')
    await page.goto('/')
    await expect(page.locator('main.agenda')).toBeVisible()
    await page.keyboard.press('Control+Space')
    await expect(page.locator('.echo-line')).toHaveText('C-SPC-')
  })
})
