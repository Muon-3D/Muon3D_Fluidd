import type { Page } from '@playwright/test'
import { test, expect, ready, PRINTER } from '../fixtures'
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

const cards = (page: Page) => page.locator('article[data-tid^="home-card-"]')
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
    /Open/, /Pause/, /Share…/, /Rename/, /Move to bench…/, /Show on network/, /Connection/, /Remove from Control/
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
        name: 'Boxwood', mdnsHost: 'muon-boxwood-367a.local', apiUrl: `http://localhost:${port}`,
        socketUrl: `ws://localhost:${port}/websocket`, endpointId, active: false
      }]))
    }, { port: MOCK_PORT, endpointId: PAIRED_BEFORE.id })
    await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
    await home(page)
    await page.getByTestId('view-list').click()
    await page.getByRole('button', { name: 'Options for Boxwood', exact: true }).click()
    await page.locator('.v-menu__content.menuable__content__active').getByText('Connect over Bluetooth', { exact: true }).click()
    await expect.poll(() => page.evaluate(async id => {
      const { remoteRouteLabel } = await import(/* @vite-ignore */ '/src/services/muon-ble/link.ts' as string)
      return remoteRouteLabel(id)
    }, PAIRED_BEFORE.id)).toBe('Via Bluetooth')
    await page.evaluate(async () => {
      const { default: router } = await import(/* @vite-ignore */ '/src/router/index.ts' as string)
      if (router.currentRoute.path !== '/') await router.push('/')
    })
    await page.getByTestId('view-grid').click()
    const icon = page.getByRole('button', { name: 'Bluetooth, connected' })
    await expect(icon).toHaveClass(/route-ic--in-use/)
    await expect(cards(page).filter({ has: icon })).not.toContainText(/\bCloud\b|through Muon3D/)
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

test('R-123/R-109 one still per theme, never stretched', async ({ page }) => {
  for (const theme of ['light', 'dark'] as const) {
    await useAppearance(page, theme)
    await home(page)
    for (const card of await cards(page).all()) {
      const image = card.locator('img')
      await expect(image).toHaveCount(1)
      await expect(image).toHaveAttribute('src', new RegExp(`-${theme}`))
      await image.scrollIntoViewIfNeeded()
      await expect.poll(() => image.evaluate(img => img.naturalWidth / img.naturalHeight)).toBeCloseTo(1.25, 2)
      expect(await image.evaluate(img => img.clientWidth / img.clientHeight)).toBeCloseTo(1.25, 2)
    }
  }
})

test('2.18 legend lists the kinds on the page', async ({ page, account }) => {
  account.printers.push({
    id: 'relay-m1', name: 'Relay M1', model: 'M1', state: 'idle', shared: false, online: true,
    last_seen: Math.floor(Date.now() / 1000)
  })
  await home(page)
  const legend = page.getByTestId('connection-legend')
  if (phone(page)) await expect(legend).toBeHidden()
  else await expect(legend).toBeVisible()
  const items = legend.getByRole('listitem', { includeHidden: true })
  await expect(items).toHaveCount(2)
  await expect(items.nth(0)).toContainText('Wi-Fi · this network')
  await expect(items.nth(0)).toContainText('Direct on this network. Everything works: camera, uploads and every control.')
  await expect(items.nth(1)).toContainText('Cloud')
  await expect(items.nth(1)).toContainText('Remote, through the MUON3D relay; needs sign-in. Everything works; the camera runs at a lower frame rate.')
  await expect(items.locator('svg')).toHaveCount(2)
  await expect(legend.locator('[data-tid^="connection-badge"]')).toHaveCount(0)
})

test.describe('signed out', () => {
  test.use({ signedIn: false })

  test('2.1 ghost card when signed out', async ({ page }) => {
    await home(page)
    const ghost = page.getByTestId('ghost-card')
    await expect(ghost).toContainText('Printers on other networks appear when you sign in')
    await expect(ghost.getByRole('link', { name: 'Sign in' })).toBeVisible()
  })
})

test('2.1 signed in with a single route has no ghost or legend', async ({ page }) => {
  await home(page)
  await expect(page.getByTestId('ghost-card')).toHaveCount(0)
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

test.describe('printer-served home', () => {
  test.use({ printerHosted: true, signedIn: false })

  test('2.1 keeps the old tiles', async ({ page }) => {
    await page.goto('/')
    await ready(page)
    await expect(cards(page)).toHaveCount(0)
    await expect(page.getByTestId('printing-now')).toBeVisible()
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
      await expectNoA11yViolations(page, { include: 'article.hcard' })
    }
    expect(bg.light).not.toBe(bg.dark)
  })
})
