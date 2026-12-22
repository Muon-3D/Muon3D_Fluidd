import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import { test, expect, ready, goToAllPrinters, waitForPrinterDiscovery, PRINTER } from '../fixtures'
import { expectNoA11yViolations } from '../a11y'
import { useAppearance, type Theme } from '../theme'
import { PAIRED_BEFORE, useNearbyPrinters } from '../fakes/blePair'
import { CONSOLE } from '../fakes/console'
import { MOCK_PORT } from '../ports'
import { usePrinter, PRESETS } from './printer'

test.use({ serviceWorkers: 'block', signedIn: true })

test.beforeEach(async ({ page }) => {
  await page.route(/^http:\/\/(?:192\.168\.|10\.)/, route => route.abort())
})

const cards = (page: Page) => page.locator('article[data-tid^="printer-tile-"]')
const boxwood = (page: Page) => cards(page).filter({ hasText: 'Boxwood' })
const more = (page: Page) => boxwood(page).getByRole('button', { name: /More actions/ })
const phone = (page: Page) => (page.viewportSize()?.width ?? 1440) < 600
const connectedVia = /through Muon3D|· (?:on this network|connected locally|via Bluetooth)/i

async function home (page: Page) {
  await page.goto('/')
  await ready(page)
  await expect(boxwood(page)).toBeVisible({ timeout: 30_000 })
}

test('2.1 a click anywhere opens the printer', async ({ page }) => {
  for (const area of ['.hcard__media', '.hcard__meta']) {
    await home(page)
    await boxwood(page).locator(area).click({ position: { x: 24, y: area === '.hcard__media' ? 100 : 20 }, force: true })
    await expect(page).toHaveURL(new RegExp(PRINTER))
  }
})

test('J8 card Share opens the 2.20 sheet for the selected printer', async ({ page, account }) => {
  account.printers = [
    { id: 'another-printer', name: 'Another M1', online: true, model: 'M1', state: 'idle', role: 'operator' },
    { id: 'workshop-printer', name: 'Workshop M1', online: true, model: 'M1', state: 'idle', role: 'operator' }
  ]
  account.shares['workshop-printer'] = [{
    id: 'workshop-viewer', printer_id: 'workshop-printer', email: 'viewer@example.test', role: 'viewer', ends_at: null, created_at: 1
  }]
  await home(page)
  await page.getByRole('button', { name: 'More actions for Workshop M1' }).click()
  await page.getByTestId('card-menu-share').click()
  await expect(page.getByTestId('share-title')).toHaveText('Share Workshop M1')
  await expect(page.getByTestId('share-person-workshop-viewer')).toContainText('viewer@example.test')
  await expect(page).toHaveURL(/\/$/)
})

test('J8 desktop Share targets the unlinked printer and the phone Overview has no Share', async ({ page, account, isMobile }) => {
  account.printers = [{ id: 'another-printer', name: 'Another M1', online: true, model: 'M1', state: 'idle', role: 'operator' }]
  await home(page)
  await more(page).click()
  await page.getByTestId('card-menu-open').click()
  await expect(page).toHaveURL(new RegExp(`${PRINTER}$`))
  if (isMobile) {
    const overview = page.getByTestId('overview-page')
    await expect(overview).toBeVisible()
    await expect(overview.getByRole('button', { name: 'Share…', exact: true })).toHaveCount(0)
    return
  }
  await page.getByTestId('printer-page-menu-button').click()
  await page.getByRole('menuitem', { name: 'Share…', exact: true }).click()
  await expect(page.getByTestId('share-title')).toContainText('Share Boxwood')
  await expect(page.getByTestId('share-unlinked')).toContainText('to your account in Connection')
  await expect(page.getByTestId('share-invite-form')).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`${PRINTER}$`))
})

test('a saved LAN printer linked to another account offers no Share on its card or page', async ({ page, isMobile }) => {
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/link`, route => route.fulfill({
    json: { result: { phase: 'linked', account: 'other-owner@example.test' } },
    headers: { 'access-control-allow-origin': '*' }
  }))
  await home(page)

  await more(page).click()
  const menu = page.getByTestId('card-menu')
  await menu.getByTestId('card-menu-connection').click()
  await expect(page.getByTestId('connection-line-cloud')).toHaveText('Linked to another account.')
  await page.keyboard.press('Escape')
  await expect(menu).toBeVisible()
  await expect(menu.getByTestId('card-menu-share')).toHaveCount(0)
  await menu.getByTestId('card-menu-open').click()

  await expect(page).toHaveURL(new RegExp(`${PRINTER}$`))
  const overview = page.getByTestId('overview-page')
  await expect(overview).toBeVisible()
  if (isMobile) {
    await expect(overview.getByRole('button', { name: 'Share…', exact: true })).toHaveCount(0)
  } else {
    await page.getByTestId('printer-page-menu-button').click()
    await expect(page.getByRole('menuitem', { name: 'Access and protection' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Share…', exact: true })).toHaveCount(0)
  }
})

test('KAN-12447 card Details shows known information without leaving the grid', async ({ page }) => {
  await home(page)
  await more(page).click()
  await page.getByTestId('card-menu-details').click()
  const details = page.getByTestId('printer-details')
  await expect(details).toContainText('Boxwood')
  await expect(details).toContainText('Last seen')
  await expect(page).toHaveURL(/\/$/)
  await page.keyboard.press('Escape')
  await expect(details).toBeHidden()
})

test('2.1 cards have no Open or Start buttons', async ({ page }) => {
  await home(page)
  await expect(cards(page).getByRole('button', { name: /^(Open|Start|Pause)$/ })).toHaveCount(0)
})

test('KAN-10455 discovers the saved LAN port and shows the active network route', async ({ page }) => {
  const probe = page.waitForResponse(response => response.ok() &&
    response.url() === `http://localhost:${MOCK_PORT}/server/muon/link`)
  await home(page)
  await probe
  await expect(boxwood(page).getByTestId('route-icon-lan')).toHaveAttribute('data-state', 'in-use')
  await more(page).click()
  const menu = page.getByTestId('card-menu')
  await menu.getByRole('menuitem', { name: 'Networking' }).click()
  const connection = page.getByTestId('card-connection-menu')
  await expect(connection.getByTestId('connection-badge-lan')).toHaveText('Active')
  await expect(connection.getByTestId('connection-line-lan')).toHaveText('Direct, on this network.')
  await page.keyboard.press('Escape')
  await menu.getByRole('menuitem', { name: 'Open', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${PRINTER}$`))
})

test('KAN-10026 a viewer watching a print has no Pause or Stop and Shift+P sends no pause', async ({ page, account }) => {
  const id = 'mockendpointboxwood367a'
  account.printers.push({
    id, name: 'Boxwood', model: 'M1', state: 'printing', online: true, last_seen: Math.floor(Date.now() / 1000),
    shared: true, role: 'viewer', share_id: 'share-boxwood', sharer: { account_id: 'acct-owner', display_name: 'Mara' }
  })
  await page.addInitScript(({ id, port }) => {
    localStorage.setItem('appInstances', JSON.stringify([{
      name: 'Boxwood', mdnsHost: 'muon-boxwood-367a.local', apiUrl: `http://localhost:${port}`,
      socketUrl: `ws://localhost:${port}/websocket`, endpointId: id, active: false
    }]))
  }, { id, port: MOCK_PORT })
  const printer = await usePrinter(page)
  printer.state.answers['printer.print.pause'] = 'ok'
  const httpPauses: string[] = []
  await page.route('**/printer/print/pause', route => {
    httpPauses.push(route.request().method())
    return route.fulfill({ json: { result: 'ok' }, headers: { 'access-control-allow-origin': '*' } })
  })

  await home(page)
  await more(page).click()
  await expect(page.getByTestId('card-menu-open')).toBeVisible()
  await expect(page.getByTestId('card-menu-pause')).toHaveCount(0)
  await expect(page.getByTestId('card-menu-stop')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByTestId('view-list').click()
  const card = page.getByTestId(`printing-now-cloud:${id}`)
  await expect(card.getByTestId('printing-now-open')).toBeVisible()
  await expect(card.getByTestId('printing-now-pause')).toHaveCount(0)
  await expect(card.getByTestId('printing-now-stop')).toHaveCount(0)

  // Keep the fixture's socket, but select its account entry for the app shortcut.
  await page.evaluate(async id => {
    const { cloudState } = await import(/* @vite-ignore */ '/src/services/muon-cloud/state.ts' as string)
    cloudState.activePrinterId = id
  }, id)
  await page.keyboard.press('Shift+P')

  await page.evaluate(async id => {
    const { cloudState } = await import(/* @vite-ignore */ '/src/services/muon-cloud/state.ts' as string)
    cloudState.printers.find((printer: { id: string }) => printer.id === id).role = 'operator'
  }, id)
  await page.keyboard.press('Shift+P')
  await expect.poll(() => printer.called('printer.print.pause')).toHaveLength(1)
  expect(httpPauses).toEqual([])
})

test('2.1 hover shows the ⋯ button', async ({ page }) => {
  await home(page)
  await expect(more(page)).toHaveCSS('opacity', phone(page) ? '1' : '0')
  if (!phone(page)) {
    await boxwood(page).hover()
    await expect(more(page)).toHaveCSS('opacity', '1')
  }
  await more(page).click()
  const menu = page.getByTestId('card-menu')
  await expect(menu).toBeVisible()
  await expect(menu.locator('.home-card-menu__label')).toHaveText([
    'Open', 'Pause', 'Stop print…', 'Share…', 'Rename', 'Move to bench…', 'Link printer', 'Details', 'Networking', 'Remove from Control'
  ])
  if (!phone(page)) {
    const elapsed = await page.evaluate(() => {
      const opened = performance.getEntriesByName('e05:card-menu-open').at(-1)!
      const visible = performance.getEntriesByName('e05:card-menu-visible').at(-1)!
      return visible.startTime - opened.startTime
    })
    expect(elapsed).toBeLessThan(100)
    test.info().annotations.push({ type: 'menu open', description: `${elapsed.toFixed(1)} ms` })
  }
  await page.getByTestId('card-menu-connection').click()
  const connection = page.getByTestId('card-connection-menu')
  await expect(connection.locator('.connection-row__name')).toHaveText([
    'Auto (recommended)', 'Local network', 'Muon3D Cloud', 'Bluetooth'
  ])
  await expect(connection.getByTestId('connection-submenu')).toBeVisible()
  await expect(connection).toContainText('System › Bluetooth on the printer')
  await expect(connection.getByRole('radio', { name: 'Use Auto' })).toHaveAttribute('aria-checked', 'true')
  await expect(connection.getByTestId('connection-badge-cloud')).toHaveText('Unavailable')
  await expect(page).toHaveURL(/\/$/)
  await expect(connection.getByTestId('connection-action-cloud')).toHaveText('Link')
  if (phone(page)) {
    await expect(menu).toHaveCount(0)
    await expect(connection).not.toHaveClass(/home-card-menu__flyout/)
  } else {
    await expect(menu).toBeVisible()
    await expect(connection).toHaveClass(/home-card-menu__flyout/)
    const [mainBox, connectionBox] = await Promise.all([menu.boundingBox(), connection.boundingBox()])
    expect(mainBox).not.toBeNull()
    expect(connectionBox).not.toBeNull()
    expect(
      connectionBox!.x >= mainBox!.x + mainBox!.width ||
      connectionBox!.x + connectionBox!.width <= mainBox!.x
    ).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('card-menu-connection')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(more(page)).toBeFocused()
})

test('2.1 timer pill has digits and the finish time', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 5, 15, 34))
  await home(page)
  const pill = boxwood(page).getByTestId('timer-pill')
  await expect(pill.getByTestId('timer-remaining')).toHaveText(/^\d+:\d{2}:\d{2}$/)
  await expect(pill).toContainText(/left · done \d{2}:\d{2}/)
  await expect(pill.locator('svg circle')).toHaveCount(0)
})

test('KAN-10451 the timer description is clipped but still describes the printer link', async ({ page }) => {
  // Idle prefetch of Settings pulls in account styles and can mask the first-paint bug.
  await page.route('**/src/views/Settings.vue*', route => route.abort())
  await home(page)
  const card = boxwood(page)
  await expect(card.getByTestId('timer-remaining')).toBeVisible()
  const description = /\d+ hours? \d+ minutes? left, finishes at/
  await expect(card.getByRole('link', { name: 'Open Boxwood' })).toHaveAccessibleDescription(description)
  const text = card.getByText(description)
  await expect(text).toHaveCSS('position', 'absolute')
  await expect(text).toHaveCSS('clip', 'rect(0px, 0px, 0px, 0px)')
})

test('KAN-10441 the card shows the active route in its tooltip', async ({ page }) => {
  await home(page)
  await waitForPrinterDiscovery(page)
  await expect(page.getByTestId('view-grid')).toHaveAttribute('aria-pressed', 'true')
  const route = boxwood(page).getByTestId('route-icon-lan')
  await expect(route).toHaveClass(/route-ic--in-use/)
  await expect(boxwood(page)).not.toContainText('Wi-Fi · this network')
  await expect(boxwood(page)).not.toContainText(connectedVia)
  await expect(boxwood(page).getByRole('tooltip')).toHaveCount(0)
  if (phone(page)) await route.tap()
  else await route.hover()
  const tooltip = boxwood(page).getByRole('tooltip')
  await expect(tooltip).toBeVisible()
  const bounds = (await tooltip.boundingBox())!
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await expect(tooltip).toContainText('Local network · in use')
  await expect(tooltip).toContainText('Direct on this network. Everything works: camera, uploads and every control.')
})

test.describe('Bluetooth-carried printer', () => {
  test.use({ signedIn: false })

  test('R-142 a Bluetooth session shows the Bluetooth icon, never cloud', async ({ page }) => {
    await useNearbyPrinters(page, PAIRED_BEFORE)
    // LAN discovery and Bluetooth are looking at the same printer.
    await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { result: {
        name: 'Boxwood', display: 'Boxwood', derived_name: 'boxwood', suffix: '367a',
        endpoint_id: PAIRED_BEFORE.id
      } }
    }))
    await page.addInitScript(({ port, endpointId }) => {
      localStorage.setItem('appInstances', JSON.stringify([{
        name: 'Boxwood',
        mdnsHost: 'muon-boxwood-367a.local',
        apiUrl: `http://localhost:${port}`,
        socketUrl: `ws://localhost:${port}/websocket`,
        endpointId,
        active: false
      }]))
    }, { port: MOCK_PORT, endpointId: PAIRED_BEFORE.id })
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await home(page)
    await expect(page.getByTestId('view-grid')).toHaveAttribute('aria-pressed', 'true')
    // Discover the paired device so the card offers a route preference. The one-time
    // Connect action leaves Auto free to use the same printer's LAN route.
    const nearbyId = await page.evaluate(async () => {
      const { lookNearby } = await import(/* @vite-ignore */ '/src/services/muon-ble/nearby.ts' as string)
      return (await lookNearby())?.endpointId
    })
    expect(nearbyId).toBe(PAIRED_BEFORE.id)
    await more(page).click()
    await page.getByTestId('card-menu-connection').click()
    await page.getByTestId('connection-prefer-ble').click()
    // The radio can carry traffic before opening the printer finishes navigating.
    await expect(page.getByTestId('overview-page')).toBeVisible()
    await expect.poll(() => page.evaluate(async id => {
      const { remoteRouteLabel } = await import(/* @vite-ignore */ '/src/services/muon-ble/link.ts' as string)
      return remoteRouteLabel(id)
    }, PAIRED_BEFORE.id)).toBe('Via Bluetooth')
    await page.evaluate(async () => {
      const { default: router } = await import(/* @vite-ignore */ '/src/router/index.ts' as string)
      await router.push('/')
    })
    await expect(page.getByTestId('view-grid')).toHaveAttribute('aria-pressed', 'true')
    const icon = boxwood(page).getByRole('button', { name: 'Bluetooth, connected' })
    await expect(icon).toHaveAttribute('data-tid', 'route-icon-ble')
    await expect(icon).toHaveClass(/route-ic--in-use/)
    await expect(boxwood(page)).not.toContainText('Bluetooth')
    await expect(boxwood(page)).not.toContainText(/\bCloud\b/)
    await expect(boxwood(page)).not.toContainText(connectedVia)
    await expect(boxwood(page).getByTestId('route-icon-cloud')).toHaveCount(0)
    if (phone(page)) await icon.tap()
    else await icon.hover()
    await expect(boxwood(page).getByRole('tooltip')).toContainText('Bluetooth · connected')
  })
})

test('2.1 keyboard', async ({ page }) => {
  await home(page)
  const link = boxwood(page).getByRole('link', { name: /Open Boxwood/ })
  await link.focus()
  await page.keyboard.press('Tab')
  await expect(boxwood(page).getByTestId('route-icon-lan')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(more(page)).toBeFocused()
  await link.press('Shift+F10')
  await expect(page.getByTestId('card-menu-open')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(more(page)).toBeFocused()
})

test('R-123/R-109 one still per theme, never stretched', async ({ page, account, baseURL }) => {
  const avatar = new URL('/e2e-sharer-photo.webp', baseURL).href
  const sharer = { account_id: 'mara', display_name: 'Mara', avatar_url: avatar }
  const photo = fileURLToPath(new URL('../../src/assets/m1/m1-card-empty-dark.webp', import.meta.url))
  let photoRequests = 0
  await page.route(avatar, async route => {
    await route.fulfill({ path: photo })
    photoRequests++
  })
  account.printers.push({
    id: 'shared-m1',
    name: 'Shared M1',
    model: 'M1',
    state: 'idle',
    shared: true,
    online: true,
    role: 'operator',
    sharer
  })
  const shared = cards(page).filter({ hasText: 'Shared M1' })
  for (const theme of ['light', 'dark'] as const) {
    await useAppearance(page, theme)
    await home(page)
    await expect(shared.getByTestId('shared-by')).toHaveText('from Mara')
    await expect.poll(() => photoRequests).toBeGreaterThan(0)
    for (const card of await cards(page).all()) {
      const image = card.locator('img')
      await expect(image).toHaveCount(1)
      await expect(image).toHaveAttribute('src', new RegExp(`m1-card-empty-${theme}\\.webp$`))
      await image.scrollIntoViewIfNeeded()
      await expect.poll(() => image.evaluate(img => Math.abs(img.naturalWidth / img.naturalHeight - 1.25))).toBeLessThanOrEqual(0.01)
      if (phone(page)) {
        await expect(image).toHaveCSS('object-fit', 'cover')
      } else {
        await expect.poll(() => image.evaluate(img => {
          const { width, height } = img.getBoundingClientRect()
          return Math.abs(width / height - 1.25)
        })).toBeLessThanOrEqual(0.01)
      }
    }
  }
})

test('2.18 no connection legend with a LAN printer and a cloud printer', async ({ page, account }) => {
  account.printers.push({
    id: 'relay-m1',
    name: 'Relay M1',
    model: 'M1',
    state: 'idle',
    shared: false,
    online: true,
    last_seen: Math.floor(Date.now() / 1000)
  })
  await home(page)
  await expect(page.getByTestId('connection-legend')).toHaveCount(0)
})

test('KAN-12453 a cloud card shown Offline leaves Online while a local printer stays', async ({ page, account }) => {
  account.printers.push({
    id: 'relay-m1', name: 'Relay M1', model: 'M1', state: 'idle', online: true, last_seen: Math.floor(Date.now() / 1000)
  })
  await home(page)
  const relay = cards(page).filter({ hasText: 'Relay M1' })
  await expect(relay).toBeVisible()
  // Keep the last successful cloud read in the directory across the network change.
  await page.evaluate(async () => {
    const { cloudState } = await import(/* @vite-ignore */ '/src/services/muon-cloud/state.ts' as string)
    cloudState.status = { ...cloudState.status, 'relay-m1': { reachable: true, state: 'idle', updatedAt: Date.now() } }
  })
  const online = page.getByTestId('strip-online')
  await expect(relay.getByTestId('card-state-pill')).toHaveText('Idle')
  await expect(online).toHaveText('2 online')
  await page.context().setOffline(true)
  await expect(relay.getByTestId('card-state-pill')).toHaveText('Offline')
  await expect(online).toHaveText('1 online')
  await online.click()
  await expect(relay).toHaveCount(0)
  await expect(boxwood(page)).toBeVisible()
})

test('KAN-10441 cloud cards omit route text while connecting and reconnecting', async ({ page, account }) => {
  const lastSeen = Math.floor(Date.now() / 1000)
  account.printers.push(
    { id: 'relay-m1', name: 'Relay M1', model: 'M1', state: 'idle', online: true, last_seen: lastSeen },
    { id: 'nearby-m1', name: 'Nearby M1', model: 'M1', state: 'idle', online: false, last_seen: lastSeen }
  )
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  await page.route(`${CONSOLE}/v1/links/nearby`, route => route.fulfill({
    headers,
    json: { printers: [{ printer_id: 'nearby-m1', name: 'Nearby M1', model: 'M1', linked: true }] }
  }))
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  await page.route(`${CONSOLE}/v1/printers/relay-m1/access`, async route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    await pending
    await route.fulfill({ status: 403, headers, json: { error: 'refused' } })
  })

  try {
    await home(page)
    const relay = cards(page).filter({ hasText: 'Relay M1' })
    await expect(relay.getByTestId('card-state-pill')).toHaveText('Connecting')
    await expect(relay.getByTestId('tile-connecting')).toBeVisible()
    await expect(relay).not.toContainText(connectedVia)
    await expect.poll(() => page.evaluate(async () => {
      const { discoveryState } = await import(/* @vite-ignore */ '/src/services/muon-cloud/discovery.ts' as string)
      return discoveryState.cloud.some((printer: { printerId: string }) => printer.printerId === 'nearby-m1')
    })).toBe(true)
    const nearby = cards(page).filter({ hasText: 'Nearby M1' })
    await expect(nearby.getByTestId('card-state-pill')).toHaveText('Reconnecting…')
    await expect(nearby.getByTestId('card-detail')).toHaveText('Reconnecting…')
    await expect(nearby).not.toContainText(connectedVia)
  } finally {
    release()
  }
})

test.describe('signed out', () => {
  test.use({ signedIn: false })

  test('J8 signed-out card Share opens the account-needed sheet for that printer', async ({ page }) => {
    await home(page)
    await more(page).click()
    await page.getByTestId('card-menu-share').click()
    await expect(page.getByTestId('account-needed-title')).toContainText('Sign in to share Boxwood')
    await expect(page).toHaveURL(/\/$/)
  })

  test('2.1 ghost card when signed out', async ({ page }) => {
    await home(page)
    const ghost = page.getByTestId('printer-ghost-card')
    await expect(ghost).toContainText('Printers on other networks appear when you sign in')
    await expect(ghost.getByRole('button', { name: 'Sign in' })).toBeVisible()
  })
})

test('2.1 signed in with a single route has no ghost or legend', async ({ page }) => {
  await home(page)
  await expect(page.getByTestId('printer-ghost-card')).toHaveCount(0)
  await expect(page.getByTestId('connection-legend')).toHaveCount(0)
})

test('2.1 console error keeps local printers', async ({ page }) => {
  await page.route(`${CONSOLE}/v1/printers`, route => route.fulfill({
    status: 503,
    headers: { 'access-control-allow-origin': '*' },
    json: { title: 'Unavailable', code: 'test_unavailable' }
  }))
  await home(page)
  const alert = page.getByRole('alert').filter({ hasText: "Couldn't load your cloud printers." })
  await expect(alert).toBeVisible()
  await expect(alert.getByText('test_unavailable')).toBeVisible()
})

test('2.1 retry keeps the error until the cloud printers actually reload', async ({ page }) => {
  let result = 'initial_error'
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route(`${CONSOLE}/v1/printers`, async route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const answer = result
    if (answer === 'reload_error') await held
    if (answer === 'success') {
      result = 'extra_request_error'
      return route.fulfill({
        headers,
        json: {
          printers: [{ id: 'retry-m1', name: 'Recovered M1', model: 'M1', state: 'offline', online: false, last_seen: 1 }]
        }
      })
    }
    return route.fulfill({ status: 503, headers, json: { title: 'Unavailable', code: answer } })
  })
  await home(page)
  const alert = page.getByRole('alert').filter({ hasText: "Couldn't load your cloud printers." })
  await expect(alert).toContainText('initial_error')
  result = 'reload_error'
  await alert.getByRole('link', { name: 'Try again' }).click()
  await expect(alert).toContainText('initial_error')
  release()
  await expect(alert).toContainText('reload_error')
  await expect(boxwood(page)).toBeVisible()
  result = 'success'
  await alert.getByRole('link', { name: 'Try again' }).click()
  await expect(cards(page).filter({ hasText: 'Recovered M1' })).toBeVisible()
  await expect(alert).toHaveCount(0)
})

test('2.1 a slow directory shows three visible skeleton cards', async ({ page }) => {
  await page.route('**/config.json', async route => {
    const response = await route.fetch()
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = []
    await route.fulfill({ response, json: config })
  })
  let release!: () => void
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route(`${CONSOLE}/v1/printers`, async route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    await held
    await route.fulfill({ headers, json: { printers: [] } })
  })
  await page.goto('/')
  const skeletons = page.locator('[aria-busy="true"] > .home-skeleton')
  try {
    await expect(skeletons).toHaveCount(3)
    for (const skeleton of await skeletons.all()) await expect(skeleton).toBeVisible()
  } finally {
    release()
  }
  await expect(skeletons).toHaveCount(0)
  await expect(page.getByTestId('printers-welcome')).toBeVisible()
})

test.describe('printer-served home', () => {
  test.use({ printerHosted: true, signedIn: false })

  test('2.1 keeps the old tiles', async ({ page }) => {
    await page.goto('/')
    await ready(page)
    await expect(page.locator('.hcard')).toHaveCount(0)
    await expect(page.getByTestId('printing-now')).toBeVisible()
    await expect(page.locator('[data-tid^="printer-tile-"]').filter({ hasText: 'Boxwood' })).toBeVisible()
  })
})

test.describe('themes', () => {
  test('KAN-10454 the printer card actions panel is opaque in both themes', async ({ page }) => {
    for (const theme of ['light', 'dark'] as const) {
      await useAppearance(page, theme)
      await home(page)
      await expect(page.locator(`.v-application.theme--${theme}`)).toBeVisible()
      await more(page).click()

      const menu = boxwood(page).getByRole('menu', { name: 'Boxwood actions' })
      await expect(menu).toBeVisible()
      await expect(menu).toHaveCSS('opacity', '1')
      await expect(menu).toHaveCSS('background-color', /^rgb\(/)
      await expect(menu).toHaveCSS('backdrop-filter', 'none')

      await menu.getByRole('menuitem', { name: 'Networking' }).click()
      const connection = boxwood(page).getByTestId('card-connection-menu')
      await expect(connection).toBeVisible()
      await expect(connection).toHaveCSS('background-color', /^rgb\(/)
      await expect(connection).toHaveCSS('backdrop-filter', 'none')
    }
  })

  test('light and dark', async ({ page }) => {
    const bg: Record<string, string> = {}
    for (const theme of ['light', 'dark'] as Theme[]) {
      await useAppearance(page, theme)
      await home(page)
      const application = page.locator('.v-application').first()
      await expect(application).toHaveClass(new RegExp(`theme--${theme}`))
      await expect(application).not.toHaveClass(new RegExp(`theme--${theme === 'light' ? 'dark' : 'light'}`))
      bg[theme] = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--m3d-bg').trim())
      expect(bg[theme]).not.toBe('')
      await more(page).click()
      await expect(page.getByTestId('card-menu')).toBeVisible()
      // Axe reads colours as drawn: wait for the menu's fade-in to finish, or the note is measured part-way through it.
      await expect(page.locator('.home-card-menu')).toHaveCSS('opacity', '1')
      await expectNoA11yViolations(page, { include: 'article.hcard' })
    }
    expect(bg.light).not.toBe(bg.dark)
  })
})

test.describe('Start a print', () => {
  test.use({ signedIn: false })

  test('on a saved printer that is not open opens its jobs page', async ({ page }) => {
    await page.addInitScript(port => {
      localStorage.setItem('appInstances', JSON.stringify([{
        name: 'Boxwood',
        mdnsHost: 'muon-boxwood-367a.local',
        apiUrl: `http://localhost:${port}`,
        socketUrl: `ws://localhost:${port}/websocket`,
        active: false
      }]))
    }, MOCK_PORT)
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await home(page)
    await more(page).click()
    const menu = page.getByTestId('card-menu')
    await expect(menu.locator('.home-card-menu__label')).toHaveText([
      'Open', 'Start a print…', 'Share…', 'Rename', 'Move to bench…', 'Link printer', 'Details', 'Networking', 'Remove from Control'
    ])
    for (const label of await menu.locator('.home-card-menu__label').all()) {
      await expect(label).toHaveCSS('font-size', '13px')
    }
    await menu.getByRole('menuitem', { name: 'Start a print…', exact: true }).click()
    await expect(page).toHaveURL(/\/boxwood-367a\/jobs$/)
  })

  test('on the printer that is already open goes to its jobs page', async ({ page }) => {
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await page.addInitScript(port => {
      localStorage.setItem('appInstances', JSON.stringify([{
        name: 'Boxwood',
        mdnsHost: 'muon-boxwood-367a.local',
        apiUrl: `http://localhost:${port}`,
        socketUrl: `ws://localhost:${port}/websocket`,
        active: true
      }]))
    }, MOCK_PORT)
    await page.goto('/')
    await ready(page)
    await goToAllPrinters(page)
    await expect(boxwood(page)).toBeVisible({ timeout: 30_000 })
    await more(page).click()
    await page.getByRole('menuitem', { name: /^Start a print/ }).click()
    await expect(page).toHaveURL(/\/boxwood-367a\/jobs$/)
  })
})

test('nearby locked printers offer a permission request and no way to connect, in Grid and List', async ({ page }) => {
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key' }
  const id = 'd4'.repeat(32)
  await page.route('**/v1/links/nearby', route => route.fulfill({
    headers,
    json: { printers: [
      { printer_id: id, name: 'Locked Studio', model: 'M1', linked: true, access: 'locked', local_addrs: [] },
      { printer_id: 'a7'.repeat(32), name: 'Open Workshop', model: 'M1', linked: false, access: 'open', local_addrs: ['192.168.1.8'] }
    ] }
  }))
  let requests = 0
  await page.route(`**/v1/printers/${id}/access-requests`, route => {
    if (route.request().method() === 'POST') requests++
    return route.fulfill({ headers, json: { status: 'pending', id: 'request1' } })
  })
  await home(page)
  const nearby = page.getByTestId('found')
  await expect(nearby).toContainText('Nearby, not saved')
  await expect(nearby).toContainText('Open Workshop')
  const locked = nearby.locator('article').filter({ hasText: 'Locked Studio' })
  // Request access, the emergency stop (KAN-12733), Details (KAN-12447) and whose link it is, which is off
  // (KAN-12457). Nothing that connects.
  await expect(locked.getByRole('button')).toHaveText(['Request access', 'STOP', 'Linked to another account', 'Details'])
  await expect(locked.getByRole('button', { name: 'Linked to another account' })).toBeDisabled()
  await locked.getByRole('button', { name: 'Request access' }).click()
  await expect(locked.getByTestId('access-status')).toContainText("We've asked the owner")
  await page.getByTestId('view-list').click()
  await expect(page.getByTestId('home-list').getByRole('row').filter({ hasText: 'Boxwood' })).toHaveCount(1)
  await expect(locked.getByTestId('check-access')).toBeEnabled()
  expect(requests).toBe(1)
})

test('KAN-12733 every card has a STOP that sends at once and says what came of it', async ({ page }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  printer.state.answers['printer.emergency_stop'] = 'ok'
  let http = 0
  await page.route('**/printer/emergency_stop', route => {
    if (route.request().method() === 'POST') http++
    return route.fulfill({ json: { result: 'ok' }, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } })
  })
  await home(page)
  const stop = boxwood(page).getByRole('button', { name: 'Emergency stop Boxwood' })
  await expect(stop).toBeEnabled()
  // The card's own menu opens below it and never covers it.
  await more(page).click()
  await expect(page.getByTestId('card-menu-open')).toBeVisible()
  await stop.click({ trial: true, timeout: 5000 })
  await page.keyboard.press('Escape')
  await stop.click()
  // The request went out, by the open socket or to the address, and the printer's word came back.
  await expect.poll(() => printer.called('printer.emergency_stop').length + http).toBeGreaterThan(0)
  await expect(page.getByTestId('stop-notice')).toContainText('Stopped Boxwood', { timeout: 5000 })
  // No question in between, and the page stays.
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/\/$/)
})

test('KAN-12733 the list view STOP keeps its red, white text and size', async ({ page }) => {
  await home(page)
  await page.getByTestId('view-list').click()
  // The last one is the row's: the Printing now card above has its own.
  const stop = page.getByRole('button', { name: 'Emergency stop Boxwood' }).last()
  await expect(stop).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(stop).toHaveCSS('font-size', '12px')
  await expect(stop).toHaveCSS('height', phone(page) ? '44px' : '32px')
})

test('KAN-12733 on a phone the list and offline rows keep the name and both buttons on screen', async ({ page, account }) => {
  test.skip(!phone(page), 'Phone widths')
  account.printers = [{ id: 'gone-printer', name: 'Gone M1', online: false, model: 'M1', state: 'offline', role: 'viewer' }] as typeof account.printers
  await home(page)
  await page.getByTestId('view-list').click()
  for (const width of [412, 360]) {
    await page.setViewportSize({ width, height: 844 })
    for (const name of ['Boxwood', 'Gone M1']) {
      await page.getByTestId('home-list').or(page.getByTestId('offline-list')).getByText(name, { exact: true }).scrollIntoViewIfNeeded()
      await expect(page.getByTestId('home-list').or(page.getByTestId('offline-list')).getByText(name, { exact: true })).toBeInViewport({ ratio: 1 })
      await expect(page.getByRole('button', { name: `Emergency stop ${name}` }).last()).toBeInViewport({ ratio: 1 })
      await expect(page.getByRole('button', { name: `Options for ${name}` }).last()).toBeInViewport({ ratio: 1 })
    }
  }
})
