import type { Page } from '@playwright/test'
import { test, expect, ready, goToAllPrinters } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'

// KAN-13863: All printers, pressed while a printer is still opening, is the last word on which page is shown.

test.use({ signedIn: true, serviceWorkers: 'block' })

const where = (page: Page) => page.evaluate(async () => {
  const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
  return m.where()
})

test('All printers pressed during an open: the open finishes, the page stays on All printers', async ({ page, account }) => {
  await useAllRoutes(page, account)
  await page.goto('/')
  await ready(page)
  await page.getByTestId('view-list').click()

  let asked = 0
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route(`http://localhost:${MOCK_PORT}/server/info**`, async route => {
    asked++
    await held
    await route.fallback()
  })
  await page.getByTestId(`printer-tile-cloud:${ROUTE_PRINTER.id}`).click()
  await expect.poll(() => asked).toBeGreaterThan(0)

  // Away to another page within the app, and back by All printers.
  await page.evaluate(() => {
    history.pushState(null, '', '/library')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page).toHaveURL(/\/library$/)
  await goToAllPrinters(page)
  await expect(page).toHaveURL(/\/$/)

  release()
  await expect.poll(() => where(page), { timeout: 45_000 }).toMatchObject({ activeCloud: ROUTE_PRINTER.id, socketOpen: true, switching: null })
  await page.waitForTimeout(2_000)
  await expect(page).toHaveURL(/\/$/)
})
