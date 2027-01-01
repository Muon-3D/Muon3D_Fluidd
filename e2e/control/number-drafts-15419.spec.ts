import { test, expect } from '../fixtures'
import { PRESETS, usePrinter } from './printer'
import { stopOnTop } from './stop-press'

const idle = () => ({
  ...PRESETS.idleHomed({ position: [64, 84, 10] }),
  extruder: { temperature: 204, target: 210 },
  heater_bed: { temperature: 60, target: 60 }
})

test('Position keeps X and Y separate and sends only the checked axis', async ({ page, open }) => {
  const printer = await usePrinter(page, idle(), { ticks: false, database: true })
  await open('/')
  await page.getByTestId('axis-edit-x').click()
  const x = page.getByTestId('axis-input-x')
  await x.fill('1')
  await page.getByTestId('axis-edit-y').click()
  const y = page.getByTestId('axis-input-y')
  await y.fill('92')
  await expect(y).toBeFocused()
  await expect(x).toHaveValue('1')
  await expect(page.getByTestId('number-actions')).toContainText('Y now 84.0 mm')
  await y.press('Tab')
  const tick = page.getByTestId('number-send')
  await expect(tick).toBeFocused()
  await expect(page.getByTestId('number-actions')).toContainText('not sent')
  await page.keyboard.press('Tab')
  await expect(page.getByTestId('number-discard')).toBeFocused()
  expect(printer.gcode).toEqual([])
  await tick.dblclick()
  await expect.poll(() => printer.moves()).toEqual([expect.stringMatching(/^G1 Y92 /)])
  await expect(x).toHaveValue('1')
  await x.press('Escape')
  await expect(page.getByTestId('axis-edit-x')).toContainText('64.0')
  expect(printer.gcode).toHaveLength(1)
})

for (const path of ['/', '/control']) {
  test(`Bed on ${path} follows reports and discards with × or a print state change`, async ({ page, open }) => {
    const printer = await usePrinter(page, idle(), { ticks: false, database: true })
    await open(path)
    const root = path === '/' ? page.locator('[data-tile="bed"]') : page.getByTestId('control-heat')
    const field = root.getByRole('textbox', { name: 'Bed target' })
    await field.fill('65')
    await field.blur()
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    const bubble = page.getByTestId('number-actions')
    await expect(bubble).toContainText('not sent')
    printer.report({ heater_bed: { temperature: 59, target: 62 } })
    await expect(bubble).toContainText('Target 62 °C')
    await expect(field).toHaveValue('65')
    await page.getByTestId('number-discard').click()
    await expect(field).toHaveValue('62')
    await field.fill('67')
    printer.report({ print_stats: { state: 'printing', filename: 'part.gcode' } })
    await expect(bubble).toHaveCount(0)
    expect(printer.gcode).toEqual([])
  })
}

test('Control keeps the tick and step buttons reachable with a narrow keyboard viewport', async ({ page, open }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  const printer = await usePrinter(page, idle(), { ticks: false, database: true })
  await open('/control')
  const heat = page.getByTestId('control-heat')
  const field = heat.getByRole('textbox', { name: 'Bed target' })
  await field.fill('65')
  await page.evaluate(() => {
    const view = window.visualViewport!
    Object.defineProperty(view, 'height', { configurable: true, value: 340 })
    view.dispatchEvent(new Event('resize'))
  })
  await expect(field).toBeFocused()
  const bubble = page.getByTestId('number-actions')
  await expect(bubble).toBeVisible()
  await expect.poll(() => bubble.evaluate(el => {
    const box = el.getBoundingClientRect()
    const tick = el.querySelector('button')!.getBoundingClientRect()
    const free = Array.from(document.querySelectorAll('.app-header, .app-tab-bar__tabs, .heat__step, [data-tid$="-stop"]'))
      .every(other => {
        const r = other.getBoundingClientRect()
        return !r.width || r.top >= box.bottom || r.bottom <= box.top || r.right <= box.left || r.left >= box.right
      })
    return free && tick.width >= 44 && tick.height >= 44 && box.left >= 0 && box.right <= 320 &&
      box.top >= 0 && box.bottom <= window.visualViewport!.height
  })).toBe(true)
  expect(await stopOnTop(page)).toBe(true)
  await heat.getByRole('button', { name: 'Bed hotter' }).click()
  await expect(bubble).toHaveCount(0)
  await expect.poll(() => printer.gcode).toEqual(['SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=65'])
  await field.fill('71')
  await page.getByTestId('number-send').click()
  await expect.poll(() => printer.gcode).toHaveLength(2)
  expect(printer.gcode[1]).toBe('SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=71')
})

test('a lost connection clears the draft before the printer returns', async ({ page, open }) => {
  const printer = await usePrinter(page, idle(), { ticks: false, database: true })
  await open('/')
  const target = page.locator('[data-tile="hotend"]').getByRole('textbox', { name: 'Hotend target' })
  await target.fill('220')
  await expect(page.getByTestId('number-actions')).toBeVisible()
  await printer.offline()
  await expect(page.getByTestId('number-actions')).toHaveCount(0)
  printer.online()
  await expect(target).toBeEnabled({ timeout: 30_000 })
  await expect(target).toHaveValue('210')
  expect(printer.gcode).toEqual([])
})
