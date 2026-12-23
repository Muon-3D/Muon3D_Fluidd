/**
 * KAN-12783: on a phone turned sideways every STOP is whole on the screen, at least 44 by 44, and takes a tap, on a
 * printer's pages and the printers page, also with a dialog, a menu or the keyboard up.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block' })
test.skip(({ isMobile }) => !isMobile, 'only a phone is turned')

/** Smallest first, so each turn comes from a narrower one: a page wider than the screen leaves a phone zoomed. */
const SIDEWAYS = [[568, 320], [667, 375], [740, 360], [844, 390], [932, 430]]
/** The same screens with the keyboard up: half the height is left. */
const SIZES = SIDEWAYS.flatMap(([w, h]) => [[w, h], [w, Math.round(h / 2)]])

/** Whole on what is seen, big enough for a finger, and what lies at its middle is the button itself. */
async function expectWhole (stop: Locator, at: string) {
  await expect.poll(() => stop.evaluate(el => {
    const r = el.getBoundingClientRect()
    const seen = window.visualViewport!
    const faults = []
    if (r.width < 44 || r.height < 44) faults.push(`${Math.round(r.width)}x${Math.round(r.height)}`)
    if (r.left < -0.5 || r.top < -0.5 || r.right > seen.width + 0.5 || r.bottom > seen.height + 0.5) faults.push('outside the screen')
    if (!el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) faults.push('covered')
    return faults.join(', ')
  }), { message: at }).toBe('')
}

const tap = async (page: Page, stop: Locator) => {
  const box = (await stop.boundingBox())!
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
}

for (const path of ['/wifi', '/control', '/history']) {
  test(`on ${path} the bar's STOP stays whole sideways, with a dialog or menu open too`, async ({ page, open }) => {
    test.setTimeout(200_000)
    const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    // Over the socket or, while that is not open, over HTTP: either is the stop leaving.
    let posted = 0
    page.on('request', r => { if (r.method() === 'POST' && r.url().includes('/printer/emergency_stop')) posted++ })
    const sent = () => posted + printer.calls.filter(c => c.method === 'printer.emergency_stop').length
    await open(path)
    const stop = page.getByTestId('estop')
    const press = async (at: string) => {
      await expectWhole(stop, at)
      // The bar may still be laying itself out after a turn: tapped once it stands still.
      let last = ''
      await expect.poll(async () => {
        const now = JSON.stringify(await stop.boundingBox())
        const still = now === last
        last = now
        return still
      }, { intervals: [200] }).toBe(true)
      const before = sent()
      await tap(page, stop)
      await expect.poll(sent, { message: `a tap sends ${at}` }).toBeGreaterThan(before)
    }
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height })
      const at = `${width}x${height}`
      await press(at)
      await page.evaluate(() => { (document.querySelector('.v-application') as any).__vue__.$confirm('Sure?', { title: 'A question', persistent: true }) })
      await expect(page.locator('.v-dialog--active')).toBeVisible()
      await press(`${at} under a dialog`)
      await page.locator('.v-dialog--active button').first().click()
      await expect(page.locator('.v-dialog--active')).toHaveCount(0)
      await page.locator('.app-header .muon-notices__bell').click()
      await expect(page.locator('.menuable__content__active')).toBeVisible()
      // The tap closes the menu as it sends.
      await press(`${at} with a menu open`)
    }
  })
}

for (const view of ['cards', 'list']) {
  test.describe(`the printers page, ${view}`, () => {
    test.use({ signedIn: true })

    test('every STOP is whole sideways, on the cards and over a dialog', async ({ page, account }) => {
      test.setTimeout(200_000)
      await page.route(/^http:\/\/(?:192\.168\.|10\.)/, route => route.abort())
      account.printers = [{ id: 'aaaa1111', name: 'Alder M1', online: true, model: 'M1', state: 'idle', role: 'owner' }]
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height })
        await page.goto(`/?view=${view}`)
        await ready(page)
        const cards = page.locator('[data-tid^="printer-stop-"]:not([data-tid^="printer-stop-dock-"])')
        await expect.poll(() => cards.count()).toBeGreaterThan(1)
        for (const stop of await cards.all()) {
          await expect(async () => { await stop.evaluate(el => el.scrollIntoView({ block: 'center' })); await expectWhole(stop, `${width}x${height}`) }).toPass()
        }
        await page.getByRole('button', { name: /(More actions|Options) for Alder/ }).first().click()
        await page.getByRole('menuitem', { name: /Details/ }).first().click()
        const docked = page.locator('[data-tid^="printer-stop-dock-"]')
        await expect.poll(() => docked.count()).toBeGreaterThan(1)
        for (const stop of await docked.all()) {
          // The dock scrolls inside itself where the screen is short.
          await expect(async () => { await stop.evaluate(el => el.scrollIntoView({ block: 'nearest' })); await expectWhole(stop, `${width}x${height} dock`) }).toPass()
        }
        await tap(page, docked.first())
        await expect(page.getByTestId('stop-notice')).toBeVisible()
      }
    })
  })
}
