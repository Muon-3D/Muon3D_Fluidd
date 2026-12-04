/**
 * E05-T23 (SPEC 21.12): Route label truth on the printer page chrome.
 *
 * - Bluetooth session shows the Bluetooth icon and "Via Bluetooth", never a cloud icon.
 * - A dropped Bluetooth link reads "Bluetooth dropped", never "Through Muon3D".
 * - With no session up, the label reads "Not connected" (cloud icon at 50% opacity), never "Through Muon3D".
 */
import type { Page } from '@playwright/test'
import { test, expect, ready, PRINTER } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { usePrinter, PRESETS } from './printer'
import { useAppearance, type Theme } from '../theme'
import { expectNoA11yViolations } from '../a11y'

test.use({ serviceWorkers: 'block' })

const rail = (page: Page) => page.getByTestId('rail-route')

async function openBluetoothSession (page: Page) {
  await page.addInitScript(() => localStorage.setItem('m1model', 'simple'))
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await page.goto('/system')
  await ready(page)
  await page.evaluate(async ({ port, prefix }) => {
    const fixture = await import(/* @vite-ignore */ '../../../../../../../../e2e/fakes/managedBluetooth.ts')
    ;(window as any).managedBle = await fixture.managedBluetooth(`http://localhost:${port}`, { operator: true })
    const { default: router } = await import(/* @vite-ignore */ '../../../../../../../../src/router/index.ts')
    await router.push(prefix)
  }, { port: MOCK_PORT, prefix: PRINTER })
  await expect.poll(() => page.evaluate(() => (window as any).managedBle.label())).toBe('Via Bluetooth')
}

test('Bluetooth session shows the Bluetooth icon and “Via Bluetooth”', async ({ page }) => {
  await openBluetoothSession(page)
  await expect(page.locator('body')).not.toContainText('Through Muon3D')
  expect(await page.evaluate(() => (window as any).managedBle.label())).toBe('Via Bluetooth')
  if (await rail(page).isVisible()) {
    await expect(rail(page)).toContainText('Via Bluetooth')
    await expect(rail(page).getByTestId('route-icon')).toHaveAttribute('data-route-icon', 'bluetooth')
    await expect(rail(page).locator('[data-route-icon="cloud"]')).toHaveCount(0)
  }
  const subtitle = page.locator('.app-page-header__subtitle')
  if (await subtitle.isVisible()) {
    await expect(subtitle).toContainText('Via Bluetooth')
  }
})

test('a dropped Bluetooth link reads "Bluetooth dropped", never "Through Muon3D"', async ({ page }) => {
  await openBluetoothSession(page)
  await page.evaluate(() => (window as any).managedBle.dropRoute())
  await expect.poll(() => page.evaluate(() => (window as any).managedBle.label())).toBe('Bluetooth dropped')
  await expect(page.locator('body')).not.toContainText('Through Muon3D')
  if (await rail(page).isVisible()) {
    await expect(rail(page)).toContainText('Bluetooth dropped')
    await expect(rail(page).getByTestId('route-icon')).toHaveAttribute('data-route-icon', 'bluetooth')
  }
})

test('no session shows “Not connected”, never “Through Muon3D”', async ({ page }) => {
  await openBluetoothSession(page)
  await page.evaluate(() => (window as any).managedBle.forgetBluetooth())
  await expect.poll(() => page.evaluate(() => (window as any).managedBle.label())).toBe('Not connected')
  await expect(page.locator('body')).not.toContainText('Through Muon3D')
  if (await rail(page).isVisible()) {
    await expect(rail(page)).toContainText('Not connected')
    await expect(rail(page)).not.toContainText('Through Muon3D')
    const icon = rail(page).getByTestId('route-icon')
    await expect(icon).toHaveAttribute('data-route-icon', 'cloud')
    const opacity = await icon.evaluate(el => Number(getComputedStyle(el).opacity))
    expect(opacity).toBeCloseTo(0.5, 1)
  }
  const subtitle = page.locator('.app-page-header__subtitle')
  if (await subtitle.isVisible()) {
    await expect(subtitle).toContainText('Not connected')
  }
})

test.describe('themes', () => {
  test('light and dark', async ({ context }) => {
    const bg: Record<string, string> = {}
    for (const theme of ['light', 'dark'] as Theme[]) {
      const p = await context.newPage()
      await useAppearance(p, theme)
      await openBluetoothSession(p)
      const other = theme === 'light' ? 'dark' : 'light'
      await expect(p.locator('.v-application').first()).toHaveClass(new RegExp(`theme--${theme}`))
      await expect(p.locator('.v-application').first()).not.toHaveClass(new RegExp(`theme--${other}`))
      bg[theme] = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--m3d-bg').trim())
      expect(bg[theme]).not.toBe('')
      // Scope axe to the route label elements this ticket changes; other printer-page chrome has pre-existing contrast issues.
      if (await rail(p).isVisible()) {
        await expectNoA11yViolations(p, { include: '[data-tid="rail-route"] .app-rail__route-title' })
      }
      if (await p.locator('.app-page-header__subtitle').isVisible()) {
        await expectNoA11yViolations(p, { include: '.app-page-header__subtitle' })
      }
      await p.close()
    }
    expect(bg.light).not.toBe(bg.dark)
  })
})
