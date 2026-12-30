/**
 * KAN-12956: Emergency stop in a printer's menu is sent by a press that slips or while the page moves, never by the
 * second click of a double click on the three dots, is on screen when the menu opens, and the printer it is for can be
 * read at every narrow width.
 */
import type { Locator, Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { test, expect, ready } from '../fixtures'
import { intoView } from './cards-still'
import { menuSettled } from './stop-press'

test.use({ serviceWorkers: 'block', signedIn: true })

const printer = (id: string, name: string, online = true) => ({ id, name, online, model: 'M1', state: 'idle', role: 'owner' })

test.beforeEach(async ({ page, account }) => {
  await page.route(/^http:\/\/(?:192\.168\.|10\.)/, route => route.abort())
  account.printers = [printer('aaaa1111', 'Alder M1'), printer('bbbb2222', 'Birch M1'), printer('cccc3333', 'Gone M1', false)]
})

async function visit (page: Page, view: string) {
  await page.goto(`/?view=${view}`)
  await ready(page)
  await expect(dots(page, 'Alder M1')).toBeAttached()
  // Printing now, the account's list and the statuses each redraw cards once, closing a menu: let them arrive first.
  await expect(page.getByTestId('printing-now')).toBeAttached()
  await page.waitForTimeout(1500)
}

const dots = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^(More actions for|Options for) ${name}$`) }).first()
const entry = (page: Page) => page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: /^Emergency stop/ })
const notice = (page: Page) => page.getByTestId('stop-notice')

/** Opens the menu. No wait after: a press is taken at once. */
/** One press opens it, and it stays open. */
async function openMenu (page: Page, name: string) {
  await dots(page, name).click()
  await expect(entry(page)).toBeVisible()
}

/** Stands still: the menu's opening animation is over, so a point measured in it is still that entry. */
async function still (target: Locator) {
  let last = ''
  await expect.poll(async () => {
    const now = JSON.stringify(await target.boundingBox())
    const same = now === last
    last = now
    return same
  }, { intervals: [150] }).toBe(true)
}

const middle = async (target: Locator) => {
  const box = (await target.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Wholly on the screen, with nothing over its middle or ends. */
const whole = (target: Locator) => target.evaluate(el => {
  const r = el.getBoundingClientRect()
  return r.top >= -0.5 && r.bottom <= window.innerHeight + 0.5 && r.left >= -0.5 && r.right <= window.innerWidth + 0.5 &&
    [8, r.width / 2, r.width - 8].every(x => el.contains(document.elementFromPoint(r.x + x, r.y + r.height / 2)))
})

for (const view of ['cards', 'list']) {
  test(`${view}: a press on Emergency stop that slips a few pixels still sends it`, async ({ page }) => {
    await visit(page, view)
    await openMenu(page, 'Alder M1')
    await still(entry(page))
    const at = await middle(entry(page))
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    await page.mouse.move(at.x + 7, at.y + 5, { steps: 4 })
    await page.mouse.up()
    await expect(notice(page)).toContainText('Alder M1')
  })

  test(`${view}: the page moving while the button is down does not lose the press`, async ({ page }) => {
    await visit(page, view)
    await openMenu(page, 'Alder M1')
    await still(entry(page))
    const at = await middle(entry(page))
    await page.mouse.move(at.x, at.y)
    await page.mouse.down()
    await page.evaluate(() => { document.querySelector<HTMLElement>('.printers')!.style.paddingTop = '60px' })
    await page.mouse.up()
    await expect(notice(page)).toContainText('Alder M1')
  })

  test(`${view}: a double click on the three dots at the bottom edge sends nothing`, async ({ page }) => {
    for (const name of ['Alder M1', 'Birch M1', 'Gone M1']) {
      // Afresh each time: an ignored press leaves its menu open.
      await page.setViewportSize({ width: page.viewportSize()!.width, height: 900 })
      await visit(page, view)
      const button = dots(page, name)
      await intoView(button)
      // The window ends just under the button: there is no room below for the menu.
      const box = (await button.boundingBox())!
      await page.setViewportSize({ width: page.viewportSize()!.width, height: Math.ceil(box.y + box.height + 6) })
      await page.waitForTimeout(300)
      const at = await middle(button)
      // One command, so a loaded machine cannot stretch the two clicks into two separate ones. Each is held 90 ms,
      // so the menu is open under the pointer by the second.
      // The page's clock stands, so a loaded machine cannot make two slow clicks of a double click.
      await page.evaluate(() => { const now = Date.now(); Date.now = () => now })
      await page.mouse.dblclick(at.x, at.y, { delay: 90 })
      await page.waitForTimeout(1000)
      await expect(notice(page), name).toHaveCount(0)
    }
  })
}

for (const view of ['cards', 'list']) {
  test(`${view}: a press 150 ms after the menu opened is sent`, async ({ page }) => {
    await visit(page, view)
    await expect(async () => {
      await menuSettled(page)
      if (!await entry(page).isVisible()) await dots(page, 'Alder M1').click({ timeout: 2000 })
      await expect(entry(page)).toBeVisible({ timeout: 2000 })
    }).toPass()
    await page.waitForTimeout(150)
    await entry(page).click()
    await expect(notice(page)).toContainText('Alder M1')
  })
}

/** Menus fade out so slowly from here on that one is still on screen when it is pressed. */
const slowFadeOut = (page: Page) => page.addStyleTag({ content: '.fade-transition-leave-active { transition-duration: 60s !important }' })
const leaving = (page: Page) => page.locator('.menu-with-stop.fade-transition-leave-active')

test('list: Emergency stop in a menu that is fading out still sends', async ({ page }) => {
  await visit(page, 'list')
  await openMenu(page, 'Alder M1')
  await still(entry(page))
  const at = await middle(entry(page))
  await slowFadeOut(page)
  // The three dots again, later than a double click: the menu closes.
  await page.waitForTimeout(700)
  await dots(page, 'Alder M1').click()
  await expect(leaving(page)).toBeVisible()
  await page.mouse.click(at.x, at.y)
  await expect(notice(page)).toContainText('Alder M1')
})

test('list: a menu fading out never lies over one that is opening', async ({ page }) => {
  await visit(page, 'list')
  // Alder's menu is made first, so that Birch's comes after it in the page.
  for (const name of ['Alder M1', 'Birch M1']) {
    await openMenu(page, name)
    await page.waitForTimeout(700)
    if (name === 'Alder M1') {
      await dots(page, name).click()
      await expect(entry(page)).toHaveCount(0)
    }
  }
  await slowFadeOut(page)
  await dots(page, 'Alder M1').click()
  await expect(leaving(page)).toBeVisible()
  await expect(entry(page)).toBeVisible()
  await still(entry(page))
  // Every point of the opening menu is its own, where the closing one is under it too.
  expect(await page.locator('.menuable__content__active').evaluate(menu => {
    const r = menu.getBoundingClientRect()
    return [0.1, 0.3, 0.5, 0.7, 0.9].every(x => [0.1, 0.3, 0.5, 0.7, 0.9].every(y =>
      menu.contains(document.elementFromPoint(r.x + r.width * x, r.y + r.height * y))))
  })).toBe(true)
  await entry(page).click()
  await expect(notice(page)).toContainText('Alder M1')
})

test('list: a press beside the entry, left or right of it, does not close the menu', async ({ page }) => {
  await visit(page, 'list')
  await openMenu(page, 'Gone M1')
  const box = (await page.locator('.menuable__content__active').boundingBox())!
  const stop = (await entry(page).boundingBox())!
  for (const x of [box.x + 2, box.x + box.width - 2]) {
    await page.mouse.click(x, stop.y + stop.height / 2)
    await page.waitForTimeout(300)
    if (!await notice(page).count()) await expect(entry(page)).toBeVisible()
  }
})

for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1024, 600], [1440, 900]]) {
  test(`cards at ${width}x${height}: no entry of the menu moves once it is open`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await visit(page, 'cards')
    // Low on the screen, so the menu does not fit below it.
    await dots(page, 'Alder M1').evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - window.innerHeight * 0.7))
    await page.waitForTimeout(300)
    const places = () => page.evaluate(() => Array.from(document.querySelectorAll('.menuable__content__active [data-action]'))
      .map(el => Math.round((el as HTMLElement).getBoundingClientRect().top + 0)).join())
    await dots(page, 'Alder M1').click()
    await expect(entry(page)).toBeVisible()
    // The opening animation scales it for a moment; the page under it must not move at all.
    const scrolled = await page.evaluate(() => window.scrollY)
    await page.waitForTimeout(350)
    const at = await places()
    await page.waitForTimeout(700)
    expect(await places()).toBe(at)
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled)
    expect(await whole(entry(page))).toBe(true)
  })
}

// KAN-13215: a real press on the stop always counts, so the menu keeps it from under the press that opened it.
for (const width of [316, 320, 390]) {
  for (const view of ['cards', 'list']) {
    test(`${view} at ${width} px: the stop is not under the three dots' press, and a press at once sends it`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 })
      await visit(page, view)
      const button = dots(page, 'Alder M1')
      await intoView(button)
      const box = (await button.boundingBox())!
      // No room below: the case in which the menu came up under the finger.
      await page.setViewportSize({ width, height: Math.ceil(box.y + box.height + 6) })
      await page.waitForTimeout(300)
      const at = await middle(button)
      await page.mouse.click(at.x, at.y)
      await expect(entry(page)).toBeVisible()
      await still(entry(page))
      const stop = (await entry(page).boundingBox())!
      expect(at.x > stop.x && at.x < stop.x + stop.width && at.y > stop.y && at.y < stop.y + stop.height).toBe(false)
      await entry(page).click()
      await expect(notice(page)).toContainText('Alder M1')
    })
  }
}

for (const [width, height] of [[320, 568], [568, 320], [844, 390], [1024, 600]]) {
  test(`cards at ${width}x${height}: Emergency stop is on screen when the menu opens`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await visit(page, 'cards')
    for (const name of ['Alder M1', 'Gone M1']) {
      // With the three dots at mid screen.
      await dots(page, name).evaluate(el => el.scrollIntoView({ block: 'center' }))
      await openMenu(page, name)
      await expect.poll(() => whole(entry(page)), { message: `${name} at ${width}x${height}` }).toBe(true)
      await page.keyboard.press('Escape')
      await expect(entry(page)).toHaveCount(0)
    }
  })
}

test('narrow lists keep every name and every three dots on screen, also after a stop that failed', async ({ page, isMobile }) => {
  test.skip(isMobile, 'the widths are set here')
  test.setTimeout(150_000)
  await page.setViewportSize({ width: 390, height: 844 })
  await visit(page, 'list')
  await openMenu(page, 'Gone M1')
  await entry(page).click()
  await expect(page.getByText('NOT confirmed', { exact: true })).toBeVisible({ timeout: 10_000 })
  await notice(page).getByTestId('stop-close').click()
  for (const width of [320, 360, 390, 412, 700, 768, 800, 844, 900, 932, 1000, 1024, 1099, 1100, 1280]) {
    await page.setViewportSize({ width, height: 844 })
    for (const name of ['Alder M1', 'Birch M1', 'Gone M1', 'Boxwood']) {
      const lists = page.getByTestId('home-list').or(page.getByTestId('offline-list'))
      const label = lists.getByText(name, { exact: true })
      await intoView(label)
      await expect(label, `${name} at ${width}`).toBeInViewport({ ratio: 1 })
      expect(await label.evaluate(el => el.getBoundingClientRect().width), `${name} at ${width}`).toBeGreaterThan(55)
      await expect(dots(page, name), `${name} at ${width}`).toBeInViewport({ ratio: 1 })
    }
  }
})

test('on a phone every three dots is 44 px, the Printing now card\'s too', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'finger sizes')
  for (const view of ['cards', 'list']) {
    await visit(page, view)
    await expect(page.getByTestId('printing-now')).toBeVisible()
    const all = page.getByRole('button', { name: /^(More actions for|Options for|Printing options for) / })
    await expect.poll(() => all.count()).toBeGreaterThan(3)
    for (const button of await all.all()) {
      const box = (await button.boundingBox())!
      expect(Math.min(box.width, box.height), await button.getAttribute('aria-label') ?? '').toBeGreaterThanOrEqual(43.5)
    }
  }
})

test('the cards wait for the account, so no three dots moves as its printers arrive', async ({ page }) => {
  await page.route('**/v1/printers', async route => {
    await new Promise(resolve => setTimeout(resolve, 900))
    await route.fallback()
  })
  await page.goto('/')
  const first = page.getByRole('button', { name: /^(More actions for|Options for) / }).first()
  await expect(first).toBeVisible({ timeout: 30_000 })
  const before = await middle(first)
  const label = await first.getAttribute('aria-label')
  await expect(dots(page, 'Alder M1')).toBeVisible()
  await page.waitForTimeout(500)
  const same = page.getByRole('button', { name: label!, exact: true }).first()
  expect(Math.abs((await middle(same)).y - before.y)).toBeLessThan(2)
})

test('on the Control a printer serves, the card\'s Open bar covers neither the dots nor the menu', async ({ page }) => {
  await page.route('**/config.json', route => route.fulfill({
    json: { ...JSON.parse(readFileSync(new URL('../../public/config.json', import.meta.url), 'utf8')), hosted: false, blacklist: [] }
  }))
  await page.goto('/')
  await ready(page)
  await expect(page.locator('.tile--card').first()).toBeVisible()
  const card = page.locator('.tile--card').first()
  await card.hover({ position: { x: 5, y: 100 } })
  const button = card.getByRole('button', { name: /^Options for / })
  await expect.poll(() => whole(button)).toBe(true)
  await button.click()
  await expect.poll(() => whole(entry(page))).toBe(true)
})

test('a list that has failed releases the cards at once', async ({ page }) => {
  await page.route('**/v1/printers', route => route.fulfill({ status: 500, json: {} }))
  await page.goto('/')
  await ready(page)
  await expect(page.getByRole('button', { name: /^(More actions for|Options for) / }).first()).toBeVisible({ timeout: 1000 })
})
