/**
 * E05-T23 (SPEC 21.12): Route label truth on the printer page chrome.
 *
 * - Bluetooth session shows the Bluetooth icon and "Via Bluetooth", never a cloud icon.
 * - A dropped Bluetooth link reads "Bluetooth dropped", never "Through Muon3D".
 * - With no session up, the label reads "Not connected" (cloud icon greyed), never "Through Muon3D".
 */
import type { Page } from '@playwright/test'
import { test, expect, ready, PRINTER } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { usePrinter, PRESETS } from './printer'
import { useAppearance, type Theme } from '../theme'
import { expectNoA11yViolations } from '../a11y'

test.use({ serviceWorkers: 'block' })

const rail = (page: Page) => page.getByTestId('rail-route')
const subtitle = (page: Page) => page.locator('.app-page-header__subtitle')
const wifiPill = (page: Page) => page.getByTestId('wifi-route-pill')

async function openBluetoothSession (page: Page, phone: boolean) {
  await page.addInitScript(() => localStorage.setItem('m1model', 'simple'))
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.goto('/system')
  await ready(page)
  await page.evaluate(async ({ port, path }) => {
    const fixture = await import(/* @vite-ignore */ '../../../../../../../../e2e/fakes/managedBluetooth.ts')
    ;(window as any).managedBle = await fixture.managedBluetooth(`http://localhost:${port}`, { operator: true })
    const { default: router } = await import(/* @vite-ignore */ '../../../../../../../../src/router/index.ts')
    await router.push(path)
  }, { port: MOCK_PORT, path: phone ? `${PRINTER}/wifi` : PRINTER })
  await expect.poll(() => page.evaluate(() => (window as any).managedBle.label())).toBe('Via Bluetooth')
}

test('Bluetooth session shows the Bluetooth icon and “Via Bluetooth”', async ({ page }, testInfo) => {
  const phone = testInfo.project.name.includes('phone')
  await openBluetoothSession(page, phone)
  await expect(page.locator('body')).not.toContainText('Over the cloud')
  expect(await page.evaluate(() => (window as any).managedBle.label())).toBe('Via Bluetooth')
  if (phone) {
    // On phone, AppRail is not rendered and AppPageTitle suppresses its subtitle on overview;
    // the Wi-Fi page's route pill renders remoteRouteLabel unconditionally.
    await expect(wifiPill(page)).toHaveText('Via Bluetooth')
  } else {
    await expect(rail(page)).toContainText('Via Bluetooth')
    await expect(rail(page).getByTestId('route-icon')).toHaveAttribute('data-route-icon', 'bluetooth')
    await expect(rail(page).locator('[data-route-icon="cloud"]')).toHaveCount(0)
    // Remotely reached, the printer's Wi-Fi network is unknown: the rail shows nothing rather than guess (KAN-9221).
    await expect(page.getByTestId('rail-wifi')).toHaveCount(0)
    const icon = page.getByTestId('subtitle-route-icon')
    await expect(icon).toHaveAttribute('data-route-icon', 'bluetooth')
    await expect(subtitle(page)).not.toContainText('Via Bluetooth')
    await icon.hover()
    await expect(subtitle(page).getByRole('tooltip')).toHaveText('Via Bluetooth')
  }
})

test('a dropped Bluetooth link reads "Bluetooth dropped", never "Over the cloud"', async ({ page }, testInfo) => {
  const phone = testInfo.project.name.includes('phone')
  await openBluetoothSession(page, phone)
  await page.evaluate(async () => {
    const { ID } = await import(/* @vite-ignore */ '../../../../../../../../e2e/fakes/managedBluetooth.ts')
    const { cloudState } = await import(/* @vite-ignore */ '../../../../../../../../src/services/muon-cloud/state.ts')
    // The fixture opens its own Bluetooth transport without starting the cloud poller.
    const response = await (window as any).managedBle.query()
    if (response.ok) {
      cloudState.status = { ...cloudState.status, [ID]: { reachable: true, via: 'bluetooth', updatedAt: Date.now() } }
    }
  })
  await expect.poll(() => page.evaluate(async () => {
    const { ID } = await import(/* @vite-ignore */ '../../../../../../../../e2e/fakes/managedBluetooth.ts')
    const { cloudState } = await import(/* @vite-ignore */ '../../../../../../../../src/services/muon-cloud/state.ts')
    return cloudState.status[ID]?.reachable
  })).toBe(true)
  await page.evaluate(() => (window as any).managedBle.dropRoute())
  await expect.poll(() => page.evaluate(() => (window as any).managedBle.label())).toBe('Bluetooth dropped')
  await expect(page.locator('body')).not.toContainText('Over the cloud')
  if (phone) {
    await expect(wifiPill(page)).toHaveText('Bluetooth dropped')
  } else {
    await expect(rail(page)).toContainText('Bluetooth dropped')
    await expect(rail(page).getByTestId('route-icon')).toHaveAttribute('data-route-icon', 'bluetooth')
    await expect(subtitle(page)).not.toContainText('Bluetooth dropped')
    await page.getByTestId('subtitle-route-icon').hover()
    await expect(subtitle(page).getByRole('tooltip')).toHaveText('Bluetooth dropped')
  }
})

test('no session shows “Not connected”, never “Over the cloud”', async ({ page }, testInfo) => {
  const phone = testInfo.project.name.includes('phone')
  await openBluetoothSession(page, phone)
  await page.evaluate(() => (window as any).managedBle.forgetBluetooth())
  await expect.poll(() => page.evaluate(() => (window as any).managedBle.label())).toBe('Not connected')
  await expect(page.locator('body')).not.toContainText('Over the cloud')
  if (phone) {
    await expect(wifiPill(page)).toHaveText('Not connected')
  } else {
    await expect(rail(page)).toContainText('Not connected')
    await expect(rail(page)).not.toContainText('Over the cloud')
    const icon = rail(page).getByTestId('route-icon')
    await expect(icon).toHaveAttribute('data-route-icon', 'cloud')
    // Greyed, not faded: a faded green still reads as a connection (KAN-13413).
    await expect(icon).toHaveClass(/app-rail__route-icon--dim/)
    const grey = await icon.evaluate(el => {
      const probe = document.createElement('i')
      probe.style.color = 'var(--m3d-text-subtle, red)'
      el.parentElement!.appendChild(probe)
      const colour = getComputedStyle(probe).color
      probe.remove()
      return colour
    })
    await expect(icon).toHaveCSS('color', grey)
    await expect(subtitle(page)).not.toContainText('Not connected')
    await page.getByTestId('subtitle-route-icon').hover()
    await expect(subtitle(page).getByRole('tooltip')).toHaveText('Not connected')
  }
})

test('KAN-10441 the printer header shows the local route in its tooltip', async ({ page, open }, testInfo) => {
  const phone = testInfo.project.name.includes('phone')
  await usePrinter(page, PRESETS.idleHomed())
  await open('/')
  if (phone) {
    const header = page.locator('.app-header')
    await expect(header.getByRole('button', { name: 'Switch printer' })).toContainText('Boxwood')
    await expect(header).not.toContainText('Connected locally')
    await open('/wifi')
    await expect(wifiPill(page)).toHaveText('Connected locally')
    await expect(page.getByTestId('wifi-route-icon')).toHaveAttribute('data-route-icon', 'lan')
  } else {
    await expect(rail(page).getByTestId('route-icon')).toHaveAttribute('data-route-icon', 'lan')
    const icon = page.getByTestId('subtitle-route-icon')
    await expect(icon).toHaveAttribute('data-route-icon', 'lan')
    await expect(subtitle(page)).not.toContainText('Connected locally')
    await expect(subtitle(page).getByRole('tooltip')).toHaveCount(0)
    await icon.hover()
    const tooltip = subtitle(page).getByRole('tooltip')
    await expect(tooltip).toBeVisible()
    await expect(tooltip).toHaveText('Connected locally')
    // The mock printer is on "Workshop" (GET /wifi/current); the address that
    // used to sit under the route is in Networking information now.
    const wifi = page.getByTestId('rail-wifi')
    await expect(wifi).toHaveText('Workshop')
    await expect(wifi.locator('[data-wifi-icon="wifi"]')).toHaveCount(1)
    await expect(rail(page)).not.toContainText(`localhost:${MOCK_PORT}`)
  }
})

test.describe('themes', () => {
  test('light and dark', async ({ context }, testInfo) => {
    const phone = testInfo.project.name.includes('phone')
    const bg: Record<string, string> = {}
    for (const theme of ['light', 'dark'] as Theme[]) {
      const p = await context.newPage()
      await useAppearance(p, theme)
      await openBluetoothSession(p, phone)
      const other = theme === 'light' ? 'dark' : 'light'
      await expect(p.locator('.v-application').first()).toHaveClass(new RegExp(`theme--${theme}`))
      await expect(p.locator('.v-application').first()).not.toHaveClass(new RegExp(`theme--${other}`))
      bg[theme] = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--m3d-bg').trim())
      expect(bg[theme]).not.toBe('')
      // Scope axe to the route label elements this ticket changes; other printer-page chrome has pre-existing contrast issues.
      if (phone) {
        await expect(wifiPill(p)).toBeVisible()
        await expectNoA11yViolations(p, { include: '[data-tid="wifi-route-pill"]' })
      } else {
        await expect(rail(p)).toBeVisible()
        await expectNoA11yViolations(p, { include: '[data-tid="rail-route"] .app-rail__route-title' })
        await expectNoA11yViolations(p, { include: '.app-page-header__subtitle' })
      }
      await p.close()
    }
    expect(bg.light).not.toBe(bg.dark)
  })
})
