import { expect, ready, test } from '../fixtures'
import { PRESETS, usePrinter } from './printer'

test('a steady reading stays live across a heartbeat and ages after silence', async ({ page }) => {
  await page.clock.install()
  let heartbeat!: () => void
  let replies = 0
  await page.routeWebSocket(url => url.port === '9999', socket => {
    heartbeat = () => socket.send(JSON.stringify({ ModeCode: 'heart_beat' }))
    socket.onMessage(data => {
      if (data === 'ok') {
        replies++
      } else if (JSON.parse(String(data)).method === 'get') {
        socket.send(JSON.stringify({ nozzleTemp: 23, targetNozzleTemp: 0 }))
      }
    })
  })
  await page.goto('/')
  await ready(page)
  await page.evaluate(async () => {
    const live = await import(/* @vite-ignore */ '/src/services/foreign-printers/live.ts' as string)
    const registry = await import(/* @vite-ignore */ '/src/services/foreign-printers/registry.ts' as string)
    await live.loadForeign()
    registry.mergeForeignRecords([{
      id: 'steady', kind: 'creality', host: location.hostname, name: 'Steady',
      via: 'direct', formFactor: 'open-frame', credentialsRef: null, addedAt: 0
    }])
    await live.connectLate()
  })
  const line = page.getByTestId('other-list').getByRole('link', { name: /Steady/ }).locator('.heater-line')
  await expect(line).toHaveText('Nozzle 23° Off')
  await page.clock.fastForward(12000)
  heartbeat()
  await expect.poll(() => replies).toBe(1)
  await page.clock.fastForward(12000)
  await expect(line).toHaveText('Nozzle 23° Off')
  await page.clock.fastForward(9000)
  await expect(line).toContainText('Nozzle Old 23°')
  heartbeat()
  await expect(line).toHaveText('Nozzle 23° Off')
})

test('the tile and shutdown question both show cooling at exactly 50 °C', async ({ page, open }) => {
  const printer = await usePrinter(page, {
    ...PRESETS.idleHomed(), extruder: { temperature: 50, target: 0 }, heater_bed: { temperature: 23, target: 0 }
  }, { ticks: false })
  await open('/')
  await expect(page.locator('[data-tile="hotend"].ht').getByTestId('tile-state')).toHaveText('Cooling')
  await open('/system')
  await page.getByTestId('system-shutdown').click()
  const question = page.getByRole('dialog', { name: /Shut down .*\?/ })
  await expect(question).toContainText('50° Cooling')
  await expect(question).not.toContainText('safe to shut down')
  await question.getByTestId('confirm-cancel').click()
  expect(printer.calls.filter(call => call.method === 'machine.shutdown')).toEqual([])
})
