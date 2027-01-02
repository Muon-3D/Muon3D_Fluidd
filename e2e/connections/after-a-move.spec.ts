/**
 * KAN-13917: the local way dropped just after Auto had moved to it, and for a long while the menu said nothing was
 * wrong. A drop is said at the next look, however soon after the move it comes.
 */
import type { Page, WebSocketRoute } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { reachOnLan, ROUTE_PRINTER, useAllRoutes } from '../fakes/routes'
import { MOCK_PORT } from '../ports'

test.use({ signedIn: true, serviceWorkers: 'block' })

const where = (page: Page) => page.evaluate(async () => {
  const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
  return m.where()
})

/**
 * Back to the printers page once the printer's page has arrived, by the address: a press on a menu while that page is
 * still arriving waits for an entry that has gone.
 */
async function backToPrinters (page: Page) {
  await expect(page).toHaveURL(/\/boxwood-367a$/, { timeout: 30_000 })
  await page.evaluate(() => {
    history.pushState(null, '', '/')
    dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.getByTestId('view-grid')).toBeVisible({ timeout: 30_000 })
}

async function openConnection (page: Page) {
  await page.getByTestId('view-grid').click()
  await page.getByRole('button', { name: `More actions for ${ROUTE_PRINTER.name}`, exact: true }).click()
  await page.getByTestId('card-menu-connection').click()
  await expect(page.getByTestId('connection-submenu')).toBeVisible()
}

async function dropAfterMove (page: Page, account: Parameters<typeof useAllRoutes>[1], retry?: (socket: WebSocketRoute) => void) {
  await useAllRoutes(page, account)
  await page.route(`http://localhost:${MOCK_PORT}/server/muon/identity`, route => route.fulfill({
    json: { name: 'Boxwood', display: ROUTE_PRINTER.name, endpoint_id: ROUTE_PRINTER.id, derived_name: 'boxwood', suffix: '367a' },
    headers: { 'access-control-allow-origin': '*' }
  }))
  // The local way drops the moment its connection has carried something: before Auto has looked at it again.
  let up = true
  let dropAtOnce = false
  let pageOpening = false
  let dropped = false
  await page.routeWebSocket(new RegExp(`:${MOCK_PORT}/websocket(?!.*e2e_route=)`), socket => {
    if (!up) return retry ? retry(socket) : socket.close()
    // The mock pushes status on every open socket, even after the page has asked for its token.
    const pageSocket = pageOpening
    const server = socket.connectToServer()
    server.onMessage(message => {
      if (!up) return
      socket.send(message)
      if (!dropAtOnce || !pageSocket) return
      up = false
      dropped = true
      socket.close()
    })
  })
  await page.route(new RegExp(`^http://localhost:${MOCK_PORT}/`), async route => {
    const url = new URL(route.request().url())
    // KAN-14567: the separate trial asks for no token. Drop the page's socket just after the move as before.
    if (dropAtOnce && !pageOpening && url.pathname === '/access/oneshot_token' && !url.searchParams.has('e2e_route')) {
      pageOpening = true
    }
    if (up || url.searchParams.has('e2e_route')) return route.fallback()
    // KAN-14549: each local retry asks for a token before opening its socket. Keep discovery down.
    if (retry && url.pathname === '/access/oneshot_token') return route.fallback()
    return route.abort('connectionrefused')
  })

  await page.goto('/')
  await ready(page)
  await page.getByTestId('view-list').click()
  await page.getByRole('button', { name: `Options for ${ROUTE_PRINTER.name}`, exact: true }).click()
  await page.locator('.v-list-item').getByText('Connect over the cloud', { exact: true }).click()
  await expect.poll(() => where(page), { timeout: 30_000 }).toMatchObject({ socketOpen: true, mode: 'cloud' })
  await backToPrinters(page)
  const canTrial = await page.evaluate(async () => {
    const local = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'auto-local.ts'].join('/'))
    return local.canTrialLanBesideLive() as boolean
  })
  if (!retry && canTrial) await reachOnLan(page)
  await page.evaluate(async () => {
    const m = await import(/* @vite-ignore */ ['', 'e2e', 'fakes', 'routeActions.ts'].join('/'))
    await m.hearNearby()
  })
  await openConnection(page)
  dropAtOnce = true
  await page.getByTestId('connection-prefer-auto').click()
  // KAN-14549: let Auto make the move. While the cloud is still loading the click itself can open a visible LAN.
  // KAN-14566: observe the deliberate upgrade and the return dial in the page.
  // Other engines lose the relay on purpose below.
  const probe = retry && canTrial && await page.evaluateHandle(async id => {
    const choice = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'route-choice.ts'].join('/'))
    const opens = await import(/* @vite-ignore */ ['', 'src', 'services', 'printer-pages', 'generation.ts'].join('/'))
    const before = choice.relayLostAt(id)
    const countdowns: boolean[] = []
    const off = opens.onOpenStarted(() => { countdowns.push(choice.autoRetry.current !== null) })
    return () => {
      off()
      return { countdowns, relayUnchanged: choice.relayLostAt(id) === before, retryCleared: choice.autoRetry.current === null }
    }
  }, ROUTE_PRINTER.id)
  if (!canTrial) {
    // Auto must have seen the live relay before it can notice the loss.
    await expect.poll(() => where(page)).toMatchObject({ mode: 'auto', socketOpen: true, activeCloud: ROUTE_PRINTER.id })
    await page.waitForFunction(id => {
      const find = (vm: any): any => vm.$options.name === 'BluetoothFallbackBanner' ? vm : vm.$children.map(find).find(Boolean)
      const live = find((document.querySelector('.v-application') as any).__vue__.$root)?.lastLive
      return live?.id === id && live.route === 'cloud'
    }, ROUTE_PRINTER.id)
    const before = await page.evaluate(async id => {
      const choice = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'route-choice.ts'].join('/'))
      const lost = choice.relayLostAt(id)
      ;(window as any).__e2eRoute.cloud(false)
      return lost
    }, ROUTE_PRINTER.id)
    await expect.poll(() => where(page)).toMatchObject({ mode: 'auto', socketOpen: false })
    // The local reply must be newer than the loss that Auto recorded.
    await expect.poll(() => page.evaluate(async ({ id, before }) => {
      const choice = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'route-choice.ts'].join('/'))
      return choice.relayLostAt(id) !== before && choice.autoRetry.current
    }, { id: ROUTE_PRINTER.id, before })).toMatchObject({ id: ROUTE_PRINTER.id, route: 'cloud' })
    await reachOnLan(page)
    await page.evaluate(async () => {
      const discovery = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'discovery.ts'].join('/'))
      const lan = discovery.discoveryState.found[0]
      lan.health = await discovery.printerHealth(lan.apiUrl)
    })
  } else if (retry) await reachOnLan(page)
  await expect.poll(() => dropped, { timeout: 45_000 }).toBe(true)
  if (!canTrial && !retry) await page.evaluate(() => (window as any).__e2eRoute.cloud(true))
  await reachOnLan(page, false)
  return probe
}

test('KAN-13917: a drop just after Auto moves to the local network is said at once', async ({ page, account }) => {
  await dropAfterMove(page, account)
  // The press on Auto also goes to the printer's page.
  await backToPrinters(page)
  await openConnection(page)

  // Said, or already acted on: on a slow computer Auto has moved on by the time the menu is open, and says that instead.
  // What must never be is the menu calling the dropped way Active and showing nothing.
  await expect.poll(async () => await page.getByTestId('lost-connection-text').count() > 0 ||
    (await page.getByTestId('connection-badge-cloud').innerText()).trim() === 'Active', { timeout: 5_000 }).toBe(true)
  await expect(page.getByTestId('connection-badge-lan')).not.toHaveText('Active')
})

test('KAN-14549: Auto reaches the cloud when the local socket keeps opening and dropping', async ({ page, account }) => {
  let retries = 0
  const probe = await dropAfterMove(page, account, socket => {
    // The first request proves the browser saw an open. Let the client schedule its own next try.
    let opened = false
    socket.onMessage(async () => {
      if (opened) return
      opened = true
      await socket.close()
      retries++
    })
  })
  await expect.poll(() => retries).toBeGreaterThan(1)
  if (!probe) {
    // Only bring the relay back after the local retries. Auto also needs a fresh list and the end of its hold.
    await page.evaluate(() => (window as any).__e2eRoute.cloud(true))
    await expect.poll(() => page.evaluate(async id => {
      const choice = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'route-choice.ts'].join('/'))
      const { cloudState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'state.ts'].join('/'))
      return choice.relayTrusted(choice.relayLostAt(id), cloudState.printersAsOf, Date.now())
    }, ROUTE_PRINTER.id), { timeout: 35_000 }).toBe(true)
  }
  await expect.poll(() => where(page), { timeout: 20_000 }).toMatchObject({
    mode: 'auto', activeCloud: ROUTE_PRINTER.id, socketOpen: true, carrying: false
  })
  if (probe) {
    const observed = await probe.evaluate(read => read())
    expect(observed.relayUnchanged).toBe(true)
    expect(observed.countdowns.length).toBeGreaterThanOrEqual(2)
    expect(observed.countdowns).not.toContain(true)
    expect(observed.retryCleared).toBe(true)
  }
})
