import { expect, test, type Page } from '@playwright/test'

// Desktop project. Each test gets a fresh browser context, so IndexedDB starts empty.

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

const row = (page: Page) => page.locator('[data-node-id]').first()
const chip = (page: Page) => row(page).locator('.chip')
const picker = (page: Page) => page.getByRole('dialog', { name: 'Task' })

test.beforeEach(async ({ page }) => {
  // A controllable clock for the 500 ms typing groups; it runs in real time until fast-forwarded.
  await page.clock.install()
  await page.goto('/outline')
  await expect(page.locator('[data-field="title"]')).toBeFocused()
})

test('Ctrl+T cycles none -> TODO -> DONE -> none, the caret staying put', async ({ page }) => {
  await page.keyboard.type('buy milk')
  await expect(chip(page)).toHaveCount(0)
  await page.keyboard.press('Control+t')
  await expect(chip(page)).toHaveText('TODO')
  await expect(row(page)).toHaveAttribute('data-todo', 'TODO')
  await page.keyboard.press('Control+t')
  await expect(chip(page)).toHaveText('DONE')
  await expect(row(page)).toHaveAttribute('data-todo', 'DONE')
  await page.keyboard.press('Control+t')
  await expect(chip(page)).toHaveCount(0)
  await expect(row(page)).not.toHaveAttribute('data-todo')
  expect(await caret(page)).toEqual({ row: 'buy milk', field: 'title', offset: 8 })
})

test('Cmd+K opens the picker; a state applies at once; Escape closes it with the caret back', async ({ page }) => {
  await page.keyboard.type('buy milk')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Meta+k')
  await expect(picker(page)).toBeVisible()
  await expect(picker(page).getByRole('group', { name: 'State' }).getByRole('button', { name: 'None' })).toBeFocused()

  // A popover just under the row's line.
  const line = await row(page).locator('.row-line').boundingBox()
  const box = await picker(page).boundingBox()
  expect(box!.y).toBeGreaterThanOrEqual(line!.y + line!.height)
  expect(box!.y).toBeLessThan(line!.y + line!.height + 20)

  await picker(page).getByRole('button', { name: 'NEXT' }).click()
  await expect(chip(page)).toHaveText('NEXT')
  await expect(picker(page)).toBeVisible()

  // The picker has DOM focus, so Escape is its own (not the row's zoom out).
  await page.keyboard.press('Escape')
  await expect(picker(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/outline$/)
  expect(await caret(page)).toEqual({ row: 'buy milk', field: 'title', offset: 6 })
  await page.keyboard.type('!')
  await expect(row(page).locator('[data-field="title"]')).toHaveText('buy mi!lk')
})

test('a right-click on the chip opens the picker; tags and a date show on the row', async ({ page }) => {
  await page.keyboard.type('errand')
  await page.keyboard.press('Control+t')
  await chip(page).click({ button: 'right' })
  await expect(picker(page)).toBeVisible()
  await expect(chip(page)).toHaveText('TODO')

  await picker(page).getByLabel('Tags').fill('home, errand')
  await page.keyboard.press('Enter')
  await expect(row(page).locator('.meta-tag')).toHaveText(['home', 'errand'])

  await picker(page).getByLabel('Deadline date').fill('2026-11-30')
  await expect(row(page).locator('.meta-date--deadline')).toContainText('DEADLINE Mon 30 Nov')
  await picker(page).getByRole('group', { name: 'Deadline' }).getByRole('button', { name: 'Clear' }).click()
  await expect(row(page).locator('.meta-date--deadline')).toHaveCount(0)

  await picker(page).getByRole('button', { name: 'Done', exact: true }).click()
  await expect(picker(page)).toHaveCount(0)
  expect(await caret(page)).toEqual({ row: 'errand', field: 'title', offset: 6 })
})

test('Cmd+Z after a cycle restores the previous state', async ({ page }) => {
  await page.keyboard.type('call')
  await page.clock.fastForward(600) // end the typing group
  await page.keyboard.press('Control+t')
  await page.keyboard.press('Control+t')
  await expect(chip(page)).toHaveText('DONE')
  await page.keyboard.press('Meta+z')
  await expect(chip(page)).toHaveText('TODO')
  await page.keyboard.press('Meta+z')
  await expect(chip(page)).toHaveCount(0)
  await expect(row(page).locator('[data-field="title"]')).toHaveText('call')
})

test('the agenda: a task due today shows under Today, opens in the outline, and stays when done', async ({ page }) => {
  await page.keyboard.type('Project')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.type('Call the bank')
  await page.keyboard.press('Control+t')
  await page.keyboard.press('Meta+k')
  // Today in the page's local time, as the agenda reads it.
  const today = await page.evaluate(() => {
    const d = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  })
  await picker(page).getByLabel('Deadline date').fill(today)
  await page.keyboard.press('Escape')
  await expect(picker(page)).toHaveCount(0)
  const projectId = await row(page).getAttribute('data-node-id')
  const taskId = await page.locator('[data-node-id]').nth(1).getAttribute('data-node-id')

  // The Views nav sits above the root outline.
  const views = page.getByRole('navigation', { name: 'Views' })
  await expect(views.getByRole('link', { name: 'Outline' })).toHaveAttribute('aria-current', 'page')
  await views.getByRole('link', { name: 'Agenda' }).click()
  await expect(page).toHaveURL(/\/$/)

  const todaySection = page.locator('section', { has: page.getByRole('heading', { level: 2, name: /^Today/ }) })
  const agendaRow = todaySection.locator(`.agenda-row[data-node-id="${taskId}"]`)
  await expect(agendaRow.locator('.agenda-title')).toHaveText('Call the bank')
  await expect(agendaRow.locator('.agenda-crumb')).toHaveText('Project')
  await expect(agendaRow.locator('.agenda-note')).toHaveText('DEADLINE')
  await expect(agendaRow.locator('.chip')).toHaveText('TODO')

  await agendaRow.locator('.agenda-title').click()
  await expect(page).toHaveURL(new RegExp(`/n/${projectId}$`))
  await expect(page.locator('.outline-heading')).toHaveText('Project')
  await expect.poll(() => caret(page)).toEqual({ row: 'Call the bank', field: 'title', offset: 0 })

  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
  await agendaRow.locator('.chip').click()
  await expect(agendaRow.locator('.chip')).toHaveText('DONE')
  await expect(agendaRow).toHaveClass(/row--done/)
  await agendaRow.locator('.chip').click()
  await expect(agendaRow).toHaveClass(/row--done/)
  await expect(agendaRow.locator('.agenda-title')).toHaveText('Call the bank')
  await agendaRow.locator('.chip').click() // back to TODO, for the Open view

  await page.getByRole('navigation', { name: 'Views' }).getByRole('link', { name: 'Open' }).click()
  await expect(page).toHaveURL(/\/open$/)
  const group = page.locator('section', { has: page.getByRole('heading', { level: 2, name: 'Project' }) })
  await expect(group.locator(`.agenda-row[data-node-id="${taskId}"] .agenda-title`)).toHaveText('Call the bank')
})

// The focused pickers (issue #72): one field each, Enter sets, Escape leaves it alone.
test('Opt+D opens the deadline picker under the row; a typed date sets on Enter, the caret back', async ({ page }) => {
  await page.keyboard.type('buy milk')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Alt+KeyD')
  const dialog = page.getByRole('dialog', { name: 'Deadline: buy milk' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('textbox', { name: 'Deadline' })).toBeFocused()

  const line = await row(page).locator('.row-line').boundingBox()
  const box = await dialog.boundingBox()
  expect(box!.y).toBeGreaterThanOrEqual(line!.y + line!.height)

  await page.keyboard.type('2026-12-15 2pm')
  await expect(dialog.getByText('Tue 15 Dec 2026, 14:00', { exact: false })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  expect(await caret(page)).toEqual({ row: 'buy milk', field: 'title', offset: 7 })
  await page.keyboard.press('Alt+KeyD')
  await expect(page.getByRole('textbox', { name: 'Deadline' })).toHaveValue('2026-12-15 14:00')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/\/outline$/)
})

test('Opt+Q sets tags, Opt+Shift+T a state by its letter', async ({ page }) => {
  await page.keyboard.type('buy milk')
  await page.keyboard.press('Alt+KeyQ')
  await page.keyboard.type('errand home')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(row(page)).toContainText('errand')
  await expect(row(page)).toContainText('home')

  await page.keyboard.press('Alt+Shift+KeyT')
  await expect(page.getByRole('listbox', { name: 'States' })).toBeFocused()
  await page.keyboard.press('n')
  await expect(chip(page)).toHaveText('NEXT')
  expect((await caret(page)).field).toBe('title')
})
