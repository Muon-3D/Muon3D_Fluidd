/**
 * KAN-12956: the printers page has no STOP button and no bar of stops. "Emergency stop" is the last entry of every
 * printer's menu: one press sends it to that printer, with no question, and Control says what became of it.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { MOCK_PORT } from '../ports'
import { PRESETS, usePrinter } from './printer'

test.use({ serviceWorkers: 'block', signedIn: true })

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const LOCKED = 'd4'.repeat(32)
const FOUND = 'a7'.repeat(32)
const account1 = (id: string, name: string, online: boolean, role: string) => ({ id, name, online, model: 'M1', state: 'idle', role })

/** A printer of each kind: saved here (Boxwood, printing), linked and online, linked and out of reach, nearby, locked. */
const PRINTERS = ['Boxwood', 'Alder M1', 'Birch M1', 'Open Workshop', 'Locked Studio']

/** Every stop that leaves, by the printer it is for. */
async function everyKind (page: Page, account: { printers: unknown[] }) {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  account.printers = [account1('aaaa1111', 'Alder M1', true, 'owner'), account1('bbbb2222', 'Birch M1', false, 'viewer')]
  await page.route(/^http:\/\/(?:192\.168\.|10\.)/, route => route.abort())
  await page.route('**/v1/links/nearby', route => route.fulfill({
    headers: CORS,
    json: {
      printers: [
        { printer_id: LOCKED, name: 'Locked Studio', model: 'M1', linked: true, access: 'locked', local_addrs: [] },
        { printer_id: FOUND, name: 'Open Workshop', model: 'M1', linked: false, access: 'open', local_addrs: ['192.168.1.8'] }
      ]
    }
  }))
  const sent: string[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    const asked = url.pathname.match(/\/v1\/printers\/([^/]+)\/access$/)
    if (asked) sent.push(asked[1])
    if (url.pathname === '/printer/emergency_stop' && request.method() === 'POST') sent.push(url.host)
  })
  // Muon3D's own way to a linked printer: the grant asked for names the printer the stop is for.
  await page.route(`${CONSOLE}/v1/config`, route => route.fulfill({ headers: CORS, json: { relay_url: 'https://relay.e2e.test', orchestrator_id: 'e2e', authority_key: 'e2e' } }))
  await page.route(`${CONSOLE}/v1/printers/*/access`, route => route.fulfill({ status: 503, headers: CORS, json: {} }))
  await page.route(`http://localhost:${MOCK_PORT}/printer/emergency_stop`, route => route.fulfill({ json: { result: 'ok' }, headers: CORS }))
  return { sent, socket: () => printer.calls.filter(c => c.method === 'printer.emergency_stop').length }
}

async function visit (page: Page, view: string) {
  await page.goto(`/?view=${view}`)
  await ready(page)
  for (const name of PRINTERS) await expect(opener(page, name).first()).toBeAttached()
}

const opener = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^(More actions for|Options for|Printing options for) ${name}$`) })
/** The open menu's entry, whichever of the two menus it is. */
const entry = (page: Page) => page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: /^Emergency stop/ })
const notice = (page: Page) => page.getByTestId('stop-notice')

/** Opens `name`'s menu. A card may still be moving into place as a list arrives: then it is pressed again. */
async function openMenu (page: Page, name: string) {
  await expect(async () => {
    if (!await entry(page).isVisible()) await opener(page, name).first().click({ timeout: 2000 })
    await expect(entry(page)).toBeVisible({ timeout: 2000 })
  }).toPass()
  // A menu takes no press in its first moments (pressedTooSoon): a person reads it first.
  await page.waitForTimeout(600)
}

async function stopFromMenu (page: Page, name: string) {
  await openMenu(page, name)
  await entry(page).click()
}

for (const view of ['cards', 'list']) {
  test(`${view}: no STOP on any card and no bar, also with a menu or dialog open`, async ({ page, account }) => {
    await everyKind(page, account)
    await visit(page, view)
    const stops = page.getByRole('main').getByRole('button', { name: /stop(?! print)/i })
    await expect(stops).toHaveCount(0)
    await openMenu(page, 'Alder M1')
    await page.locator('.menuable__content__active:visible').getByRole('menuitem', { name: /Details/ }).click()
    await expect(page.locator('.v-dialog--active')).toBeVisible()
    await expect(page.getByTestId('stop-dock')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^(STOP|Emergency stop)/ })).toHaveCount(0)
  })

  test(`${view}: every printer's menu ends in Emergency stop, and one press is that printer's`, async ({ page, account }) => {
    test.setTimeout(150_000)
    const { sent, socket } = await everyKind(page, account)
    await visit(page, view)
    for (const name of PRINTERS) {
      // All of it in one go: a card that is redrawn as a list arrives closes its menu, which is opened again.
      await expect(async () => {
        await openMenu(page, name)
        // Last, so it is apart from what a finger or Enter reaches first.
        await expect(page.locator('.menuable__content__active [role="menuitem"]').last()).toHaveAccessibleName(/^Emergency stop/, { timeout: 2000 })
        await expect(entry(page)).toHaveCSS('background-color', 'rgb(224, 36, 31)', { timeout: 2000 })
        // Nothing lies over either end of it, such as the next card's own menu button.
        await expect.poll(() => entry(page).evaluate(el => {
          el.scrollIntoView({ block: 'center' })
          const r = el.getBoundingClientRect()
          return [8, r.width / 2, r.width - 8, r.width - 30].every(x => [6, r.height / 2, r.height - 6]
            .every(y => el.contains(document.elementFromPoint(r.x + x, r.y + y))))
        }), { message: `nothing over ${name}'s entry`, timeout: 2000 }).toBe(true)
        await entry(page).click({ timeout: 2000 })
      }).toPass()
      // One press: the menu closes and nothing is asked.
      await expect(entry(page), name).toHaveCount(0)
      await expect(notice(page), name).toContainText(name.split(' ')[0], { timeout: 5000 })
      await expect(page.locator('.v-dialog--active')).toHaveCount(0)
    }
    // Boxwood took it; each account printer's was asked for under its own id; the nearby one has no way here.
    await stopFromMenu(page, 'Boxwood')
    await expect(notice(page)).toContainText('Stopped Boxwood')
    expect(socket() + sent.filter(to => to === `localhost:${MOCK_PORT}`).length).toBeGreaterThan(0)
    await expect.poll(() => sent).toContain('aaaa1111')
    await expect.poll(() => sent).toContain('bbbb2222')
  })

  test(`${view}: a stop that did not arrive is said, with Try again, and stays on its card`, async ({ page, account }) => {
    await everyKind(page, account)
    await visit(page, view)
    await stopFromMenu(page, 'Birch M1')
    await expect(notice(page)).toContainText(/Birch M1/, { timeout: 5000 })
    await expect(notice(page)).toHaveAttribute('role', 'alert', { timeout: 5000 })
    await expect(notice(page).getByRole('button', { name: 'Try again' })).toBeVisible()
    await stopFromMenu(page, 'Boxwood')
    await expect(notice(page)).toContainText('Stopped Boxwood')
    // The one before is still said where it was pressed.
    await expect(page.getByText('NOT confirmed', { exact: true })).toHaveCount(1)
  })

  test(`${view}: the keyboard reaches Emergency stop and sends it`, async ({ page, account, isMobile }) => {
    test.skip(isMobile, 'a phone has no keys')
    await everyKind(page, account)
    await visit(page, view)
    await opener(page, 'Alder M1').first().focus()
    await page.keyboard.press('Enter')
    await expect(entry(page)).toBeVisible()
    for (let i = 0; i < 15; i++) {
      const on = await page.evaluate(() => {
        const item = document.querySelector('.menuable__content__active [role="menuitem"].v-list-item--highlighted') ?? document.activeElement
        return item?.getAttribute('aria-label') ?? ''
      })
      if (on.startsWith('Emergency stop')) break
      await page.keyboard.press('ArrowDown')
    }
    await page.keyboard.press('Enter')
    await expect(notice(page)).toContainText('Alder M1', { timeout: 5000 })
  })
}
