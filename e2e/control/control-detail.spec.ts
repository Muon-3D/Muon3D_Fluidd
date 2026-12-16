import { test, expect, ready } from '../fixtures'
import { chooseTheme } from './choose-theme'
import { usePrinter, PRESETS } from './printer'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('m1model', 'simple'))
})

test('Position has one keyboard focus ring in dark and light Glass', async ({ page, open }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/')
  for (const mode of ['dark', 'light'] as const) {
    if (mode === 'light') {
      await page.goto('/account/appearance')
      await ready(page)
      await chooseTheme(page, mode)
      await open('/')
    }
    await expect(page.locator('.v-application').first()).toHaveClass(new RegExp('theme--' + mode))
    const value = page.locator('.po__val').first()
    await value.focus()
    await value.press('Enter')
    const input = page.locator('.po__input')
    await expect(input).toBeFocused()
    expect(await input.evaluate(el => el.matches(':focus-visible'))).toBe(true)
    await expect(input).toHaveCSS('outline-style', 'none')
    await expect(page.locator('.po__axis--edit')).toHaveCSS('box-shadow', /1\.5px.*inset|inset.*1\.5px/)
    await input.press('Escape')
  }
})

test('viewer loses Stop during a same-session relay handoff and when local access is revoked', async ({ page, open }) => {
  const printer = await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  let path = 'local'
  let enabled = true
  let checks = 0
  await page.route('**/muon-link/network/settings', route => {
    checks++
    return route.fulfill({ json: { current_path: path, viewer_estop_local: enabled } })
  })
  await open('/')
  const stop = page.locator('[data-tid="estop"]:visible').first()
  await expect(stop).toBeEnabled()
  await page.evaluate(async () => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    const { cloudState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'state.ts'].join('/'))
    const { IrohPrinter } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'iroh.ts'].join('/'))
    const id = 'a'.repeat(64)
    store.state.config.uiSettings.general.confirmOnEstop = true
    cloudState.printers = [{ id, role: 'viewer', name: 'Test' }]
    cloudState.activePrinterId = id
    new IrohPrinter({
      printerId: () => id,
      nextRouteEvent: () => new Promise(resolve => { (window as any).changeRoute = resolve })
    })
  })
  const confirm = page.getByRole('button', { name: 'Stop now' })
  await stop.click()
  await expect(confirm).toBeVisible()
  path = 'relay'
  await page.evaluate(() => (window as any).changeRoute({ type: 'using', path: 'cloud' }))
  await expect(stop).toHaveCount(0)
  await confirm.click()
  await expect(confirm).toBeHidden()
  path = 'local'
  await page.evaluate(() => (window as any).changeRoute({ type: 'using', path: 'lan' }))
  await stop.click()
  await expect(confirm).toBeVisible()
  const before = checks
  enabled = false
  await confirm.click()
  await expect(stop).toHaveCount(0)
  await expect.poll(() => checks).toBe(before + 1)
  expect(printer.called('printer.emergency_stop')).toEqual([])
  enabled = true
  await page.evaluate(() => (window as any).changeRoute({ type: 'using', path: 'lan' }))
  await stop.click()
  await confirm.click()
  await expect.poll(() => printer.called('printer.emergency_stop')).toHaveLength(1)
})

test('Overview restores each account’s printer layout without server settings', async ({ page, open }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/')
  const select = (id: string, online: boolean) => page.evaluate(async ({ id, online }) => {
    const { default: store } = await import(/* @vite-ignore */ ['', 'src', 'store', 'index.ts'].join('/'))
    const { cloudState } = await import(/* @vite-ignore */ ['', 'src', 'services', 'muon-cloud', 'state.ts'].join('/'))
    const layout = (tile: string) => ({ version: 2, savedAt: 1, tiles: [{ id: tile, span: 3, rows: 1 }], hidden: [] })
    store.state.config.uiSettings.overview.layouts = online
      ? { 'account-61': layout('position'), 'account-62': layout('bed') }
      : {}
    cloudState.account = { id, email: id + '@example.org' }
  }, { id, online })
  for (const online of [true, false]) {
    for (const id of ['a', 'b']) {
      await select(id, online)
      await expect(page.locator('[data-tile="position"]')).toHaveCount(id === 'a' ? 1 : 0)
      await expect(page.locator('[data-tile="bed"]')).toHaveCount(id === 'b' ? 1 : 0)
    }
  }
})
