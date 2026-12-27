/**
 * KAN-5989 (I-598): one printer is one row. A printer saved in this browser without its id (an Open printer added by
 * its address) and the service's same-network list naming the same printer were listed twice: "on this network" and
 * "Looking for it…". The page lists it once, in the best state its sources give.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'

test.use({ serviceWorkers: 'block' })

const OTTER = 'a1a1a1a1'.repeat(8)

async function nearby (page: Page, printers: unknown[]) {
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ printers })
  }))
}

function savedWithoutId (page: Page, entries: Array<{ name: string, host: string }>) {
  return page.addInitScript(list => {
    localStorage.setItem('appInstances', JSON.stringify(list.map(e => ({
      name: e.name, apiUrl: `http://${e.host}`, socketUrl: `ws://${e.host}/websocket`, active: false
    }))))
  }, entries)
}

const tiles = (page: Page, name: string) => page.locator('article[data-tid^="printer-tile-"]').filter({ hasText: name })

test('a saved printer with no id and the same printer in the same-network list are one row', async ({ page }) => {
  await savedWithoutId(page, [{ name: 'Otter 4b2c', host: 'muon-otter-4b2c.local' }])
  await nearby(page, [{ printer_id: OTTER, name: 'Otter 4b2c', model: 'M1', linked: false, local_addrs: ['192.168.1.5'] }])
  await page.goto('/')
  await ready(page)
  await expect(tiles(page, 'Otter').first()).toBeVisible()
  await expect(tiles(page, 'Otter')).toHaveCount(1)
})

test('the same printer saved at two addresses stays one row when it is offline', async ({ page }) => {
  await savedWithoutId(page, [
    { name: 'Sloe 11aa', host: 'muon-sloe-11aa.local' },
    { name: 'Sloe 11aa', host: '192.168.1.9' }
  ])
  await nearby(page, [])
  await page.goto('/')
  await ready(page)
  await expect(tiles(page, 'Sloe').first()).toBeVisible()
  await expect(tiles(page, 'Sloe')).toHaveCount(1)
})

// KAN-13412: saved on another network, so its old address says nothing here.
const MAPLE = 'b2b2b2b2'.repeat(8)
const mapleNearby = { printer_id: MAPLE, name: 'Maple · E5CA', model: 'M1', linked: false, local_addrs: ['172.20.10.4'] }
const savedKeys = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('appInstances') ?? '[]') as Array<{ endpointId?: string }>).map(i => i.endpointId ?? null))

test('a printer that moved to another network is one row, and its key is kept with the old entry', async ({ page }) => {
  await savedWithoutId(page, [{ name: 'Maple · E5CA', host: '192.168.1.5' }])
  await nearby(page, [mapleNearby])
  await page.goto('/')
  await ready(page)
  await expect(tiles(page, 'Maple')).toHaveCount(1)
  await expect.poll(() => savedKeys(page)).toContain(MAPLE)
  await expect(page.getByTestId('same-printer-yes')).toHaveCount(0)
})

test('with only the name alike the page asks, and Yes makes it one row', async ({ page }) => {
  await savedWithoutId(page, [{ name: 'Maple', host: '192.168.1.5' }])
  await nearby(page, [mapleNearby])
  await page.goto('/')
  await ready(page)
  await expect(page.getByTestId('same-printer-yes')).toBeVisible()
  expect(await savedKeys(page)).not.toContain(MAPLE)
  await page.getByTestId('same-printer-yes').click()
  await expect(page.getByTestId('same-printer-yes')).toHaveCount(0)
  await expect(tiles(page, 'Maple')).toHaveCount(1)
  expect(await savedKeys(page)).toContain(MAPLE)
})

// KAN-13412: set up again since it was saved. The old key answers nowhere, and the printer nearby has its name and serial.
const OLD_MAPLE = 'c3c3c3c3'.repeat(8)
// Without the printer that serves the page, which is saved here as well.
const mapleKeys = async (page: Page) => (await savedKeys(page)).filter(key => key === MAPLE || key === OLD_MAPLE)
for (const [answer, rows] of [['yes', 1], ['no', 2]] as const) {
  test(`a printer with a new key is one card that asks: ${answer} makes it ${rows}, after a reload too`, async ({ page }) => {
    test.slow()
    // Once: the reload must find what the page itself has saved.
    await page.addInitScript(id => {
      if (sessionStorage.getItem('seeded')) return
      sessionStorage.setItem('seeded', '1')
      localStorage.setItem('appInstances', JSON.stringify([{
        name: 'Maple · E5CA', apiUrl: 'http://192.168.1.5', socketUrl: 'ws://192.168.1.5/websocket', active: false, endpointId: id
      }]))
    }, OLD_MAPLE)
    await nearby(page, [mapleNearby])
    // Asked once this network has been searched to its end. Where addresses stay silent that takes many minutes (KAN-14142),
    // so here everybody refuses at once.
    await page.route(/^http:\/\/(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./, route => route.abort('connectionrefused'))
    await page.goto('/')
    await ready(page)
    await expect(page.getByTestId('new-key-question')).toBeVisible({ timeout: 60_000 })
    await expect(page.getByTestId('new-key-question')).toContainText('Maple · E5CA yourself?')
    await expect(tiles(page, 'Maple')).toHaveCount(1)
    expect(await mapleKeys(page)).toEqual([OLD_MAPLE])
    // A press just as the question comes up is no answer.
    await page.waitForTimeout(700)
    await page.getByTestId(`new-key-${answer}`).click()
    // Yes asks the older one itself first.
    await expect(page.getByTestId('new-key-question')).toHaveCount(0, { timeout: 10_000 })
    await page.reload()
    await ready(page)
    await expect(tiles(page, 'Maple')).toHaveCount(rows)
    expect(await mapleKeys(page)).toEqual(answer === 'yes' ? [MAPLE] : [OLD_MAPLE])
    await expect(page.getByTestId('new-key-question')).toHaveCount(0)
  })
}
