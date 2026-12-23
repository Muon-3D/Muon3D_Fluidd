/**
 * KAN-12733, Jack's rule: the emergency stop on the printers page is never covered, never silent and never for the wrong
 * printer. Cards and list, 320 to 1440 px, with each dialog and menu of the page open.
 */
import type { Locator, Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { test, expect, ready } from '../fixtures'

test.use({ serviceWorkers: 'block', signedIn: true })
test.skip(({ isMobile }) => isMobile, 'the widths are set here')

const WIDTHS = [320, 360, 1440]
const VIEWS = ['cards', 'list']
const printer = (id: string, name: string, model = 'M1') =>
  ({ id, name, online: false, model, state: 'idle', role: 'owner' })

test.beforeEach(async ({ page, account }) => {
  await page.route(/^http:\/\/(?:192\.168\.|10\.)/, route => route.abort())
  account.printers = [printer('aaaa1111', 'Alder M1'), printer('bbbb2222', 'Birch M1')]
})

const inCards = (page: Page) =>
  page.locator('[data-tid^="printer-stop-"]:not([data-tid^="printer-stop-dock-"]):not([data-tid^="printer-stop-details-"])')
const inDock = (page: Page) => page.locator('[data-tid^="printer-stop-dock-"]')

async function visit (page: Page, width: number, view: string) {
  await page.setViewportSize({ width, height: 800 })
  await page.goto(`/?view=${view}`)
  await ready(page)
  await expect.poll(() => inCards(page).count()).toBeGreaterThan(1)
}

/** What a press at the middle of `stop` would land on is `stop` itself. */
async function reachable (stop: Locator) {
  // The card may be drawn again as its status arrives.
  await expect(() => stop.scrollIntoViewIfNeeded({ timeout: 2000 })).toPass()
  await expect.poll(() => stop.evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  }), { message: 'the element at the centre of STOP' }).toBe(true)
}

const middle = async (stop: Locator) => {
  const box = (await stop.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function press (page: Page, stop: Locator) {
  await reachable(stop)
  const at = await middle(stop)
  await page.mouse.click(at.x, at.y)
  await expect(page.getByTestId('stop-notice')).toContainText('Alder M1')
}

const alder = (stops: Locator) => stops.and(stops.page().getByRole('button', { name: 'Emergency stop Alder M1' }))

const more = (page: Page) => page.getByRole('button', { name: /(More actions|Options) for Alder/ }).first()
/** Opens Alder's menu and lets it settle: it moves up to stay clear of the dock. */
async function openMenu (page: Page) {
  await more(page).click()
  await page.waitForTimeout(500)
}

const overlays: Record<string, (page: Page) => Promise<unknown>> = {
  'the card menu': async page => {
    await openMenu(page)
    await expect(page.locator('.menuable__content__active').first()).toBeVisible()
  },
  Details: async page => {
    await openMenu(page)
    await page.getByRole('menuitem', { name: /Details/ }).first().click()
    await expect(page.locator('.v-dialog--active')).toBeVisible()
  },
  'the share panel': async page => {
    await openMenu(page)
    await page.getByRole('menuitem', { name: /Share/ }).first().click()
    await expect(page.locator('.sshare, .sacct, .lpp, .v-dialog--active').first()).toBeVisible()
  },
  'the find popup': async page => {
    await page.getByTestId('find-printer-link').first().click()
    await expect(page.getByTestId('find-printer')).toBeVisible()
  },
  'the Add a printer sheet': async page => {
    await page.getByTestId('find-printer-link').first().click()
    await page.getByTestId('find-setup').first().click()
    await expect(page.getByTestId('add-printer-sheet')).toBeVisible()
  }
}

for (const view of VIEWS) {
  for (const width of WIDTHS) {
    test(`${view} at ${width}: one press on a card's STOP, even one that slips a few pixels`, async ({ page, account }) => {
      // Online account printers are in a group, where the card can be dragged.
      account.printers = account.printers.map(p => ({ ...p, online: true }))
      await visit(page, width, view)
      const stop = alder(inCards(page))
      await reachable(stop)
      const at = await middle(stop)
      await page.mouse.move(at.x, at.y)
      await page.mouse.down()
      await page.mouse.move(at.x + 7, at.y + 5, { steps: 4 })
      await page.mouse.up()
      await expect(page.getByTestId('stop-notice')).toContainText('Alder M1')
    })

    for (const [name, open] of Object.entries(overlays)) {
      test(`${view} at ${width}: under ${name}, every STOP is in reach and one press sends it`, async ({ page }) => {
        await visit(page, width, view)
        // The find popup's link is offered in the cards view only.
        test.skip(!!(name.includes('find') || name.includes('Add')) && !await page.getByTestId('find-printer-link').count(), 'not offered in this view')
        if (name.includes('share') && view === 'list') {
          await openMenu(page)
          test.skip(!await page.getByRole('menuitem', { name: /Share/ }).count(), 'no Share in this list menu')
          await page.keyboard.press('Escape')
        }
        await open(page)
        // A menu that covers no STOP brings no dock: then the cards' own are the ones to reach.
        await page.waitForTimeout(600)
        const stops = await inDock(page).count() ? inDock(page) : inCards(page)
        for (const stop of await stops.all()) await reachable(stop)
        await press(page, alder(stops))
        // Nor does the notice.
        await page.waitForTimeout(600)
        for (const stop of await (await inDock(page).count() ? inDock(page) : inCards(page)).all()) await reachable(stop)
      })
    }
  }
}

test('a card that moves while the button is down is still stopped', async ({ page }) => {
  await visit(page, 1440, 'cards')
  const stop = alder(inCards(page))
  await reachable(stop)
  const at = await middle(stop)
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.evaluate(() => { document.querySelector<HTMLElement>('.printers')!.style.paddingTop = '240px' })
  await page.mouse.up()
  await expect(page.getByTestId('stop-notice')).toContainText('Alder M1')
})

test('in the list, STOP stands clear of the menu', async ({ page, account }) => {
  // Online, so it is a table row of the list and not an Offline entry.
  account.printers = account.printers.map(p => ({ ...p, online: true }))
  for (const width of WIDTHS) {
    await visit(page, width, 'list')
    // Both measured in one step: rows still move as statuses arrive, and two reads would straddle a move. Beside it, or
    // above it on a phone.
    await expect(async () => {
      const gap = await alder(inCards(page)).evaluate((stop, menu) => {
        const a = stop.getBoundingClientRect()
        const b = menu!.getBoundingClientRect()
        return a.width && b.width ? Math.max(b.left - a.right, b.top - a.bottom) : -1
      }, await more(page).elementHandle())
      expect(gap).toBeGreaterThanOrEqual(width < 600 ? 2 : 8)
    }).toPass()
  }
})

test('the cards wait for the account, so no STOP moves as its printers arrive', async ({ page, account }) => {
  // Online printers of the account are listed above the saved ones.
  account.printers = account.printers.map(p => ({ ...p, online: true }))
  await page.route('**/v1/printers', async route => {
    await new Promise(resolve => setTimeout(resolve, 900))
    await route.fallback()
  })
  await page.goto('/')
  // The first STOP there is to press, the moment there is one.
  const first = inCards(page).first()
  await expect(first).toBeVisible({ timeout: 30_000 })
  const before = await middle(first)
  const label = await first.getAttribute('aria-label')
  await expect(alder(inCards(page))).toBeVisible()
  await page.waitForTimeout(500)
  const same = page.getByRole('button', { name: label!, exact: true }).first()
  expect(Math.abs((await middle(same)).y - before.y)).toBeLessThan(2)
})

test('on the Control a printer serves, the card\'s Open bar does not cover STOP', async ({ page }) => {
  await page.route('**/config.json', route => route.fulfill({
    json: { ...JSON.parse(readFileSync(new URL('../../public/config.json', import.meta.url), 'utf8')), hosted: false, blacklist: [] }
  }))
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/')
    await ready(page)
    await expect(page.locator('.tile--card').first()).toBeVisible()
    for (const card of await page.locator('.tile--card').all()) {
      const stop = card.locator('[data-tid^="printer-stop-"]')
      if (!await stop.count()) continue
      await card.hover({ position: { x: 5, y: 100 } })
      await stop.focus()
      await page.waitForTimeout(400)
      await reachable(stop)
    }
  }
})

const dock = (page: Page) => page.getByTestId('stop-dock')
const openDetails = async (page: Page) => {
  await openMenu(page)
  await page.getByRole('menuitem', { name: /Details/ }).first().click()
}

test('the dock takes no press the moment it appears, so a second tap cannot stop another printer', async ({ page }) => {
  await visit(page, 360, 'cards')
  await openMenu(page)
  await page.getByRole('menuitem', { name: /Details/ }).first().click()
  await dock(page).waitFor()
  const hit = await inDock(page).first().evaluate(el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  })
  expect(hit).toBe(false)
  await reachable(inDock(page).first())
})

test('a notice that covers no STOP brings no dock', async ({ page }) => {
  await visit(page, 1440, 'cards')
  await press(page, alder(inCards(page)))
  await page.waitForTimeout(900)
  await expect(dock(page)).toHaveCount(0)
})

test('the notice is never under a dock at the top', async ({ page }) => {
  await visit(page, 360, 'cards')
  await press(page, alder(inCards(page)))
  await page.evaluate(() => {
    document.documentElement.classList.remove('has-stop-dock')
    document.documentElement.classList.add('has-stop-dock-top')
    document.documentElement.style.setProperty('--muon-stopdock-top', '200px')
  })
  expect((await page.getByTestId('stop-notice').boundingBox())!.y).toBeGreaterThanOrEqual(200)
})

test('at 320 the dock shows the whole of what tells two printers of one name apart', async ({ page, account }) => {
  account.printers = [printer('aaaa1111', 'The workshop printer by the far window'), printer('bbbb2222', 'The workshop printer by the far window', 'M1 Pro Max')]
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/')
  await ready(page)
  // The print in progress gets its own section above these cards: a menu opened before that is closed by the move.
  await expect(page.getByTestId('printing-now')).toBeVisible()
  const details = page.getByRole('menuitem', { name: /Details/ }).first()
  await expect(async () => {
    if (!await details.isVisible()) await page.getByRole('button', { name: /(More actions|Options) for The workshop/ }).first().click({ timeout: 2000 })
    await details.click({ timeout: 2000 })
  }).toPass()
  await dock(page).waitFor()
  const marks = page.locator('.stop-dock__mark')
  await expect(marks).toHaveCount(2)
  for (const mark of await marks.all()) {
    expect(await mark.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1)).toBe(true)
  }
  const name = page.locator('.stop-dock__name').filter({ hasText: 'workshop' }).first()
  expect((await name.boundingBox())!.height).toBeGreaterThan(20)
})

test('the printing printer is first in the dock', async ({ page }) => {
  await visit(page, 360, 'cards')
  await expect(page.getByTestId('printing-now')).toBeVisible()
  await openDetails(page)
  await expect(page.locator('.stop-dock__name').first()).toHaveText('Boxwood')
})

test('a STOP scrolled under the notice brings the dock, which stays a moment after the notice is closed', async ({ page }) => {
  await visit(page, 360, 'cards')
  await press(page, alder(inCards(page)))
  const notice = (await page.getByTestId('stop-notice').boundingBox())!
  await alder(inCards(page)).evaluate((el, y) => {
    const r = el.getBoundingClientRect()
    window.scrollBy(0, r.y + r.height / 2 - y)
  }, notice.y + notice.height / 2)
  await dock(page).waitFor()
  await page.getByTestId('stop-close').click()
  await page.waitForTimeout(200)
  await expect(dock(page)).toHaveCount(1)
  await expect(dock(page)).toHaveCount(0)
})

test('a list that has failed releases the cards at once', async ({ page }) => {
  await page.route('**/v1/printers', route => route.fulfill({ status: 500, json: {} }))
  await page.goto('/')
  await ready(page)
  await expect(inCards(page).first()).toBeVisible({ timeout: 1000 })
})

// Closing review of 535fb96a: an answer must not switch the dock off under the next press.
for (const [when, label] of [['just after the first answers', 'appears'], ['as the first one\'s "Stopped" goes', 'goes']] as const) {
  test(`in the dock a second STOP pressed ${when} is sent`, async ({ page }) => {
    await visit(page, 360, 'cards')
    await openMenu(page)
    await page.getByRole('menuitem', { name: /Share/ }).first().click()
    await dock(page).waitFor()
    await page.waitForTimeout(600)
    const first = dock(page).getByRole('button', { name: 'Emergency stop Boxwood' })
    const second = alder(inDock(page))
    const at = await middle(second)
    await first.click()
    await expect(page.getByTestId('stop-notice')).toContainText('Boxwood')
    const done = page.locator('[data-tid^="stop-done-dock-"]')
    await done.waitFor()
    if (label === 'goes') await done.waitFor({ state: 'detached', timeout: 15_000 })
    await page.mouse.click(at.x, at.y)
    await expect(page.getByTestId('stop-notice')).toContainText('Alder M1', { timeout: 2000 })
  })
}

test('the dock does not close while a STOP in it is held down', async ({ page }) => {
  await visit(page, 360, 'cards')
  await openDetails(page)
  await dock(page).waitFor()
  await page.waitForTimeout(600)
  const stop = alder(inDock(page))
  const at = await middle(stop)
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(1500)
  await page.mouse.up()
  await expect(page.getByTestId('stop-notice')).toContainText('Alder M1')
})

test('in the list, a dock sent to the top stays there for a second STOP', async ({ page }) => {
  await visit(page, 360, 'list')
  const menu = page.getByRole('button', { name: 'Options for Birch M1' })
  await menu.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().bottom - window.innerHeight + 8))
  await menu.click()
  await expect(page.locator('.stop-dock--top')).toHaveCount(1)
  await page.waitForTimeout(600)
  const first = dock(page).getByRole('button', { name: 'Emergency stop Boxwood' })
  const at = await middle(alder(inDock(page)))
  await first.click()
  // The menu closes with that press. A person's second press comes a moment later.
  await page.waitForTimeout(350)
  await page.mouse.click(at.x, at.y)
  await expect(page.getByTestId('stop-notice')).toContainText('Alder M1', { timeout: 2000 })
})

test('at 320 the dock cuts no digit of a name beside what became of the stop', async ({ page, account }) => {
  account.printers = [printer('aaaa1111', 'Walnut · 8987'), printer('bbbb2222', 'Birch M1')]
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('/')
  await ready(page)
  await page.getByRole('button', { name: /(More actions|Options) for Walnut/ }).first().click()
  await page.waitForTimeout(500)
  await page.getByRole('menuitem', { name: /Details/ }).first().click()
  await dock(page).waitFor()
  await page.waitForTimeout(600)
  await dock(page).getByRole('button', { name: 'Emergency stop Walnut' }).click()
  await expect(page.locator('[data-tid^="stop-failed-dock-"]')).toBeVisible({ timeout: 15_000 })
  const name = page.locator('.stop-dock__name').filter({ hasText: 'Walnut' })
  await expect(name).toHaveText('Walnut · 8987')
  expect(await name.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1)).toBe(true)
  // One column: the entry has the dock's whole width.
  expect((await name.locator('xpath=ancestor::div[contains(@class,"stop-dock__item")]').boundingBox())!.width).toBeGreaterThan(250)
})
