import type { Locator } from '@playwright/test'
import { showNotice } from './notice-helpers'
import { test, expect } from '../fixtures'
import { PRESETS, usePrinter } from './printer'
import { stopOnTop } from './stop-press'

const idle = () => ({
  ...PRESETS.idleHomed({ position: [64, 84, 10] }),
  extruder: { temperature: 204, target: 210 },
  heater_bed: { temperature: 60, target: 60 }
})

test('Position restores X when typing starts in Y and sends only Y', async ({ page, open }) => {
  const printer = await usePrinter(page, idle(), { ticks: false, database: true })
  await open('/')
  await page.getByTestId('axis-edit-x').click()
  const x = page.getByTestId('axis-input-x')
  await x.fill('1')
  await page.getByTestId('axis-edit-y').click()
  const y = page.getByTestId('axis-input-y')
  await y.fill('92')
  await expect(y).toBeFocused()
  await expect(x).toHaveCount(0)
  await expect(page.getByTestId('axis-edit-x')).toContainText('64.0')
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
    await expect(bubble).toContainText('Bed target 62 °C')
    await expect(field).toHaveValue('65')
    await page.getByTestId('number-discard').click()
    await expect(field).toHaveValue('62')
    await field.fill('67')
    printer.report({ print_stats: { state: 'printing', filename: 'part.gcode' } })
    await expect(bubble).toHaveCount(0)
    expect(printer.gcode).toEqual([])
  })
}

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

// Force an actual collision at the button centre, independent of the saved layout.
async function aboveTick (control: Locator) {
  await expect(control).toBeVisible()
  await expect.poll(() => control.evaluate(el => {
    const bubble = document.querySelector<HTMLElement>('[data-tid="number-actions"]')!
    const tick = bubble.querySelector('button')!
    bubble.style.translate = ''
    const a = tick.getBoundingClientRect()
    const b = el.getBoundingClientRect()
    const x = b.left + b.width / 2
    const y = b.top + b.height / 2
    bubble.style.translate = (x - a.left - a.width / 2) + 'px ' + (y - a.top - a.height / 2) + 'px'
    const under = tick.getBoundingClientRect()
    return getComputedStyle(tick).visibility === 'visible' && under.left < x && under.right > x &&
      under.top < y && under.bottom > y && el.contains(document.elementFromPoint(x, y))
  })).toBe(true)
}

for (const overlay of ['question', 'menu', 'command search', 'failed stop']) {
  test(overlay + ' opens above a standing draft', async ({ page, open }) => {
    if (overlay === 'failed stop') await page.setViewportSize({ width: 320, height: 640 })
    const printer = await usePrinter(page, { ...idle(), idle_timeout: { state: 'Printing' } }, { ticks: false, database: true })
    await open('/control')
    const heat = page.getByTestId('control-heat')
    const field = heat.getByRole('textbox', { name: 'Nozzle target' })
    await field.fill('225')
    await field.blur()
    await field.evaluate(el => el.scrollIntoView({ block: 'center' }))
    await expect(page.getByTestId('number-actions')).toContainText('not sent')
    if (overlay === 'question') {
      await heat.getByRole('button', { name: 'Cool down' }).click()
      await aboveTick(page.getByTestId('confirm-cancel'))
    } else if (overlay === 'menu') {
      await heat.locator('summary').click()
      await aboveTick(page.getByTestId('heat-add-material'))
    } else if (overlay === 'command search') {
      await page.keyboard.press('Control+k')
      await page.getByTestId('command-bar').locator('input').fill('Emergency stop')
      await aboveTick(page.getByTestId('command-estop'))
    } else {
      await showNotice(page)
      await aboveTick(page.getByTestId('stop-try-again'))
    }
    await expect(field).toHaveValue('225')
    expect(printer.gcode).toEqual([])
  })
}

test('at 320 px Bed leaves Cool down and both steppers clear', async ({ page, open }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  const printer = await usePrinter(page, idle(), { ticks: false, database: true })
  await open('/control')
  const heat = page.getByTestId('control-heat')
  await heat.getByRole('textbox', { name: 'Bed target' }).fill('71')
  const bubble = page.getByTestId('number-actions')
  await expect(bubble).toContainText('Bed target 60 °C')
  await expect.poll(() => bubble.evaluate(el => {
    const b = el.getBoundingClientRect()
    const cool = document.querySelector('[data-tid="control-heat"] [data-cooling]')!.getBoundingClientRect()
    return b.left >= 0 && b.right <= 320 && b.top >= cool.bottom &&
      Array.from(document.querySelectorAll('.heat__step')).every(step => step.getBoundingClientRect().bottom <= b.top)
  })).toBe(true)
  expect(await stopOnTop(page)).toBe(true)
  await heat.getByRole('button', { name: 'Bed hotter' }).click()
  await expect(bubble).toHaveCount(0)
  await expect.poll(() => printer.gcode).toEqual(['SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=65'])
})

test('a double tap over the On release trackpad sends heat once and no move', async ({ page, open, isMobile }) => {
  const printer = await usePrinter(page, idle(), { ticks: false, database: true })
  await open('/')
  const tile = page.locator('[data-tile="trackpad"]')
  await expect(tile.getByRole('radio', { name: 'On release' })).toHaveAttribute('aria-checked', 'true')
  const pad = tile.getByTestId('move-trackpad')
  await expect(pad).not.toHaveAttribute('aria-disabled', 'true')
  await page.locator('[data-tile="bed"]').getByRole('textbox', { name: 'Bed target' }).fill('71')
  const tick = page.getByTestId('number-send')
  await expect(tick).toBeVisible()
  const { x, y } = await pad.evaluate(el => {
    const a = document.querySelector('[data-tid="number-send"]')!.getBoundingClientRect()
    const b = el.getBoundingClientRect()
    const x = a.left + a.width / 2
    const y = a.top + a.height / 2
    const cell = el.closest<HTMLElement>('.overview__cell')!
    cell.style.zIndex = '1'
    cell.style.translate = (x - b.left - b.width / 2) + 'px ' + (y - b.top - b.height / 2) + 'px'
    return { x, y }
  })
  expect(await tick.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), { x, y })).toBe(true)
  const tap = () => isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y)
  await tap()
  await tap()
  await expect(tick).toHaveCount(0)
  expect(await pad.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), { x, y })).toBe(true)
  await page.waitForTimeout(500)
  expect(printer.moves()).toEqual([])
  expect(printer.gcode).toEqual(['SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=71'])
})

test('page zoom and scrolling keep the bubble tied to the row', async ({ page, open }) => {
  await page.setViewportSize({ width: 390, height: 640 })
  await usePrinter(page, idle(), { ticks: false, database: true })
  await open('/control')
  const field = page.getByRole('textbox', { name: 'Bed target' })
  await field.fill('71')
  const bubble = page.getByTestId('number-actions')
  await expect(bubble).toBeVisible()
  const gap = () => field.evaluate(el => {
    const row = el.closest('.heat__stepper')!.getBoundingClientRect()
    const b = document.querySelector('[data-tid="number-actions"]')!.getBoundingClientRect()
    return [b.left - row.left, b.top - row.bottom]
  })
  const before = await gap()
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 })
  await expect.poll(() => page.evaluate(() => visualViewport!.scale)).toBeCloseTo(2)
  await page.evaluate(() => window.scrollBy(0, 32))
  expect(await gap()).toEqual(before)
  await field.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().bottom + 1))
  await expect(page.getByTestId('number-send')).toBeHidden()
})

test('with 300 px of a 568 px screen above the keyboard the actions scroll into reach', async ({ page, open }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const printer = await usePrinter(page, idle(), { ticks: false, database: true })
  await open('/control')
  const field = page.getByRole('textbox', { name: 'Bed target' })
  await field.fill('71')
  await field.evaluate(el => {
    Object.defineProperty(window.visualViewport!, 'height', { configurable: true, value: 300 })
    window.visualViewport!.dispatchEvent(new Event('resize'))
    window.scrollBy(0, el.getBoundingClientRect().top - 80)
  })
  await expect(field).toBeFocused()
  const tick = page.getByTestId('number-send')
  await expect(tick).toBeVisible()
  expect(await tick.evaluate(el => {
    const b = el.getBoundingClientRect()
    return b.top > 80 && b.bottom <= window.visualViewport!.height && b.width >= 44 &&
      el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))
  })).toBe(true)
  await tick.click()
  await expect.poll(() => printer.gcode).toEqual(['SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=71'])
})
