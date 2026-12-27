/**
 * KAN-14243: the loading screen that shows the last known state leaves 6 s after
 * the app has mounted, also when the printer's socket never opens. These wait in
 * real time: a moved clock fires other timers as well, which would take the
 * screen away for another reason.
 */
import { test, expect, PRINTER } from '../fixtures'
import type { Page } from '@playwright/test'

const loader = (page: Page) => page.locator('#muon-loader.muon-loader--cached:not(.muon-loader--gone)')

/** A load that has a last known state to show, and a socket that opens only when told to. */
async function lastKnownState (page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('muon3d.lastSeen', JSON.stringify({
      v: 1, savedAt: 1, printers: [], status: { 'boxwood-367a': { name: 'Boxwood', state: 'ready', label: 'Ready', file: null, progress: null, nozzle: 20, bed: 20, savedAt: 1 } }
    }))
    const sockets: any[] = []
    window.WebSocket = class extends EventTarget {
      static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3
      readyState = 0
      constructor () { super(); sockets.push(this) }
      send () {}
      close () {}
    } as any
    ;(window as any).__openSockets = () => sockets.forEach(socket => {
      socket.readyState = 1
      socket.dispatchEvent(new Event('open'))
    })
  })
  // A router that is ready before the socket has started to connect lets the screen leave at once, held for nothing.
  // These are about a screen that is held, so the first page comes a second later.
  await page.route(/\/src\/(?:views\/Overview|components\/foreign\/OverviewRoute)\.vue(?:\?|$)/, async route => {
    await new Promise(resolve => setTimeout(resolve, 1000))
    await route.fallback()
  })
  await page.goto(`${PRINTER}/`, { waitUntil: 'commit' })
  await expect(page.locator('.muon-shell')).toBeAttached({ timeout: 60_000 })
  await expect(loader(page)).toBeAttached()
}

const pressable = (page: Page) => page.locator('header').getByRole('button').first().click({ trial: true, timeout: 5000 })

test('a socket that never opens: the loading screen leaves at 6 s and the header can be pressed', async ({ page }) => {
  await lastKnownState(page)
  await page.waitForTimeout(4000)
  await expect(loader(page)).toBeAttached()
  await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: 4000 })
  await pressable(page)
})

test('a socket that opens late, within 6 s: the loading screen stays until then, and leaves then', async ({ page }) => {
  await lastKnownState(page)
  await page.waitForTimeout(3000)
  await expect(loader(page)).toBeAttached()
  await page.evaluate(() => (window as any).__openSockets())
  await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: 2000 })
  await pressable(page)
})
