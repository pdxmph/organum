import { expect, test, type Page } from '@playwright/test'

// Save and Save As (issue #31). Each test gets a fresh browser context, so IndexedDB starts empty.
// WebKit has no showSaveFilePicker, so the Safari path is the real one; the Chrome path is a stub.

/** A stand-in for Chrome's picker: each chosen file's writes land in window.__saved[name]. */
async function stubPicker(page: Page, names: string[]) {
  await page.addInitScript((queue) => {
    const w = window as unknown as Record<string, unknown>
    const saved: Record<string, string> = {}
    w.__saved = saved
    w.__picks = 0
    w.showSaveFilePicker = async () => {
      const name = queue[(w.__picks as number)++] ?? 'extra.org'
      return {
        name,
        createWritable: async () => {
          let buf = ''
          return { write: async (d: string) => void (buf += d), close: async () => void (saved[name] = buf) }
        },
        queryPermission: async () => 'granted',
      }
    }
  }, names)
}

async function start(page: Page, backend: 'local' | 'server') {
  if (backend === 'local') await page.addInitScript(() => localStorage.setItem('organon:backend', 'local'))
  await page.goto('/outline')
  await expect(page.locator('[data-field="title"]')).toBeFocused()
  await page.keyboard.type('Groceries')
}

const saved = (page: Page) => page.evaluate(() => (window as unknown as { __saved: Record<string, string> }).__saved)
const picks = (page: Page) => page.evaluate(() => (window as unknown as { __picks: number }).__picks)

test('local, no picker (Safari): Cmd+S downloads the outline as a dated .org', async ({ page }) => {
  await start(page, 'local')
  const download = page.waitForEvent('download')
  await page.keyboard.press('Meta+s')
  const d = await download
  expect(d.suggestedFilename()).toMatch(/^organon-\d{4}-\d{2}-\d{2}\.org$/)
  await expect(page.locator('.echo-line')).toHaveText(/^Downloaded organon-/)
  // The caret is still in the row, and the key typed nothing.
  await expect(page.locator('[data-field="title"]')).toHaveText('Groceries')
  await expect(page.locator('[data-field="title"]')).toBeFocused()
})

test('local, with a picker: the first Save asks, later saves write the same file, Save As asks again', async ({ page }) => {
  await stubPicker(page, ['mine.org', 'other.org'])
  await start(page, 'local')
  await page.keyboard.press('Meta+s')
  await expect(page.locator('.echo-line')).toHaveText('Saved to mine.org')
  expect((await saved(page))['mine.org']).toContain('* Groceries')

  await page.keyboard.type(' and milk')
  await page.keyboard.press('Meta+s')
  await expect.poll(async () => (await saved(page))['mine.org']).toContain('* Groceries and milk')
  expect(await picks(page)).toBe(1)

  await page.keyboard.press('Meta+Shift+s')
  await expect(page.locator('.echo-line')).toHaveText('Saved to other.org')
  expect(await picks(page)).toBe(2)

  // Settings > Data names the file, and Forget file makes the next Save ask again. In the app, not a
  // reload: the stub's handle can't be stored in IndexedDB as a real one is.
  await page.keyboard.press('Alt+Comma')
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByText('Cmd+S saves to')).toContainText('other.org')
  await page.getByRole('button', { name: 'Forget file' }).click()
  await expect(page.getByText('The first save asks where')).toBeVisible()
})

test('server: the first save says it is a snapshot; Don\'t show this again stops it', async ({ page }) => {
  await stubPicker(page, ['snap.org', 'snap.org'])
  await start(page, 'server')
  await page.keyboard.press('Meta+s')
  const dialog = page.getByRole('dialog', { name: 'Save a snapshot' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText("The server copy is the live one: the file won't change unless you save again.")
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  expect(await picks(page)).toBe(0)

  await page.keyboard.press('Meta+s')
  await page.getByLabel("Don't show this again").check()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.echo-line')).toHaveText('Saved a snapshot to snap.org')

  await page.locator('[data-field="title"]').focus()
  await page.keyboard.press('Meta+s')
  await expect(dialog).toBeHidden()
  await expect.poll(() => picks(page)).toBe(1)
})

test('Emacs keys: C-x C-s saves and C-x C-w saves as', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('organon:keys', 'emacs'))
  await stubPicker(page, ['e.org', 'w.org'])
  await start(page, 'local')
  await page.keyboard.press('Control+x')
  await page.keyboard.press('Control+s')
  await expect(page.locator('.echo-line')).toHaveText('Saved to e.org')
  await page.keyboard.press('Control+x')
  await page.keyboard.press('Control+w')
  await expect(page.locator('.echo-line')).toHaveText('Saved to w.org')
})
