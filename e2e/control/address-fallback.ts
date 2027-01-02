import type { Page } from '@playwright/test'
import { expect } from '../fixtures'
import { expectNoPlainRequests, type LnaMode } from '../fakes/lna'
import { ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'

// Check before installing any radio or permission stand-ins. Always exercise the full Chromium scenarios.
export async function addressMode (page: Page, mode: LnaMode = 'granted') {
  if (page.context().browser()?.browserType().name() === 'chromium') return mode
  const supported = await page.evaluate(async () => {
    if ('targetAddressSpace' in Request.prototype) return true
    try {
      await navigator.permissions.query({ name: 'local-network-access' as PermissionName })
      return true
    } catch {
      return false
    }
  })
  return supported ? mode : 'native'
}

export async function addressRoutes (page: Page, account: Parameters<typeof useAllRoutes>[1], mode: LnaMode = 'granted') {
  const access = await addressMode(page, mode)
  await useAllRoutes(page, account, { bluetooth: access !== 'native' })
  return access
}

export async function expectNoPlainChoice (page: Page) {
  await expect(page.getByTestId('printer-opening-plain-asking')).toHaveCount(0)
  await expect(page.getByTestId('printer-opening-anyway')).toHaveCount(0)
  await expect(page.getByTestId('route-choice-plain')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Connect anyway|^(Connect )?over Bluetooth$/i })).toHaveCount(0)
  await expect(page.getByTestId('bluetooth-way-connect')).toHaveCount(0)
  await expect(page.getByTestId('route-choice-bluetooth')).toHaveCount(0)
  await expect(page.getByText(/Chrome will ask to allow access|Allow "Local network access"/)).toHaveCount(0)
  expect(page.context().pages()).toHaveLength(1)
  await expectNoPlainRequests(page)
}

/** A failed open leaves the person on All printers. The stop belongs to the printer's menu there. */
export async function expectBoxwoodFallback (page: Page, way: 'local' | 'auto' | 'remembered') {
  const tile = page.locator('.tile, .hcard, [data-tid="offline-list"] .row').filter({ hasText: ROUTE_PRINTER.name }).first()
  // Start at the click. The failure message can arrive after the tile has already said Connecting for too long.
  // A cloud that takes the call and never answers gets 30 seconds (REMOTE_OPEN_TIMEOUT_MS in activate.ts), then the page says so.
  await expect.soft(tile, 'Boxwood must stop saying Connecting once the cloud had its 30 seconds').not.toContainText('Connecting', { useInnerText: true, timeout: 33_000 })
  const line = page.getByTestId('route-problem-line')
  await expect(line).toBeVisible({ timeout: 40_000 })
  await expect(page.getByTestId('route-choice-retry')).toHaveText('Try again')
  await expect(page.getByTestId('route-choice-retry')).toBeVisible()
  if (way === 'auto') {
    await expect(line).toHaveText(`Couldn't reach ${ROUTE_PRINTER.name} from this browser.`)
    await expect(page.getByTestId('route-problem-detail')).toHaveText('Use the Muon3D app, or open this page in Chrome on a computer.')
    await expect(page.getByTestId('muon-local-open')).toBeVisible()
  } else {
    await expect(page.getByTestId('route-choice-cloud')).toHaveText('Over the cloud')
    await expect(page.getByTestId('route-choice-cloud')).toBeVisible()
    if (way === 'remembered') await expect(line).toHaveText("Couldn't connect locally.")
    else {
      await expect(page.getByTestId('route-problem').locator('button').first()).toHaveAttribute('data-tid', 'route-choice-retry')
      await expect(line).toContainText("router may be blocking the printer's secure address (DNS rebinding protection)")
      await expect(page.getByTestId('route-problem-detail')).toContainText("allow muonlan.net in the router's DNS rebind exceptions")
    }
  }
  await expect(page.getByTestId('route-problem')).not.toContainText(/another printer|guest Wi-Fi|without encryption/i)
  await expect(page.getByTestId('bluetooth-needs-chrome')).toContainText("can't use Bluetooth")
  await expectNoPlainChoice(page)
  if (way === 'auto') await page.getByTestId('view-list').click()
  await expect(tile).toBeVisible()
  await expect(tile).not.toContainText('without encryption')
  // Auto's printer went offline just now. The same spinner also marks the cloud's Reconnecting state.
  if (way === 'auto') await expect(tile).toContainText('Reconnecting…')
  else await expect(tile.getByTestId('tile-connecting')).toHaveCount(0)
  await page.getByRole('button', { name: `Options for ${ROUTE_PRINTER.name}`, exact: true }).first().click()
  const menu = page.locator('.menuable__content__active:visible')
  await expect(menu.locator('[data-action="connect-bluetooth"]')).toHaveClass(/v-list-item--disabled/)
  const stop = menu.getByTestId('menu-estop')
  await expect(stop).toBeVisible()
  await expect(stop).toBeEnabled()
  await expect(stop).toHaveAccessibleName(`Emergency stop, ${ROUTE_PRINTER.name}`)
  await expectNoPlainRequests(page)
}
