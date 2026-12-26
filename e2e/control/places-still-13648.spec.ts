/**
 * KAN-13648: nothing on the printers page moves a printer from under a finger. One found while a menu is open is drawn
 * after all the others, and goes to its place when the menu has closed. A line about the search stands under the printers,
 * and the filters stay on one line, however many there are.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { NEARBY, threeNearby } from './three-nearby'
import { intoView } from './cards-still'

test.use({ serviceWorkers: 'block', signedIn: true })

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const DOTS = '.printer-more'
const entry = (page: Page) => page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: /^Emergency stop/ })
/** Where each printer's three dots are, by name, on the page itself: scrolling does not count. */
const places = (page: Page) => page.evaluate(all => Object.fromEntries([...document.querySelectorAll(all)].map(el => {
  const r = el.getBoundingClientRect()
  return [el.getAttribute('aria-label')!, [Math.round(r.x), Math.round(r.y + window.scrollY)].join()]
})), DOTS)

for (const view of ['cards', 'list']) {
  test(`${view}: a printer found while a menu is open is drawn at the end, and moves nothing`, async ({ page }) => {
    await threeNearby(page, view)
    const before = await places(page)
    const dots = page.locator(`${DOTS}[aria-label$=" Birch M1"]`).first()
    await intoView(dots)
    await dots.click()
    await expect(entry(page)).toBeVisible()
    const menu = await entry(page).boundingBox()

    // "Aspen" would stand among the others by its name.
    const aspen = { name: 'Aspen M1', id: 'd4'.repeat(32), at: '192.168.1.14' }
    await page.route('**/v1/links/nearby', route => route.fulfill({
      headers: CORS,
      json: { printers: [aspen, ...NEARBY].map(p => ({ printer_id: p.id, name: p.name, model: 'M1', linked: false, access: 'open', local_addrs: [p.at] })) }
    }))
    await page.evaluate(async () => {
      const { refreshCloudNearby } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
      await refreshCloudNearby()
    })
    const late = page.getByTestId('found-late')
    await expect(late).toContainText('Aspen')
    const { [Object.keys(await places(page)).find(n => n.endsWith('Aspen M1'))!]: at, ...others } = await places(page)
    expect(others).toEqual(before)
    expect(Number(at.split(',')[1])).toBeGreaterThan(Math.max(...Object.values(before).map(p => Number(p.split(',')[1]))))
    expect(await entry(page).boundingBox()).toEqual(menu)

    await page.keyboard.press('Escape')
    await expect(late).toHaveCount(0)
    await expect(page.locator(`${DOTS}[aria-label$=" Aspen M1"]`)).toHaveCount(1)
  })
}

test('a menu opened on the simple cards the page begins with stays open, its stop where it was, until it is closed', async ({ page }) => {
  let arrive = () => {}
  const arrived = new Promise<void>(resolve => { arrive = resolve })
  await page.route(/\/components\/printers\/HomeCard\.vue(\?|$)/, async route => { await arrived; await route.continue() })
  // Not until "load": Firefox counts the held module in it, so it would never come (KAN-14111).
  await threeNearby(page, 'cards', 'domcontentloaded')
  const dots = page.locator(`${DOTS}[aria-label="Options for Boxwood"]`).first()
  await intoView(dots)
  await dots.click()
  await expect(entry(page)).toBeVisible()
  await page.waitForTimeout(300)
  const stop = await entry(page).boundingBox()
  arrive()
  await page.waitForTimeout(2500)
  expect(await entry(page).boundingBox()).toEqual(stop)
  await page.keyboard.press('Escape')
  await expect(page.locator(`${DOTS}[aria-label="More actions for Boxwood"]`).first()).toBeVisible()
})

test('a menu opened before the account\'s list has come: it stays where it is, and its entries follow what is known by now', async ({ page }) => {
  const { sent } = await threeNearby(page, 'cards')
  const before = await places(page)
  const dots = page.locator(`${DOTS}[aria-label$=" Birch M1"]`).first()
  await intoView(dots)
  await dots.click()
  const menu = page.locator('.menuable__content__active:visible')
  const link = menu.getByRole('menuitem', { name: 'Link printer', exact: true })
  await expect(link).toBeEnabled()
  const stop = await entry(page).boundingBox()

  await page.evaluate(async ({ id, name }) => {
    const { cloudState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'state.ts'].join('/'))
    cloudState.printers = [{ id, name, online: true, model: 'M1', state: 'idle', role: 'owner', shared: false, last_seen_at: null }]
  }, NEARBY[1])
  await expect(menu.getByRole('menuitem', { name: /^Unlink/ })).toBeVisible()
  await expect(link).toHaveCount(0)
  // Nothing has moved, the stop least of all.
  expect(await entry(page).boundingBox()).toEqual(stop)
  expect(await places(page)).toEqual(before)
  await entry(page).click()
  await expect.poll(() => [...new Set(sent)]).toEqual([NEARBY[1].at])
})

for (const end of [false, true]) test(`the search's own lines, and one filter more or less, move no printer${end ? ', with the page scrolled to its end' : ''}`, async ({ page }) => {
  await threeNearby(page, 'list')
  // Lower than the page is, on a desktop too.
  if (end) await page.setViewportSize({ width: page.viewportSize()!.width, height: 420 })
  /** Where each printer's three dots are on the screen: this is where a finger is. */
  const onScreen = () => page.evaluate(all => Object.fromEntries([...document.querySelectorAll(all)].map(el => [el.getAttribute('aria-label')!, Math.round(el.getBoundingClientRect().y)])), DOTS)
  const strip = page.getByTestId('printers-strip')
  /** The account's printers, in these states: each new state is one filter more. */
  const account = (states: string[]) => page.evaluate(async ({ states, all }) => {
    const { cloudState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'state.ts'].join('/'))
    cloudState.status = { ...cloudState.status, ...Object.fromEntries(states.map((state, i) => [all[i].id, { reachable: true, state, updatedAt: Date.now() }])) }
    cloudState.printers = states.map((_, i) => ({ id: all[i].id, name: all[i].name, model: 'M1', role: 'owner', online: true, state: 'idle', last_seen_at: null }))
  }, { states, all: NEARBY })
  const search = (answers: boolean) => page.evaluate(async answers => {
    const { discoveryState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
    const page = (document.querySelector('.printers') as any).__vue__
    discoveryState.scanning = answers
    page.page.found.forEach((tile: any, i: number) => {
      if (answers) tile.entry.lan = { host: `192.168.1.${11 + i}`, mdnsHost: `muon-${tile.name.toLowerCase().replace(' ', '-')}-367a.local`, answerMs: 400 }
    })
    await page.$forceUpdate()
  }, answers)
  await account(['idle'])
  await search(false)
  await expect(page.locator('.printers > .printers__looking')).toHaveCount(0)
  await page.waitForTimeout(800)
  const quiet = { places: await places(page), filters: await strip.getByRole('button').count(), height: (await strip.boundingBox())!.height }
  await search(true)
  await expect(page.getByTestId('mdns-answers')).toContainText('answered in')
  await expect(page.getByTestId('found').locator('.printers__looking')).toBeVisible()
  expect(await places(page), 'the lines of a search').toEqual(quiet.places)
  if (end) await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  const during = await onScreen()
  await search(false)
  await expect(page.getByTestId('mdns-answers')).toHaveCount(0)
  await page.waitForTimeout(300)
  expect(await onScreen(), 'the search has ended').toEqual(during)

  await account(['printing', 'error', 'idle'])
  await expect.poll(() => strip.getByRole('button').count()).toBeGreaterThan(quiet.filters)
  expect((await strip.boundingBox())!.height, 'the filters stay on one line').toBe(quiet.height)
  // What has no room is a swipe away.
  await strip.getByRole('button').last().scrollIntoViewIfNeeded()
  await expect(strip.getByRole('button').last()).toBeInViewport({ ratio: 1 })
})
