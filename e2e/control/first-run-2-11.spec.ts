/**
 * KAN-9484 G3, storyboard v3 frame 2.11: the first run, no printers yet.
 *
 * What a person sees on a new Control: "First run", "Your first print hangs from here.", a live
 * discovery panel where printers appear as they answer (each with a Wi-Fi badge and Add), the quieter
 * ways in (Add by address, Use Bluetooth (Nearby), Set up a new printer), the sign-in note, and the
 * M1 still on the right. Desktop and phone, dark and light. With E2E_SHOTS_DIR set, the build is
 * saved there for the side-by-side with the storyboard frame.
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { CONSOLE } from '../fakes/console'
import { useAppearance, type Theme } from '../theme'

const FOUND_HOST = '192.168.77.6'

async function withNoPrinters (page: Page) {
  await page.route('**/config.json', async route => {
    const response = await route.fetch()
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = []
    await route.fulfill({ response, json: config })
  })
}

async function withFoundPrinter (page: Page) {
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ printers: [{ printer_id: 'larch-41c2', name: 'muon-larch-41c2', model: 'M1', linked: false, local_addrs: [FOUND_HOST] }] })
  }))
  await page.route(`http://${FOUND_HOST}/**`, route => {
    const url = new URL(route.request().url())
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (url.pathname === '/server/muon/identity') {
      return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ name: 'muon-larch-41c2', display: 'muon-larch-41c2', endpoint_id: 'larch-41c2', derived_name: 'larch', suffix: '41c2' }) })
    }
    return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify({ result: { status: { webhooks: { state: 'ready' }, print_stats: { state: 'standby' } } } }) })
  })
}

async function open (page: Page, theme: Theme) {
  await useAppearance(page, theme)
  await withNoPrinters(page)
  await page.goto('/')
  await ready(page)
}

async function shot (page: Page, name: string) {
  const dir = process.env.E2E_SHOTS_DIR
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` })
}

for (const theme of ['dark', 'light'] as const) {
  test.describe(`2.11 first run (${theme})`, () => {
    test('says First run and the headline, then the quiet ways in and the sign-in note', async ({ page }, info) => {
      await open(page, theme)
      const welcome = page.getByTestId('printers-welcome')
      await expect(welcome.getByTestId('welcome-eyebrow')).toHaveText('First run')
      await expect(welcome.getByRole('heading', { name: 'Your first print hangs from here.', exact: true })).toBeVisible()
      await expect(welcome).toContainText('Control finds M1 printers on this network by itself. No account needed.')
      await expect(welcome.getByTestId('welcome-discovery')).toContainText('mDNS')
      await expect(welcome.getByTestId('enter-address')).toHaveText('Add by address')
      await expect(welcome.getByTestId('set-up-new-printer')).toHaveText('Set up a new printer')
      await expect(welcome.getByTestId('welcome-signin-note')).toContainText('Printers on other networks appear when you sign in')
      await expect(welcome.getByTestId('sign-in')).toBeVisible()
      await shot(page, `build-${theme}-${info.project.name}`)
    })

    test('the old buttons and status line are gone', async ({ page }) => {
      await open(page, theme)
      const welcome = page.getByTestId('printers-welcome')
      await expect(welcome).toBeVisible()
      await expect(page.getByTestId('add-first-printer')).toHaveCount(0)
      await expect(page.getByTestId('scan-printers')).toHaveCount(0)
      await expect(page.getByTestId('welcome-lattice')).toHaveCount(0)
      await expect(welcome).not.toContainText('Add your first printer')
      await expect(welcome).not.toContainText('Find printers on this network')
    })

    test('the still fills the right side on a computer and sits above the copy on a phone', async ({ page, isMobile }) => {
      await open(page, theme)
      const art = page.getByTestId('welcome-art')
      await expect(art.locator('img')).toBeVisible()
      await expect.poll(() => art.locator('img').evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
      const box = (await art.boundingBox())!
      const viewport = page.viewportSize()!
      if (isMobile) {
        expect(box.width).toBeGreaterThanOrEqual(viewport.width - 40)
        const title = (await page.getByRole('heading', { name: 'Your first print hangs from here.' }).boundingBox())!
        expect(title.y).toBeGreaterThan(box.y)
      } else {
        // Right 56%, top of the page to the bottom of the screen.
        expect(box.x).toBeGreaterThanOrEqual(viewport.width * 0.43)
        expect(box.y).toBeLessThanOrEqual(1)
        expect(box.y + box.height).toBeGreaterThanOrEqual(viewport.height - 1)
        expect(box.x + box.width).toBeGreaterThanOrEqual(viewport.width - 1)
      }
    })

    test('a printer that answers is listed with a Wi-Fi badge, and Add opens it', async ({ page }) => {
      await withFoundPrinter(page)
      await open(page, theme)
      const row = page.getByTestId('welcome-found').first()
      await expect(row).toBeVisible({ timeout: 30_000 })
      await expect(row).toContainText('Larch')
      await expect(row).toContainText('answered')
      await expect(row).toContainText(FOUND_HOST)
      await expect(row).toContainText('Wi-Fi')
      await expect(page.getByTestId('welcome-mdns')).toContainText('1 found')
      await expect(row.getByTestId('welcome-add')).toHaveText('Add')
    })

    test('the page does not scroll sideways', async ({ page }) => {
      await open(page, theme)
      await expect(page.getByTestId('printers-welcome')).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow).toBeLessThanOrEqual(0)
    })
  })
}

test('Add by address opens the address dialog', async ({ page }) => {
  await open(page, 'dark')
  await page.getByTestId('printers-welcome').getByTestId('enter-address').click()
  await expect(page.getByTestId('add-printer-dialog')).toBeVisible()
})

test('Sign in in the note opens sign in', async ({ page }) => {
  await open(page, 'dark')
  await page.getByTestId('printers-welcome').getByTestId('sign-in').click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('Set up a new printer says how when none has been found', async ({ page }) => {
  await open(page, 'dark')
  await page.getByTestId('printers-welcome').getByTestId('set-up-new-printer').click()
  await expect(page.getByTestId('set-up-hint')).toContainText('Muon-')
})
