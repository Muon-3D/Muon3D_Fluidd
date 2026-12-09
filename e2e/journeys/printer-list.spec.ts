/**
 * Journey (KAN-9549): a person who is not signed in opens Control and looks at the printers around them.
 * Boxwood (the page's own printer, mid-print), one on the network that lets this browser in, one that wants access,
 * and one that was saved but never answers. Each row says what it is in words, and only the open one offers Open.
 * No live printer: the addresses are made up and answered by the test.
 */
import { test, expect } from '../fixtures'
import { openPage, savedPrinters, serveNearby } from './helpers'

const OPEN = { id: 'hazel-41c2', name: 'muon-hazel-41c2', host: '192.168.77.5', kind: 'open' as const }
const LOCKED = { id: 'fern-9a07', name: 'muon-fern-9a07', host: '192.168.77.6', kind: 'locked' as const }
/** Saved here, and nothing ever answers at it. */
const SILENT = 'http://192.168.77.9:7125'

test.describe('the nearby list, signed out', () => {
  test('shows Boxwood printing, and the printer that lets this browser in with an Open button', async ({ page }) => {
    await serveNearby(page, [OPEN])
    await openPage(page)
    await expect(page.getByTestId('page-title')).toHaveText('All printers')
    await expect(page.getByTestId('printing-now')).toContainText('Boxwood')
    const found = page.getByTestId('found')
    await expect(found.getByRole('heading', { name: 'Other printers on your network' })).toBeVisible()
    await expect(found).toContainText('Hazel')
    await expect(found.getByTestId('found-connect')).toHaveText(/Open/)
  })

  test('a printer that wants access says so, and is not offered as open', async ({ page }) => {
    test.fixme(true, 'KAN-9478: the locked row is being built; remove this once develop renders "Wants access" for a found printer that answers 401')
    await serveNearby(page, [OPEN, LOCKED])
    await openPage(page)
    const found = page.getByTestId('found')
    await expect(found).toContainText('Fern')
    await expect(found).toContainText('Wants access')
    await expect(found).toContainText('who you are')
    await expect(found.getByTestId('found-connect')).toHaveCount(1) // Hazel's only
  })

  test('a saved printer that never answers ends in Not reachable, not Connecting for ever', async ({ page }) => {
    await savedPrinters(page, [SILENT])
    await page.route('http://192.168.77.9:7125/**', route => route.abort('connectionrefused'))
    await page.clock.install()
    await openPage(page)
    await page.clock.runFor(25_000)
    await expect(page.getByTestId('printers-summary')).not.toContainText('Connecting')
    await expect(page.getByText('Not reachable').or(page.getByText('Offline')).first()).toBeVisible()
  })

  test('with nothing on the network and no saved printer, the page says so and offers to add one', async ({ page }) => {
    await savedPrinters(page, [])
    await openPage(page)
    await expect(page.getByTestId('printers-welcome').getByRole('heading', { name: 'No printers yet', exact: true })).toBeVisible()
    await expect(page.getByTestId('found')).toHaveCount(0)
  })
})
