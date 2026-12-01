import { expect, test, type Page } from '@playwright/test'

// Each test gets a fresh browser context, so IndexedDB starts empty.

/** Each rendered row as [title, depth]. */
function rows(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-node-id]')].map((row) => [
      row.querySelector('[data-field="title"]')!.textContent,
      Number(row.dataset.depth),
    ]),
  )
}

/** Where the caret is: the focused field's row title, field and offset. */
function caret(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    const row = el?.closest<HTMLElement>('[data-node-id]')
    const sel = document.getSelection()!
    let offset = -1
    if (el && sel.rangeCount && el.contains(sel.focusNode)) {
      const range = document.createRange()
      range.selectNodeContents(el)
      range.setEnd(sel.focusNode!, sel.focusOffset)
      offset = range.toString().length
    }
    return {
      row: row?.querySelector('[data-field="title"]')?.textContent ?? null,
      field: el?.dataset.field ?? null,
      offset,
    }
  })
}

function title(page: Page, text: string) {
  return page.locator('[data-field="title"]', { hasText: new RegExp(`^${text}$`) })
}

/** Fires a paste of plain text at the focused element, as the clipboard would. */
function paste(page: Page, text: string) {
  return page.evaluate((t) => {
    const data = new DataTransfer()
    data.setData('text/plain', t)
    document.activeElement!.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
  }, text)
}

/** Waits until buffered typing is written to IndexedDB (dev-server test hook). */
function flush(page: Page) {
  return page.evaluate(() => window.__organon!.flush())
}

/** Types lines as rows, Enter between them. */
async function typeRows(page: Page, ...lines: string[]) {
  for (const [i, line] of lines.entries()) {
    if (i > 0) await page.keyboard.press('Enter')
    await page.keyboard.type(line)
  }
}

test.beforeEach(async ({ page }) => {
  // A controllable clock for the 500 ms typing groups; it runs in real time until fast-forwarded.
  await page.clock.install()
  await page.goto('/outline')
  await expect(page.locator('[data-field="title"]')).toBeFocused()
})

test('Enter makes rows, Tab indents, and a reload shows the same tree', async ({ page }) => {
  await typeRows(page, 'one', 'two', 'three')
  await page.keyboard.press('Tab')
  expect(await rows(page)).toEqual([['one', 0], ['two', 0], ['three', 1]])
  const indents = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-node-id]')].map((r) => parseFloat(getComputedStyle(r).paddingLeft)),
  )
  expect(indents[2]).toBeGreaterThan(indents[1])
  expect(await caret(page)).toEqual({ row: 'three', field: 'title', offset: 5 })

  await flush(page)
  await page.reload()
  await expect(page.locator('[data-node-id]')).toHaveCount(3)
  expect(await rows(page)).toEqual([['one', 0], ['two', 0], ['three', 1]])
})

test('Shift+Tab outdents', async ({ page }) => {
  await typeRows(page, 'a', 'b')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  expect(await rows(page)).toEqual([['a', 0], ['b', 0]])
  expect(await caret(page)).toEqual({ row: 'b', field: 'title', offset: 1 })
})

test('Tab with nothing to indent under keeps the caret in the row', async ({ page }) => {
  await page.keyboard.type('a')
  await page.keyboard.press('Tab')
  expect(await rows(page)).toEqual([['a', 0]])
  expect(await caret(page)).toEqual({ row: 'a', field: 'title', offset: 1 })
})

test('Enter mid-word splits; Backspace at the start joins back', async ({ page }) => {
  await page.keyboard.type('hello')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  expect(await rows(page)).toEqual([['hel', 0], ['lo', 0]])
  expect(await caret(page)).toEqual({ row: 'lo', field: 'title', offset: 0 })

  await page.keyboard.press('Backspace')
  expect(await rows(page)).toEqual([['hello', 0]])
  expect(await caret(page)).toEqual({ row: 'hello', field: 'title', offset: 3 })
})

test('Enter reads the caret where the click put it', async ({ page }) => {
  await typeRows(page, 'hello', 'world')
  await page.keyboard.press('ArrowUp')
  // Click at the far right of "world": the caret lands at its end, after focus fired.
  const box = (await title(page, 'world').boundingBox())!
  await page.mouse.click(box.x + box.width - 2, box.y + box.height / 2)
  await page.keyboard.press('Enter')
  expect(await rows(page)).toEqual([['hello', 0], ['world', 0], ['', 0]])

  const hello = (await title(page, 'hello').boundingBox())!
  await page.mouse.click(hello.x + 1, hello.y + hello.height / 2)
  await page.keyboard.press('Enter')
  expect(await rows(page)).toEqual([['', 0], ['hello', 0], ['world', 0], ['', 0]])
})

test('Backspace in an empty title deletes the row, caret to the end of the row above', async ({ page }) => {
  await typeRows(page, 'a', '')
  expect(await rows(page)).toEqual([['a', 0], ['', 0]])
  await page.keyboard.press('Backspace')
  expect(await rows(page)).toEqual([['a', 0]])
  expect(await caret(page)).toEqual({ row: 'a', field: 'title', offset: 1 })
})

test('Enter in an empty indented row outdents it', async ({ page }) => {
  await typeRows(page, 'a', '')
  await page.keyboard.press('Tab')
  expect(await rows(page)).toEqual([['a', 0], ['', 1]])
  await page.keyboard.press('Enter')
  expect(await rows(page)).toEqual([['a', 0], ['', 0]])
  expect(await caret(page)).toEqual({ row: '', field: 'title', offset: 0 })
})

test('Shift+Enter moves to the body', async ({ page }) => {
  await page.keyboard.type('a')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('note')
  expect(await caret(page)).toEqual({ row: 'a', field: 'body', offset: 4 })
  await expect(page.locator('[data-field="body"]')).toHaveText('note')
})

test('Up and Down step between rows', async ({ page }) => {
  await typeRows(page, 'ab', 'cdef')
  await page.keyboard.press('ArrowUp')
  expect(await caret(page)).toEqual({ row: 'ab', field: 'title', offset: 2 })
  await page.keyboard.press('ArrowDown')
  expect(await caret(page)).toEqual({ row: 'cdef', field: 'title', offset: 2 })
})

test('Alt+Up and Alt+Down move the row and keep the caret', async ({ page }) => {
  await typeRows(page, 'a', 'b', 'cc')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Alt+ArrowUp')
  expect(await rows(page)).toEqual([['a', 0], ['cc', 0], ['b', 0]])
  expect(await caret(page)).toEqual({ row: 'cc', field: 'title', offset: 1 })
  await page.keyboard.press('Alt+ArrowUp')
  expect(await rows(page)).toEqual([['cc', 0], ['a', 0], ['b', 0]])
  expect(await caret(page)).toEqual({ row: 'cc', field: 'title', offset: 1 })
  await page.keyboard.press('Alt+ArrowDown')
  expect(await rows(page)).toEqual([['a', 0], ['cc', 0], ['b', 0]])
  expect(await caret(page)).toEqual({ row: 'cc', field: 'title', offset: 1 })
  await page.keyboard.type('X')
  await expect(title(page, 'cXc')).toBeVisible()
})

test('Alt+Right at the title end zooms in; Alt+Left at its start and Escape zoom out', async ({ page }) => {
  await typeRows(page, 'parent', 'child')
  await page.keyboard.press('Tab')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Meta+ArrowRight') // to the end of "parent"
  await page.keyboard.press('Alt+ArrowRight')
  await expect(page).toHaveURL(/\/n\/[0-9A-Z]{26}$/)
  await expect(page.locator('.outline-heading')).toHaveText('parent')
  expect(await rows(page)).toEqual([['child', 0]])
  expect(await caret(page)).toEqual({ row: 'child', field: 'title', offset: 0 })

  await page.keyboard.press('Alt+ArrowLeft')
  await expect(page).toHaveURL(/\/outline$/)
  expect(await rows(page)).toEqual([['parent', 0], ['child', 1]])
  expect(await caret(page)).toMatchObject({ row: 'child', field: 'title' })

  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Meta+ArrowRight')
  await page.keyboard.press('Alt+ArrowRight')
  await expect(page).toHaveURL(/\/n\//)
  await page.keyboard.press('ArrowRight') // off the start: Escape still zooms out
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/outline$/)
})

test('Alt+Left/Right inside a title jump by word and stay in the view', async ({ page }) => {
  await typeRows(page, 'parent', 'one two three')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(page).toHaveURL(/\/outline$/)
  expect(await caret(page)).toEqual({ row: 'one two three', field: 'title', offset: 8 })
  await page.keyboard.press('Alt+ArrowLeft')
  expect(await caret(page)).toEqual({ row: 'one two three', field: 'title', offset: 4 })
  await page.keyboard.press('Alt+ArrowRight')
  await expect(page).toHaveURL(/\/outline$/)
  expect(await caret(page)).toEqual({ row: 'one two three', field: 'title', offset: 7 })
  expect(await rows(page)).toEqual([['parent', 0], ['one two three', 1]])
})

test('Cmd+Shift+Backspace deletes a parent with its children; one Cmd+Z brings all three back', async ({ page }) => {
  await typeRows(page, 'before', 'parent', 'kid one')
  await page.keyboard.press('Tab')
  await typeRows(page, '', 'kid two', 'after')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  expect(await rows(page)).toEqual([['before', 0], ['parent', 0], ['kid one', 1], ['kid two', 1], ['after', 0]])
  await page.keyboard.press('ArrowUp')
  expect(await caret(page)).toMatchObject({ row: 'parent', field: 'title' })
  await page.clock.fastForward(600)

  await page.keyboard.press('Meta+Shift+Backspace')
  expect(await rows(page)).toEqual([['before', 0], ['after', 0]])
  expect(await caret(page)).toEqual({ row: 'before', field: 'title', offset: 6 })

  await page.keyboard.press('Meta+z')
  expect(await rows(page)).toEqual([['before', 0], ['parent', 0], ['kid one', 1], ['kid two', 1], ['after', 0]])
  expect(await caret(page)).toMatchObject({ row: 'parent', field: 'title' })

  await flush(page)
  await page.reload()
  await expect(page.locator('[data-node-id]')).toHaveCount(5)
})

test('Cmd+Shift+Backspace keeps a row that is the whole view', async ({ page }) => {
  await typeRows(page, 'parent', 'kid')
  await page.keyboard.press('Tab')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Meta+Shift+Backspace')
  expect(await rows(page)).toEqual([['parent', 0], ['kid', 1]])
})

test('Cmd+Up folds and Cmd+Down unfolds', async ({ page }) => {
  await typeRows(page, 'parent', 'child')
  await page.keyboard.press('Tab')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Meta+ArrowUp')
  expect(await rows(page)).toEqual([['parent', 0]])
  await expect(page.getByRole('button', { name: 'Expand parent' })).toBeVisible()
  expect(await caret(page)).toEqual({ row: 'parent', field: 'title', offset: 5 })
  await page.keyboard.press('Meta+ArrowDown')
  expect(await rows(page)).toEqual([['parent', 0], ['child', 1]])
})

test('folding the parent of the focused row moves the caret to the end of the parent title', async ({ page }) => {
  await typeRows(page, 'parent', 'child')
  await page.keyboard.press('Tab')
  await page.getByRole('button', { name: 'Collapse parent' }).click()
  expect(await rows(page)).toEqual([['parent', 0]])
  expect(await caret(page)).toEqual({ row: 'parent', field: 'title', offset: 6 })
})

test('Cmd+Z undoes a split and Cmd+Shift+Z redoes it', async ({ page }) => {
  await page.keyboard.type('hello')
  await page.clock.fastForward(600) // end the typing group
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  expect(await rows(page)).toEqual([['hel', 0], ['lo', 0]])
  await page.keyboard.press('Meta+z')
  expect(await rows(page)).toEqual([['hello', 0]])
  expect(await caret(page)).toEqual({ row: 'hello', field: 'title', offset: 3 })
  await page.keyboard.press('Meta+Shift+z')
  expect(await rows(page)).toEqual([['hel', 0], ['lo', 0]])
  expect(await caret(page)).toEqual({ row: 'lo', field: 'title', offset: 0 })
})

test('quick typing undoes in one Cmd+Z per burst, rewriting the focused field', async ({ page }) => {
  // WebKit's native undo would take both bursts at once; ours groups by 500 ms.
  await page.keyboard.type('hello')
  await page.clock.fastForward(600)
  await page.keyboard.type(' world')
  await page.keyboard.press('Meta+z')
  expect(await rows(page)).toEqual([['hello', 0]])
  expect(await caret(page)).toEqual({ row: 'hello', field: 'title', offset: 5 })
  await page.keyboard.press('Meta+z')
  expect(await rows(page)).toEqual([['', 0]])
  await page.keyboard.press('Meta+Shift+z')
  await page.keyboard.press('Meta+Shift+z')
  expect(await rows(page)).toEqual([['hello world', 0]])
  expect(await caret(page)).toEqual({ row: 'hello world', field: 'title', offset: 11 })
})

test('undo across rows syncs the focused field and returns the caret', async ({ page }) => {
  await page.keyboard.type('abc')
  await page.keyboard.press('Enter')
  await page.keyboard.type('x')
  await page.keyboard.press('Meta+z')
  expect(await rows(page)).toEqual([['abc', 0], ['', 0]])
  expect(await caret(page)).toEqual({ row: '', field: 'title', offset: 0 })
  await page.keyboard.press('Meta+z')
  expect(await rows(page)).toEqual([['abc', 0]])
  expect(await caret(page)).toEqual({ row: 'abc', field: 'title', offset: 3 })
})

test('the first Cmd+Z on a new outline keeps its only row', async ({ page }) => {
  await page.keyboard.press('Meta+z')
  expect(await rows(page)).toEqual([['', 0]])
  await page.keyboard.type('still here')
  expect(await rows(page)).toEqual([['still here', 0]])
})

test('pasting "a\\nb\\nc" makes three siblings with the caret in the last', async ({ page }) => {
  await paste(page, 'a\nb\n\nc')
  expect(await rows(page)).toEqual([['a', 0], ['b', 0], ['c', 0]])
  expect(await caret(page)).toEqual({ row: 'c', field: 'title', offset: 1 })
  await flush(page)
  await page.reload()
  await expect(page.locator('[data-node-id]')).toHaveCount(3)
  expect(await rows(page)).toEqual([['a', 0], ['b', 0], ['c', 0]])
})

test('a one-line paste inserts plain text at the caret', async ({ page }) => {
  await page.keyboard.type('ad')
  await page.keyboard.press('ArrowLeft')
  await paste(page, 'bc')
  expect(await rows(page)).toEqual([['abcd', 0]])
  expect(await caret(page)).toEqual({ row: 'abcd', field: 'title', offset: 3 })
})

test('Backspace on the only row of the view keeps it', async ({ page }) => {
  await page.keyboard.press('Backspace')
  expect(await rows(page)).toEqual([['', 0]])
  expect(await caret(page)).toEqual({ row: '', field: 'title', offset: 0 })
})

test('Backspace keeps an empty row that has children', async ({ page }) => {
  await typeRows(page, 'a', '', 'kid')
  await page.keyboard.press('Tab')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Backspace')
  expect(await rows(page)).toEqual([['a', 0], ['', 0], ['kid', 1]])
  expect(await caret(page)).toEqual({ row: '', field: 'title', offset: 0 })
})

test('Backspace keeps an empty row that has a body', async ({ page }) => {
  await typeRows(page, 'a', '')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('note')
  await page.keyboard.press('ArrowUp')
  expect(await caret(page)).toMatchObject({ row: '', field: 'title' })
  await page.keyboard.press('Backspace')
  expect(await rows(page)).toEqual([['a', 0], ['', 0]])
  // Unfocused, the body shows as its rendered view.
  await expect(page.locator('[data-body-view]')).toHaveText('note')
})

test('Alt+Right into a leaf lands the caret in a new empty child', async ({ page }) => {
  await page.keyboard.type('leaf')
  await page.keyboard.press('Alt+ArrowRight')
  await expect(page).toHaveURL(/\/n\/[0-9A-Z]{26}$/)
  await expect(page.locator('.outline-heading')).toHaveText('leaf')
  expect(await rows(page)).toEqual([['', 0]])
  expect(await caret(page)).toEqual({ row: '', field: 'title', offset: 0 })
  await page.keyboard.type('kid')
  await page.keyboard.press('Escape')
  expect(await rows(page)).toEqual([['leaf', 0], ['kid', 1]])
})

test('Down from a title visits its own body before the next row', async ({ page }) => {
  await typeRows(page, 'a', 'b')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('note')
  await page.keyboard.press('ArrowUp')
  expect(await caret(page)).toMatchObject({ row: 'a', field: 'title' })
  await page.keyboard.press('ArrowDown')
  expect(await caret(page)).toMatchObject({ row: 'a', field: 'body' })
  await page.keyboard.press('ArrowDown')
  expect(await caret(page)).toMatchObject({ row: 'b', field: 'title' })
})

test('Cmd+Up on a row without children changes nothing and keeps the caret', async ({ page }) => {
  await page.keyboard.type('abc')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Meta+ArrowUp')
  expect(await caret(page)).toEqual({ row: 'abc', field: 'title', offset: 2 })
  await expect(page.getByRole('button', { name: /Expand|Collapse/ })).toHaveCount(0)
})

test('Opt+H opens the keys with the caret in their search; Escape clears, then closes, and the caret is back in the row (issue #24)', async ({ page }) => {
  await typeRows(page, 'alpha', 'beta')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  expect(await caret(page)).toEqual({ row: 'beta', field: 'title', offset: 2 })
  await page.keyboard.press('Alt+KeyH')
  const search = page.getByRole('searchbox', { name: 'Find a key or command' })
  await expect(search).toBeFocused()
  await page.keyboard.type('alt teleport')
  const panel = page.locator('aside.help--panel')
  await expect(panel.getByText('Opt+Shift+K')).toBeVisible()
  await expect(panel.getByText('Opt+T', { exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(search).toHaveValue('')
  await expect(panel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect.poll(() => caret(page)).toEqual({ row: 'beta', field: 'title', offset: 2 })
  expect(await rows(page)).toEqual([['alpha', 0], ['beta', 0]])
  // Opt+H from the search closes the keys too, types nothing, and gives the row back.
  await page.keyboard.press('Alt+KeyH')
  await expect(search).toBeFocused()
  await page.keyboard.press('Alt+KeyH')
  await expect(panel).toHaveCount(0)
  await expect.poll(() => caret(page)).toEqual({ row: 'beta', field: 'title', offset: 2 })
})
