import { expect, test, type Page } from '@playwright/test'

// Runs on the mobile project only (iPhone 15 viewport, touch, coarse pointer).
// Each test gets a fresh browser context, so IndexedDB starts empty.

const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Editing' })

/** The focused field's row title and field, or nulls when nothing is focused. */
function caret(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    const row = el?.closest<HTMLElement>('[data-node-id]')
    return {
      row: row?.querySelector('[data-field="title"]')?.textContent ?? null,
      field: el?.dataset.field ?? null,
      depth: row ? Number(row.dataset.depth) : null,
    }
  })
}

async function typeRows(page: Page, ...lines: string[]) {
  for (const [i, line] of lines.entries()) {
    if (i > 0) await page.keyboard.press('Enter')
    await page.keyboard.type(line)
  }
}

/**
 * Emulates the on-screen keyboard opening: the visual viewport shrinks to
 * `fraction` of the layout viewport's height and fires resize, as iOS does.
 */
function openKeyboard(page: Page, fraction: number) {
  return page.evaluate((f) => {
    const vv = window.visualViewport!
    const height = Math.round(window.innerHeight * f)
    Object.defineProperty(vv, 'height', { configurable: true, get: () => height })
    Object.defineProperty(vv, 'offsetTop', { configurable: true, get: () => 0 })
    vv.dispatchEvent(new Event('resize'))
  }, fraction)
}

/** A touch drag on an element from its centre by (dx, dy), as pointer events, ending in pointerup (or pointercancel). */
function drag(page: Page, selector: string, dx: number, dy: number, end: 'pointerup' | 'pointercancel' = 'pointerup') {
  return page.evaluate(
    ({ selector, dx, dy, end }) => {
      const el = document.querySelector<HTMLElement>(selector)!
      const r = el.getBoundingClientRect()
      const x = r.left + r.width / 2
      const y = r.top + r.height / 2
      const fire = (type: string, cx: number, cy: number) =>
        el.dispatchEvent(
          new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', clientX: cx, clientY: cy }),
        )
      fire('pointerdown', x, y)
      fire('pointermove', x + dx / 2, y + dy / 2)
      fire(end, x + dx, y + dy)
    },
    { selector, dx, dy, end },
  )
}

test.beforeEach(async ({ page }) => {
  await page.goto('/outline')
  await expect(page.locator('[data-field="title"]')).toBeFocused()
})

test('the toolbar shows while a row is focused, with 44 px tap targets', async ({ page }) => {
  await expect(toolbar(page)).toBeVisible()
  const buttons = toolbar(page).getByRole('button')
  await expect(buttons).toHaveCount(11)
  for (const box of await buttons.evaluateAll((els) => els.map((b) => b.getBoundingClientRect()))) {
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.height).toBeGreaterThanOrEqual(44)
  }
})

test('a toolbar tap acts on the focused row and leaves the caret in it', async ({ page }) => {
  await typeRows(page, 'one', 'two')
  await toolbar(page).getByRole('button', { name: 'Indent' }).tap()
  expect(await caret(page)).toEqual({ row: 'two', field: 'title', depth: 1 })
  await toolbar(page).getByRole('button', { name: 'Outdent' }).tap()
  expect(await caret(page)).toEqual({ row: 'two', field: 'title', depth: 0 })
  await toolbar(page).getByRole('button', { name: 'Undo' }).tap()
  expect(await caret(page)).toEqual({ row: 'two', field: 'title', depth: 1 })
})

test('Done blurs the row and hides the toolbar', async ({ page }) => {
  await toolbar(page).getByRole('button', { name: 'Done' }).tap()
  await expect(toolbar(page)).toBeHidden()
  expect((await caret(page)).field).toBeNull()
})

test('the toolbar goes when focus leaves the rows', async ({ page }) => {
  await typeRows(page, 'one', 'two')
  await expect(toolbar(page)).toBeVisible()
  // The keyboard dismissed (or anything else that takes focus off the field) blurs it.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await expect(toolbar(page)).toBeHidden()
  expect((await caret(page)).field).toBeNull()
  // A tap back on a row brings it back.
  await page.locator('[data-field="title"]').first().tap()
  await expect(toolbar(page)).toBeVisible()
})

test('Delete removes the focused row and its children; Undo brings them back', async ({ page }) => {
  await typeRows(page, 'one', 'kid', 'two')
  await page.keyboard.press('ArrowUp')
  await toolbar(page).getByRole('button', { name: 'Indent' }).tap()
  await page.keyboard.press('ArrowUp')
  expect(await caret(page)).toEqual({ row: 'one', field: 'title', depth: 0 })
  await toolbar(page).getByRole('button', { name: 'Delete' }).tap()
  await expect(page.locator('[data-node-id]')).toHaveCount(1)
  expect(await caret(page)).toEqual({ row: 'two', field: 'title', depth: 0 })
  await toolbar(page).getByRole('button', { name: 'Undo' }).tap()
  await expect(page.locator('[data-node-id]')).toHaveCount(3)
})

test('with the keyboard open, the toolbar sits above it and the focused row above the toolbar', async ({ page }) => {
  const lines = Array.from({ length: 30 }, (_, i) => `row ${i + 1}`)
  await typeRows(page, ...lines)
  expect((await caret(page)).row).toBe('row 30')

  await openKeyboard(page, 0.6)

  const layout = await page.evaluate(() => {
    const vv = window.visualViewport!
    const bar = document.querySelector('[role="toolbar"]')!.getBoundingClientRect()
    const field = (document.activeElement as HTMLElement).getBoundingClientRect()
    return { visibleBottom: vv.height + vv.offsetTop, bar, field }
  })
  // The toolbar's bottom edge is on the keyboard's top edge, inside the visual viewport.
  expect(layout.bar.bottom).toBeLessThanOrEqual(layout.visibleBottom + 0.5)
  expect(layout.bar.bottom).toBeGreaterThan(layout.visibleBottom - 1)
  // The focused row is on screen, above the toolbar.
  expect(layout.field.top).toBeGreaterThanOrEqual(0)
  expect(layout.field.bottom).toBeLessThanOrEqual(layout.bar.top + 0.5)
  expect((await caret(page)).row).toBe('row 30')
})

test('a swipe right on a row zooms into it, caret on its first child', async ({ page }) => {
  await typeRows(page, 'one', 'two')
  await toolbar(page).getByRole('button', { name: 'Indent' }).tap()
  await page.keyboard.press('ArrowUp')
  expect((await caret(page)).row).toBe('one')
  const id = await page.locator('[data-node-id]').first().getAttribute('data-node-id')
  await drag(page, `[data-node-id="${id}"]`, 100, 10)
  await expect(page).toHaveURL(`/n/${id}`)
  await expect(page.getByRole('heading', { name: 'one' })).toBeVisible()
  await expect.poll(() => caret(page)).toEqual({ row: 'two', field: 'title', depth: 0 })
})

test('Fold is disabled on a row without children', async ({ page }) => {
  await typeRows(page, 'one', 'two')
  await expect(toolbar(page).getByRole('button', { name: 'Fold' })).toHaveAttribute('aria-disabled', 'true')
  await toolbar(page).getByRole('button', { name: 'Indent' }).tap()
  await page.keyboard.press('ArrowUp')
  await expect(toolbar(page).getByRole('button', { name: 'Fold' })).not.toHaveAttribute('aria-disabled')
})

test('a vertical drag or a cancelled one does not zoom', async ({ page }) => {
  await typeRows(page, 'one', 'two')
  const id = await page.locator('[data-node-id]').first().getAttribute('data-node-id')
  for (const [dx, dy, end] of [
    [70, 120, 'pointerup'],
    [100, 0, 'pointercancel'],
    [40, 0, 'pointerup'],
  ] as const) {
    await drag(page, `[data-node-id="${id}"]`, dx, dy, end)
    await expect(page).toHaveURL('/outline')
  }
})

test('TODO marks the row; Task opens the picker above the toolbar; Done returns the caret', async ({ page }) => {
  await page.keyboard.type('errand')
  await toolbar(page).getByRole('button', { name: 'TODO' }).tap()
  await expect(page.locator('[data-node-id] .chip')).toHaveText('TODO')
  expect(await caret(page)).toMatchObject({ row: 'errand', field: 'title' })

  await toolbar(page).getByRole('button', { name: 'Task' }).tap()
  const picker = page.getByRole('dialog', { name: 'Task' })
  await expect(picker).toBeVisible()
  await expect(picker).toHaveClass(/picker--sheet/)
  await expect(toolbar(page)).toBeVisible()
  const sheet = (await picker.boundingBox())!
  const bar = (await toolbar(page).boundingBox())!
  expect(sheet.y + sheet.height).toBeLessThanOrEqual(bar.y + 1)

  await picker.getByRole('group', { name: 'State' }).getByRole('button', { name: 'NEXT' }).tap()
  await expect(page.locator('[data-node-id] .chip')).toHaveText('NEXT')

  await picker.getByRole('button', { name: 'Done', exact: true }).tap()
  await expect(picker).toHaveCount(0)
  await expect(toolbar(page)).toBeVisible()
  expect(await caret(page)).toMatchObject({ row: 'errand', field: 'title' })
})

test('an agenda row with a long crumb keeps at least half its width for the title', async ({ page }) => {
  await typeRows(page, 'Clients and other long-running commitments')
  await page.keyboard.press('Enter')
  await toolbar(page).getByRole('button', { name: 'Indent' }).tap()
  await page.keyboard.type('Quarterly planning for the regional offices')
  await page.keyboard.press('Enter')
  await toolbar(page).getByRole('button', { name: 'Indent' }).tap()
  await page.keyboard.type('Call the bank about the renewal')
  await toolbar(page).getByRole('button', { name: 'TODO' }).tap()
  await toolbar(page).getByRole('button', { name: 'Task' }).tap()
  const picker = page.getByRole('dialog', { name: 'Task' })
  // Today in the page's local time, as the agenda reads it.
  const today = await page.evaluate(() => {
    const d = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  })
  await picker.getByLabel('Deadline date').fill(today)
  await picker.getByRole('button', { name: 'Done', exact: true }).tap()
  await expect(picker).toHaveCount(0)

  await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Agenda' }).tap()
  const agendaRow = page.locator('.agenda-row', { hasText: 'Call the bank about the renewal' })
  await expect(agendaRow.locator('.agenda-crumb')).toHaveText(
    'Clients and other long-running commitments › Quarterly planning for the regional offices',
  )
  const rowBox = (await agendaRow.boundingBox())!
  const titleBox = (await agendaRow.locator('.agenda-title').boundingBox())!
  expect(titleBox.width).toBeGreaterThanOrEqual(rowBox.width * 0.5)
  // The crumb sits on its own line under the title.
  const crumbBox = (await agendaRow.locator('.agenda-crumb').boundingBox())!
  expect(crumbBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height - 1)
})

test('with the keyboard open, the picker sheet stays on screen and scrolls within it', async ({ page }) => {
  await page.keyboard.type('errand')
  await toolbar(page).getByRole('button', { name: 'Task' }).tap()
  const picker = page.getByRole('dialog', { name: 'Task' })
  await expect(picker).toBeVisible()
  await openKeyboard(page, 0.35)
  await expect
    .poll(async () => {
      const box = (await picker.boundingBox())!
      return box.y
    })
    .toBeGreaterThanOrEqual(0)
  expect(await picker.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto')
})

test('in a table, Indent and Outdent become Next cell and Previous cell', async ({ page }) => {
  await page.keyboard.type('Shopping')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('|a|bb')
  await expect(toolbar(page).getByRole('button', { name: 'Next cell' })).toBeVisible()
  await toolbar(page).getByRole('button', { name: 'Next cell' }).tap()
  expect((await page.evaluate(() => window.__organon!.bodies())).Shopping).toBe('| a | bb |\n|   |    |')
  await toolbar(page).getByRole('button', { name: 'Previous cell' }).tap()
  await page.keyboard.type('z')
  expect((await page.evaluate(() => window.__organon!.bodies())).Shopping).toBe('| a | zbb |\n|   |    |')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('after')
  await expect(toolbar(page).getByRole('button', { name: 'Indent' })).toBeVisible()
})
