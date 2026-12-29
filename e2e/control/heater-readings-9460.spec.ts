import { test, expect, goToAllPrinters, ready } from '../fixtures'
import { PRESETS, usePrinter } from './printer'

for (const width of [390, 1280]) {
  test(`retained Moonraker heat has only a time and old values at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    let shutdown!: () => void
    await page.route('**/server/webcams/list', route => route.fulfill({ json: { result: { webcams: [] } } }))
    // Only the direct adapter's standard port. The fixture printer has its own port.
    await page.routeWebSocket(url => !url.port && url.pathname === '/websocket', socket => {
      socket.onMessage(data => {
        const { method, id } = JSON.parse(String(data))
        if (method !== 'printer.objects.subscribe') return
        const status = { extruder: { temperature: 75, target: 0 }, heater_bed: { temperature: 21, target: 0 } }
        shutdown = () => socket.send(JSON.stringify({ method: 'notify_klippy_shutdown' }))
        socket.send(JSON.stringify({ id, result: { status } }))
      })
    })
    await page.goto('/')
    await ready(page)
    await page.evaluate(async () => {
      const live = await import(/* @vite-ignore */ '/src/services/foreign-printers/live.ts' as string)
      const registry = await import(/* @vite-ignore */ '/src/services/foreign-printers/registry.ts' as string)
      await live.loadForeign()
      registry.mergeForeignRecords([{
        id: 'probe',
        kind: 'moonraker',
        host: location.hostname,
        name: 'Probe',
        via: 'direct',
        formFactor: 'open-frame',
        credentialsRef: null,
        addedAt: 0
      }])
      await live.connectLate()
    })
    const row = page.getByTestId('other-list').getByRole('link', { name: /Probe/ })
    await expect(row.locator('.heater-line')).toHaveText(['Nozzle 75° Cooling', 'Bed 21° Off'])
    await row.click()
    const lines = page.locator('.foreign-temps span')
    await expect(lines).toHaveText(['Nozzle 75° Cooling', 'Bed 21° Off'])
    shutdown()
    await expect(lines).toHaveText([/^\s*Nozzle Old 75° · \d\d:\d\d:\d\d\s*$/, /^\s*Bed Old 21° · \d\d:\d\d:\d\d\s*$/])
    const old = await lines.allInnerTexts()
    await goToAllPrinters(page)
    await expect(row.locator('.heater-line')).toHaveText(old)
    await expect(row).toHaveAccessibleName(/Nozzle Old 75° · .*Bed Old 21° · /)
    expect(await row.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  })

  test(`an M1 with no plate stays neutral at ${width}px`, async ({ page, open }) => {
    await page.setViewportSize({ width, height: 900 })
    const idle = PRESETS.idleHomed()
    const printer = await usePrinter(page, {
      ...idle, m1_machine: { conditions: { plate: 'present' } }, heater_bed: { temperature: 25, target: 0 }
    }, { ticks: false })
    await open('/')
    const tile = page.locator('[data-tile="bed"].ht')
    const label = tile.getByTestId('tile-state')
    await expect(label).toHaveText('Off')
    printer.report({ m1_machine: { conditions: { plate: 'absent' } }, heater_bed: { temperature: -25, target: 0 } })
    await expect(label).toHaveText('No plate')
    await expect(label).toBeVisible()
    await expect(tile.getByTestId('tile-door')).toHaveAccessibleDescription('No plate')
    await expect(tile).not.toHaveClass(/ht--disconnected/)
    await expect(tile.getByTestId('heater-value')).toHaveText('—')
    expect(await tile.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await open('/maintenance')
    const row = page.getByTestId('health-heaters')
    await expect(row).toContainText('Bed No plate')
    await expect(row.getByText('OK', { exact: true })).toBeVisible()
    expect(printer.gcode).toEqual([])
  })
}
