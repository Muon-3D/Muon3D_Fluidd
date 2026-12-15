import { test, expect } from '../fixtures'
import { usePrinter } from './printer'

test('General reads the panel floor and sends just the saved level', async ({ page, open }) => {
  await usePrinter(page)
  const writes: unknown[] = []
  await page.route('**/server/aux/display/brightness', route => {
    const writing = route.request().method() === 'POST'
    if (writing) writes.push(route.request().postDataJSON())
    return route.fulfill({ json: { result: { brightness: writing ? 30 : 70, floor_pct: 30 } } })
  })
  await open('/settings#general')
  const level = page.getByRole('slider', { name: 'Panel brightness' })
  await expect(level).toHaveValue('70')
  await level.press('Home')
  await expect(level).toHaveValue('30')
  expect(writes).toEqual([])
  await page.getByRole('button', { name: 'Save panel brightness' }).click()
  await expect(page.getByText('Saved at 30%.')).toBeVisible()
  expect(writes).toEqual([{ brightness: 30 }])
})

test('Wi-Fi collapses while off and Search again requests a fresh scan', async ({ page, open }) => {
  await usePrinter(page)
  const calls: string[] = []
  await page.route('**/wifi/device/{up,down}', route => {
    const status = route.request().url().split('/').pop()!
    calls.push(status)
    return route.fulfill({ json: { status } })
  })
  await open('/wifi')
  const toggle = page.getByTestId('wifi-toggle')
  await expect(page.getByTestId('wifi-connected-name')).toBeVisible()
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(page.getByTestId('wifi-networks')).toHaveCount(0)
  await expect(page.getByTestId('wifi-refresh')).toHaveCount(0)
  await toggle.click()
  await expect(page.getByTestId('wifi-networks')).toBeVisible()
  const search = page.getByRole('button', { name: 'Search again' })
  await expect(search).toBeEnabled()
  const scan = page.waitForRequest(r => r.url().includes('/wifi/scan') && new URL(r.url()).searchParams.get('force') === 'true')
  await search.click()
  await scan
  expect(calls).toEqual(['down', 'up'])
})

test('Connection opens for the active printer and Pair launches the chooser', async ({ page, open }) => {
  await usePrinter(page)
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'bluetooth', { value: {
      requestDevice: async () => {
        document.body.dataset.chooser = 'shown'
        throw new DOMException('Dismissed', 'NotFoundError')
      }
    } })
  })
  await open('/settings')
  await page.getByTestId('settings-connection').click()
  await expect(page.getByTestId('connection-badge-lan')).toHaveText('Active')
  await page.getByTestId('connection-action-ble').click()
  await expect(page.locator('body')).toHaveAttribute('data-chooser', 'shown')
  await expect(page.getByTestId('connection-action-ble')).toHaveText('Pair')
})
