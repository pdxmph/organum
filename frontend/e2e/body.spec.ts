import { expect, test, type Page } from '@playwright/test'

// Each test gets a fresh browser context, so IndexedDB starts empty.

/** Each rendered row's title. */
function titles(page: Page) {
  return page.locator('[data-node-id] [data-field="title"]').allTextContents()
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

/** Every live node's body in the store, keyed by title. */
function bodies(page: Page) {
  return page.evaluate(() => window.__organon!.bodies())
}

function flush(page: Page) {
  return page.evaluate(() => window.__organon!.flush())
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

/** Types lines with Enter between them. */
async function typeLines(page: Page, ...lines: string[]) {
  for (const [i, line] of lines.entries()) {
    if (i > 0) await page.keyboard.press('Enter')
    await page.keyboard.type(line)
  }
}

const body = (page: Page) => page.locator('[data-field="body"]')
const bodyView = (page: Page) => page.locator('[data-body-view]')

test.beforeEach(async ({ page }) => {
  await page.clock.install()
  await page.goto('/outline')
  await expect(page.locator('[data-field="title"]')).toBeFocused()
})

test('Shift+Enter then typing lands in the body and persists to body', async ({ page }) => {
  await page.keyboard.type('a')
  await page.keyboard.press('Shift+Enter')
  await expect(body(page)).toBeFocused()
  expect(await caret(page)).toEqual({ row: 'a', field: 'body', offset: 0 })
  await page.keyboard.type('a note')
  expect(await bodies(page)).toEqual({ a: 'a note' })

  await flush(page)
  await page.reload()
  await expect(bodyView(page)).toHaveText('a note')
  expect(await bodies(page)).toEqual({ a: 'a note' })
})

test('Shift+Enter on a row with a body puts the caret at its start', async ({ page }) => {
  await page.keyboard.type('a')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('note')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Shift+Enter')
  expect(await caret(page)).toEqual({ row: 'a', field: 'body', offset: 0 })
})

test('Enter in a body inserts a newline, keeps one node, and newlines round-trip', async ({ page }) => {
  await page.keyboard.type('a')
  await page.keyboard.press('Shift+Enter')
  await typeLines(page, 'one', 'two', '', 'x')
  expect(await titles(page)).toEqual(['a'])
  expect(await bodies(page)).toEqual({ a: 'one\ntwo\n\nx' })
  expect(await caret(page)).toEqual({ row: 'a', field: 'body', offset: 10 })

  // A newline at the very end is kept as one "\n" (not the browser's extra placeholder).
  await page.keyboard.press('Enter')
  expect(await bodies(page)).toEqual({ a: 'one\ntwo\n\nx\n' })
  expect(await titles(page)).toEqual(['a'])

  await flush(page)
  await page.reload()
  expect(await bodies(page)).toEqual({ a: 'one\ntwo\n\nx\n' })
  // Calm (the default) folds an unfocused note to one line; Full shows it all: three lines of text, the trailing
  // empty one, and the blank line between them as a short break (0.6em, so it rounds away here).
  const lines = async () => {
    // A body with blank lines sets no line height of its own (index.css .md-gap): read the body's leading.
    const lineHeight = await bodyView(page).evaluate((e) => {
      const s = getComputedStyle(e)
      return parseFloat(s.getPropertyValue('--body-leading')) * parseFloat(s.fontSize)
    })
    const height = (await bodyView(page).boundingBox())!.height
    return Math.round(height / lineHeight)
  }
  // The outline puts the caret in the row on arrival (issue #8), and Calm shows a focused row's whole note.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await expect.poll(lines).toBe(1)
  await page.evaluate(() => localStorage.setItem('organon:density', 'full'))
  await page.reload()
  expect(await lines()).toBe(4)
})

test('Escape in a body returns to the end of the title, staying in the view', async ({ page }) => {
  await page.keyboard.type('abc')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('n')
  await page.keyboard.press('Escape')
  expect(await caret(page)).toEqual({ row: 'abc', field: 'title', offset: 3 })
  await expect(page).toHaveURL(/\/outline$/)
  expect(await bodies(page)).toEqual({ abc: 'n' })
})

test('Backspace at the start of an empty body removes it, caret to the title end', async ({ page }) => {
  await page.keyboard.type('abc')
  await page.keyboard.press('Shift+Enter')
  await expect(body(page)).toBeFocused()
  await page.keyboard.press('Backspace')
  expect(await caret(page)).toEqual({ row: 'abc', field: 'title', offset: 3 })
  await expect(body(page)).toHaveCount(0)
  await expect(bodyView(page)).toHaveCount(0)
  expect(await titles(page)).toEqual(['abc'])
})

test('Backspace at the start of a non-empty body changes nothing', async ({ page }) => {
  await page.keyboard.type('abc')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('note')
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Backspace')
  expect(await titles(page)).toEqual(['abc'])
  expect(await bodies(page)).toEqual({ abc: 'note' })
  expect(await caret(page)).toEqual({ row: 'abc', field: 'body', offset: 0 })
})

test('Up and Down step through the lines of a body, then to the rows around it', async ({ page }) => {
  await typeLines(page, 'a', 'b')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Shift+Enter')
  await typeLines(page, 'l1', 'l2', 'l3', '')
  expect(await bodies(page)).toEqual({ a: 'l1\nl2\nl3\n', b: '' })

  // From the empty last line, Up walks the lines one by one, then to the title.
  await page.keyboard.press('ArrowUp')
  expect(await caret(page)).toMatchObject({ field: 'body', offset: 6 })
  await page.keyboard.press('ArrowUp')
  expect(await caret(page)).toMatchObject({ field: 'body', offset: 3 })
  await page.keyboard.press('ArrowUp')
  expect(await caret(page)).toMatchObject({ field: 'body', offset: 0 })
  await page.keyboard.press('ArrowUp')
  expect(await caret(page)).toMatchObject({ row: 'a', field: 'title' })

  await page.keyboard.press('ArrowDown')
  expect(await caret(page)).toMatchObject({ row: 'a', field: 'body' })
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown')
  expect(await caret(page)).toEqual({ row: 'a', field: 'body', offset: 9 })
  await page.keyboard.press('ArrowDown')
  expect(await caret(page)).toMatchObject({ row: 'b', field: 'title' })
})

test('the row grows with a 10-line body, pushing the next row down', async ({ page }) => {
  await paste(page, 'r0\nr1\nr2')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Shift+Enter')
  const one = (await body(page).boundingBox())!.height
  await typeLines(page, ...Array.from({ length: 10 }, (_, i) => `line ${i + 1}`))
  const box = (await body(page).boundingBox())!
  expect(box.height).toBeGreaterThan(one * 9)
  const next = (await page.locator('[data-node-id]').nth(2).boundingBox())!
  expect(next.y).toBeGreaterThanOrEqual(box.y + box.height - 1)
})

test('a body typed at the bottom of a long outline keeps its caret in view', async ({ page }) => {
  await paste(page, Array.from({ length: 40 }, (_, i) => `r${i}`).join('\n'))
  await page.keyboard.press('Shift+Enter')
  await typeLines(page, ...Array.from({ length: 10 }, (_, i) => `line ${i + 1}`))
  expect(await bodies(page)).toMatchObject({ r39: Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n') })
  const scroller = (await page.locator('.outline-scroll').boundingBox())!
  const caretBox = await page.evaluate(() => {
    const r = document.getSelection()!.getRangeAt(0).getClientRects()
    const box = r[r.length - 1] ?? document.getSelection()!.getRangeAt(0).getBoundingClientRect()
    return { top: box.top, bottom: box.bottom }
  })
  expect(caretBox.top).toBeGreaterThanOrEqual(scroller.y)
  expect(caretBox.bottom).toBeLessThanOrEqual(scroller.y + scroller.height)
  // Ten lines of body sit inside the row: the row's measured box holds them.
  const row = (await page.locator('[data-node-id]', { has: body(page) }).boundingBox())!
  const b = (await body(page).boundingBox())!
  expect(row.y + row.height).toBeGreaterThanOrEqual(b.y + b.height - 1)
})

test('an unfocused body renders org markup; focusing it swaps back to the plain text', async ({ page }) => {
  const source = 'a *bold* /it/ =c= ~d~ [[https://example.com/x][site]] [[https://example.org]]'
  await typeLines(page, 'a', 'b')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type(source)
  // While focused, the body is plain text: no markup elements.
  await expect(body(page).locator('*')).toHaveCount(0)

  await page.keyboard.press('Escape')
  await expect(body(page)).toHaveCount(0)
  const view = bodyView(page)
  await expect(view.locator('.md-bold')).toHaveText('*bold*')
  await expect(view.locator('.md-italic')).toHaveText('/it/')
  await expect(view.locator('.md-code')).toHaveText(['=c=', '~d~'])
  const link = view.locator('a.md-link').first()
  await expect(link).toHaveText('site')
  await expect(link).toHaveAttribute('href', 'https://example.com/x')
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener')
  await expect(view.locator('a.md-link').nth(1)).toHaveText('https://example.org')

  // A click on the rendered text puts the caret at the same place in the source.
  const bold = (await view.locator('.md-bold').boundingBox())!
  await page.mouse.click(bold.x + bold.width - 1, bold.y + bold.height / 2)
  await expect(body(page)).toBeFocused()
  await expect(body(page)).toHaveText(source)
  await expect(bodyView(page)).toHaveCount(0)
  expect(await caret(page)).toEqual({ row: 'a', field: 'body', offset: 8 })
  await page.keyboard.type('!')
  expect((await bodies(page)).a).toBe(source.replace('*bold*', '*bold*!'))

  // Leaving for another row swaps back to the rendered view.
  await page.locator('[data-field="title"]').nth(1).click()
  await expect(bodyView(page).locator('.md-bold')).toHaveText('*bold*')
})
