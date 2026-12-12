import { fileURLToPath } from 'node:url'
import type { Page } from '@playwright/test'
import { test, expect, ready, goToAllPrinters, PRINTER } from '../fixtures'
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

async function home (page: Page) {
  await page.goto('/')
  await ready(page)
  await expect(boxwood(page)).toBeVisible({ timeout: 30_000 })
}

test('2.1 a click anywhere opens the printer', async ({ page }) => {
  for (const area of ['.hcard__media', '.hcard__meta']) {
    await home(page)
    await boxwood(page).locator(area).click({ position: { x: 24, y: 20 }, force: true })
    await expect(page).toHaveURL(new RegExp(PRINTER))
  }
})

test('2.1 cards have no Open or Start buttons', async ({ page }) => {
  await home(page)
  await expect(cards(page).getByRole('button', { name: /^(Open|Start|Pause)$/ })).toHaveCount(0)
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
  await expect(menu.getByRole('menuitem')).toHaveText([
    /Open/, /Pause/, /Share…/, /Rename/, /Move to bench…/, /Link to my account/, /Connect locally/, /Connect over Bluetooth/, /Show on network/, /Connection/, /Remove from Control/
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

test('2.1 route icons say how Control reaches it', async ({ page }) => {
  await home(page)
  await expect(page.getByTestId('view-grid')).toHaveAttribute('aria-pressed', 'true')
  const route = boxwood(page).getByTestId('route-icon-lan')
  await expect(route).toHaveClass(/route-ic--in-use/)
  await expect(boxwood(page)).toContainText('Wi-Fi · this network')
  if (phone(page)) await route.tap()
  else await route.hover()
  await expect(page.getByRole('tooltip').filter({ hasText: 'Direct on this network. Everything works: camera, uploads and every control.' })).toBeVisible()
})

test.describe('Bluetooth-carried printer', () => {
  test.use({ signedIn: false })

  test('R-142 a Bluetooth session shows the Bluetooth icon, never cloud', async ({ page }) => {
    await useNearbyPrinters(page, PAIRED_BEFORE)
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
    await more(page).click()
    await page.getByRole('menuitem', { name: 'Connect over Bluetooth', exact: true }).click()
    await expect.poll(() => page.evaluate(async id => {
      const { remoteRouteLabel } = await import(/* @vite-ignore */ '/src/services/muon-ble/link.ts' as string)
      return remoteRouteLabel(id)
    }, PAIRED_BEFORE.id)).toBe('Via Bluetooth')
    await page.evaluate(async () => {
      const { default: router } = await import(/* @vite-ignore */ '/src/router/index.ts' as string)
      if (router.currentRoute.path !== '/') await router.push('/')
    })
    await expect(page.getByTestId('view-grid')).toHaveAttribute('aria-pressed', 'true')
    const icon = boxwood(page).getByRole('button', { name: 'Bluetooth, connected' })
    await expect(icon).toHaveAttribute('data-tid', 'route-icon-ble')
    await expect(icon).toHaveClass(/route-ic--in-use/)
    await expect(boxwood(page)).toContainText('Bluetooth')
    await expect(boxwood(page)).not.toContainText(/\bCloud\b|through Muon3D/)
    await expect(boxwood(page).getByTestId('route-icon-cloud')).toHaveCount(0)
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
      await expect.poll(() => image.evaluate(img => {
        const { width, height } = img.getBoundingClientRect()
        return Math.abs(width / height - 1.25)
      })).toBeLessThanOrEqual(0.01)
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

test.describe('signed out', () => {
  test.use({ signedIn: false })

  test('2.1 ghost card when signed out', async ({ page }) => {
    await home(page)
    const ghost = page.getByTestId('printer-ghost-card')
    await expect(ghost).toContainText('Printers on other networks appear when you sign in')
    const signIn = ghost.getByTestId('sign-in')
    await expect(signIn).toBeVisible()
    await expect(signIn).toHaveText('Sign in')

    // Storyboard 2.1: the ghost is last in its grid, right of the saved printer
    // cards on the same row when there is room (stacked below them on a phone,
    // one column), and the same size as a printer card: 292x334 at the frame's
    // 1280 width, its neighbour card's height in the app's 310px card row here.
    const geometry = await page.evaluate(() => {
      const el = document.querySelector('[data-tid="printer-ghost-card"]')!
      const grid = el.closest('.printers__grid')!
      const box = (node: Element) => {
        const r = node.getBoundingClientRect()
        return { x: r.x, y: r.y, width: r.width, height: r.height }
      }
      return {
        ghost: box(el),
        cards: [...grid.querySelectorAll('article[data-tid^="printer-tile-"]')].map(box),
        lastInGrid: grid.lastElementChild === el
      }
    })
    expect(geometry.cards.length).toBeGreaterThan(0)
    expect(geometry.lastInGrid).toBe(true)
    const card = geometry.cards[geometry.cards.length - 1]
    expect(Math.abs(geometry.ghost.width - card.width)).toBeLessThanOrEqual(2)
    expect(Math.abs(geometry.ghost.height - card.height)).toBeLessThanOrEqual(2)
    if (phone(page)) {
      expect(Math.abs(geometry.ghost.x - card.x)).toBeLessThanOrEqual(2)
      expect(geometry.ghost.y).toBeGreaterThan(card.y + card.height - 2)
    } else {
      expect(Math.abs(geometry.ghost.y - card.y)).toBeLessThanOrEqual(2)
      expect(Math.abs(geometry.ghost.x - (card.x + card.width) - 16)).toBeLessThanOrEqual(2)
    }

    // Sign in is a text link (storyboard 2.1 `.kl.ksmall`): 12.5px/500, an
    // 18px-high line, in the accent text colour, with no button chrome.
    await expect(signIn).toHaveCSS('font-size', '12.5px')
    await expect(signIn).toHaveCSS('font-weight', '500')
    await expect(signIn).toHaveCSS('line-height', '18px')
    await expect(signIn).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(signIn).toHaveCSS('border-top-width', '0px')
    const signInBox = await signIn.boundingBox()
    expect(signInBox).not.toBeNull()
    expect(Math.abs(signInBox!.height - 18)).toBeLessThanOrEqual(2)
    const colours = await signIn.evaluate(el => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--m3d-accent-text)'
      document.body.append(probe)
      const accent = getComputedStyle(probe).color
      probe.remove()
      return { link: getComputedStyle(el).color, accent }
    })
    expect(colours.link).toBe(colours.accent)
  })

  test('2.1 ghost Sign in opens the sign-in dialog, from the keyboard too', async ({ page }) => {
    await home(page)
    const signIn = page.getByTestId('printer-ghost-card').getByTestId('sign-in')
    await signIn.focus()
    await expect(signIn).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toBeVisible()
    await home(page)
    await signIn.click()
    await expect(page.getByRole('dialog')).toBeVisible()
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
      await expect(page.getByTestId('card-menu')).toHaveCSS('opacity', '1')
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
    await page.getByRole('menuitem', { name: /^Start a print/ }).click()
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
