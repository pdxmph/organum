import { expect, test, type Page } from '@playwright/test'

// Issue #8. Each test gets a fresh browser context, so IndexedDB and localStorage start empty.

const titles = (page: Page) => page.locator('[data-field="title"]').allTextContents()

const active = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    return { tag: el?.tagName ?? null, field: el?.dataset.field ?? null, zoomBody: !!el?.closest('.outline-zoom-body') }
  })

async function twoRows(page: Page) {
  await page.goto('/outline')
  await expect(page.locator('[data-field="title"]')).toBeFocused()
  await page.keyboard.type('one')
  await page.keyboard.press('Enter')
  await page.keyboard.type('two')
  await page.evaluate(() => window.__organon!.flush())
}

test('from the Agenda, Opt+L puts the caret in the first row: typing lands', async ({ page }) => {
  await twoRows(page)
  await page.goto('/')
  await expect(page.locator('main.agenda')).toBeVisible()
  await page.keyboard.press('Alt+KeyL')
  await expect(page.locator('[data-field="title"]').first()).toBeFocused()
  await page.keyboard.type('X')
  expect(await titles(page)).toEqual(['Xone', 'two'])
})

test('a key typed after focus left the rows goes back to the row it left', async ({ page }) => {
  await twoRows(page)
  // Click the empty margin below the rows: focus leaves them.
  const box = (await page.locator('.outline-scroll').boundingBox())!
  await page.mouse.click(box.x + 5, box.y + box.height - 5)
  await expect.poll(() => active(page)).toMatchObject({ tag: 'BODY' })
  await page.keyboard.type('!')
  expect(await titles(page)).toEqual(['one', 'two!'])
})

test('Settings > Start: the app opens on the chosen view; a deep link still opens where it points', async ({ page }) => {
  await page.goto('/settings')
  await page.getByRole('combobox', { name: 'Open on' }).selectOption('outline')
  await page.goto('/')
  await expect(page).toHaveURL(/\/outline$/)
  await expect(page.locator('.outline')).toBeVisible()
  await page.goto('/open')
  await expect(page).toHaveURL(/\/open$/)
})

test.describe('Emacs keys', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('organon:keys', 'emacs'))
  })

  test("Writing mode: M-RET in the zoomed heading's prose makes a heading and keeps the caret", async ({ page }) => {
    await page.goto('/outline')
    await expect(page.locator('[data-field="title"]')).toBeFocused()
    await page.keyboard.type('Essay')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Alt+ArrowRight')
    await page.keyboard.type('Part one')
    await page.evaluate(() => window.__organon!.flush())
    const id = await page.locator('[data-node-id]').first().getAttribute('data-node-id')
    await page.goto(`/n/${id}`)
    // The caret is in Part one on arrival, so Option is Meta: Writing mode by its Emacs chord.
    await expect(page.locator('[data-field="title"]').first()).toBeFocused()
    await page.keyboard.press('Control+KeyC')
    await page.keyboard.press('Control+KeyX')
    await page.keyboard.press('KeyW')
    await page.locator('.outline-zoom-body').click()
    await page.keyboard.type('intro')
    await page.keyboard.press('Alt+Enter')
    await expect.poll(() => active(page)).toEqual({ tag: 'DIV', field: 'title', zoomBody: false })
    await page.keyboard.type('Prelude')
    expect(await titles(page)).toEqual(['Prelude', 'Part one'])
  })

  test('M-< and M-> go to the start and end of the view', async ({ page }) => {
    await twoRows(page)
    await page.keyboard.press('Alt+Shift+Comma')
    await page.keyboard.type('[')
    await page.keyboard.press('Alt+Shift+Period')
    await page.keyboard.type(']')
    expect(await titles(page)).toEqual(['[one', 'two]'])
  })
})
