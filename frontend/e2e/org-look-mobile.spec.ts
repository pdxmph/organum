import { expect, test, type Page } from '@playwright/test'

// Mobile project (iPhone 15, touch). Org look (issue #89) on the phone: nothing wider than the screen.

const ORG = `* Reading
** TODO [#A] A heading with a fairly long title that has to wrap on a phone screen :books:longtag:
DEADLINE: <2026-12-09 Wed> SCHEDULED: <2026-12-07 Mon>
Some *bold* prose under it, long enough to wrap onto a second line on the phone.
*** Middlemarch
** DONE Finished one
CLOSED: [2026-12-04 Fri 09:12]
* Folded :later:
** Hidden child
`

async function overflow(page: Page) {
  return page.evaluate(() => {
    const wide = [...document.querySelectorAll<HTMLElement>('body *')]
      .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
      .slice(0, 8)
      .map((el) => `${el.tagName}.${el.className} ${Math.round(el.getBoundingClientRect().right)}`)
    return { scroll: document.documentElement.scrollWidth, inner: window.innerWidth, wide }
  })
}

for (const density of ['calm', 'full']) {
  test(`Org look on the phone (${density}): the page never scrolls sideways`, async ({ page }) => {
    await page.addInitScript(
      ([look, d]) => {
        localStorage.setItem('organon:look', look)
        localStorage.setItem('organon:density', d)
      },
      [process.env.LOOK ?? 'org', density],
    )
    await page.goto('/settings')
    await page.locator('input[type="file"]').setInputFiles({ name: 'reading.org', mimeType: 'text/plain', buffer: Buffer.from(ORG) })
    await expect(page.getByText(/Imported:/)).toBeVisible()
    await page.goto('/outline')
    await expect(page.locator('[data-field="title"]', { hasText: 'Hidden child' })).toBeVisible()
    // The long task holding the caret: in Calm its stamps join the title line.
    await page.locator('[data-field="title"]', { hasText: 'fairly long' }).click()
    const shot = process.env.ORG_LOOK_SHOTS
    if (shot) await page.screenshot({ path: `${shot}/org-look-phone-${density}.png` })
    const o = await overflow(page)
    expect(o.wide).toEqual([])
    expect(o.scroll).toBeLessThanOrEqual(o.inner)
  })
}
