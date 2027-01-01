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
  // Tab goes through the card in its order, and out of it again.
  const tick = page.getByTestId('number-send')
  const focused = () => page.evaluate(() => (document.activeElement as HTMLElement).dataset.tid)
  const way: Array<string | undefined> = []
  for (let n = 0; n < 6; n++) {
    await page.keyboard.press('Tab')
    way.push(await focused())
  }
  expect(way).toContain('number-discard')
  expect(String(way.at(-1))).not.toMatch(/^number-/)
  await expect(page.getByTestId('number-actions')).toContainText('not sent')
  expect(printer.gcode).toEqual([])
  await tick.dblclick()
  await expect.poll(() => printer.moves()).toEqual([expect.stringMatching(/^G1 Y92 /)])
  await expect(page.getByTestId('axis-edit-x')).toContainText('64.0')
  expect(printer.gcode).toHaveLength(1)
})

for (const path of ['/', '/control']) {
  test(`Edit layout makes the pending target inert on ${path}`, async ({ page, open }) => {
    const printer = await usePrinter(page, idle(), { ticks: false, database: true })
    await open(path)
    const card = path === '/' ? page.locator('[data-tile="bed"]') : page.getByTestId('control-heat')
    await card.getByRole('textbox', { name: 'Bed target' }).fill('65')
    await page.getByTestId('edit-open').click()
    const tick = card.getByTestId('number-send')
    await expect(tick).toBeVisible()
    expect(await tick.evaluate(el => !!el.closest('[inert]'))).toBe(true)
    await tick.focus()
    await expect(tick).not.toBeFocused()
    expect(printer.gcode).toEqual([])
  })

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
    printer.report({ heater_bed: { temperature: 59, target: 60 } })
    await expect(bubble).toContainText('Bed target 60 °C')
    await expect(field).toHaveValue('65')
    await page.getByTestId('number-discard').click()
    await expect(field).toHaveValue('60')
    await field.fill('67')
    printer.report({ print_stats: { state: 'printing', filename: 'part.gcode' } })
    await expect(bubble.getByRole('status')).toHaveText('Not sent: the printer changed.')
    await expect(field).toHaveValue('60')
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
  await expect(page.getByTestId('number-send')).toHaveCount(0)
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

test('at 320 px the bed actions fit between the stepper and Cool down', async ({ page, open }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  const printer = await usePrinter(page, idle(), { ticks: false, database: true })
  await open('/control')
  const heat = page.getByTestId('control-heat')
  await heat.getByRole('textbox', { name: 'Bed target' }).fill('71')
  const actions = heat.getByTestId('number-actions')
  await expect(actions).toContainText('Bed target 60 °C')
  expect(await actions.evaluate(el => {
    const b = el.getBoundingClientRect()
    const cool = document.querySelector('[data-tid="control-heat"] [data-cooling]')!.getBoundingClientRect()
    return b.bottom <= cool.top && [...document.querySelectorAll('.heat__step')].every(step => step.getBoundingClientRect().bottom <= b.top)
  })).toBe(true)
  await heat.getByRole('button', { name: 'Bed hotter' }).click()
  await expect(actions.getByRole('status')).toHaveText('Not sent: the printer changed.')
  await expect.poll(() => printer.gcode).toEqual(['SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=65'])
})

test('command search turns off the bed and ends its pending target', async ({ page, open }) => {
  const printer = await usePrinter(page, idle(), { ticks: false, database: true })
  await open('/control')
  await page.getByRole('textbox', { name: 'Bed target' }).fill('71')
  await page.keyboard.press('Control+k')
  await page.getByTestId('command-bar').getByRole('textbox').fill('>M140 S0')
  await page.getByTestId('command-send-gcode').click()
  await expect(page.getByTestId('number-send')).toHaveCount(0)
  await expect(page.getByTestId('number-actions')).toContainText('Not sent: the printer changed.')
  expect(printer.gcode).toEqual(['M140 S0'])
})

for (const width of [320, 390, 1280]) {
  for (const path of ['/', '/control']) {
    test(`actions have their own room on ${path} at ${width}px`, async ({ page, open }) => {
      await page.setViewportSize({ width, height: 720 })
      await usePrinter(page, idle(), { ticks: false, database: true })
      await open(path)
      const check = async (card: Locator, field: Locator, axis?: string) => {
        await expect(card).toBeVisible()
        // The page has settled: fonts and the first reports change a card's height once.
        await page.waitForTimeout(700)
        const height = () => card.evaluate(el => el.offsetHeight)
        const before = await height()
        if (axis) await card.getByTestId('axis-edit-' + axis).click()
        await field.fill('71')
        await field.blur()
        const actions = card.getByTestId('number-actions')
        await expect(actions).toBeVisible()
        await expect.poll(() => actions.evaluate(el => {
          const b = el.getBoundingClientRect()
          const fits = b.left >= 0 && b.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth
          return fits && [...document.querySelectorAll('button, input, [role="button"]')].every(button => {
            const r = button.getBoundingClientRect()
            const x = r.left + r.width / 2
            const y = r.top + r.height / 2
            return el.contains(button) || !r.width || !r.height || x < b.left || x > b.right || y < b.top || y > b.bottom
          })
        })).toBe(true)
        expect(await stopOnTop(page)).toBe(true)
        await actions.getByTestId('number-discard').click()
        await expect(actions).toHaveCount(0)
        await expect.poll(height).toBe(before)
      }
      if (path === '/') {
        const position = page.locator('[data-tile="position"]')
        for (const axis of ['x', 'y', 'z']) await check(position, position.getByTestId('axis-input-' + axis), axis)
        const bed = page.locator('[data-tile="bed"]')
        await check(bed, bed.getByRole('textbox', { name: 'Bed target' }))
        const graph = page.locator('[data-tile="graph"]')
        await graph.getByTestId('tile-more').click()
        await graph.locator('[data-menu="table"]').click()
        await check(graph, graph.getByRole('textbox').first())
      } else {
        const heat = page.getByTestId('control-heat')
        for (const name of ['Nozzle target', 'Bed target']) await check(heat, heat.getByRole('textbox', { name }))
      }
    })
  }
}

for (const width of [390, 560, 1100, 1280]) {
  test(`a number that ends by itself moves nothing below it at ${width}px`, async ({ page, open }) => {
    await page.setViewportSize({ width, height: 800 })
    const printer = await usePrinter(page, idle(), { ticks: false, database: true })
    await open('/control')
    const heat = page.getByTestId('control-heat')
    const field = heat.getByRole('textbox', { name: 'Bed target' })
    await field.fill('71')
    const top = () => heat.locator('[data-cooling]').evaluate(el => Math.round(el.getBoundingClientRect().top + scrollY))
    await page.waitForTimeout(700)
    const typing = await top()
    await field.blur()
    await expect(heat.getByTestId('number-discard')).toBeVisible()
    expect(await top()).toBe(typing)
    printer.report({ heater_bed: { temperature: 60, target: 65 } })
    await expect(heat.getByTestId('number-actions')).toContainText('Not sent: the printer changed.')
    expect(await top()).toBe(typing)
  })
}

for (const width of [390, 1120, 1280]) {
  test(`on Overview a number that ends leaves its tile as high as it was at ${width}px`, async ({ page, open }) => {
    await page.setViewportSize({ width, height: 800 })
    const printer = await usePrinter(page, idle(), { ticks: false, database: true })
    await open('/')
    const tile = page.locator('[data-tile="hotend"]')
    const field = tile.getByRole('textbox', { name: 'Hotend target' })
    await field.fill('215')
    await page.waitForTimeout(700)
    const height = () => tile.evaluate(el => (el as HTMLElement).offsetHeight)
    const typing = await height()
    await field.blur()
    await expect(tile.getByTestId('number-discard')).toBeVisible()
    expect(await height()).toBe(typing)
    printer.report({ extruder: { temperature: 204, target: 220 } })
    await expect(tile.getByTestId('number-actions')).toContainText('Not sent: the printer changed.')
    expect(await height()).toBe(typing)
  })
}

for (const action of ['number-send', 'number-discard']) {
  test(`a double tap on ${action} cannot move the head when the pad moves up`, async ({ page, open, isMobile }) => {
    const printer = await usePrinter(page, idle(), { ticks: false, database: true })
    await open('/')
    const tile = page.locator('[data-tile="trackpad"]')
    await expect(tile.getByRole('radio', { name: 'On release' })).toHaveAttribute('aria-checked', 'true')
    const pad = tile.getByTestId('move-trackpad')
    await expect(pad).not.toHaveAttribute('aria-disabled', 'true')
    const bed = page.locator('[data-tile="bed"]').getByRole('textbox', { name: 'Bed target' })
    await bed.fill('71')
    await bed.blur()
    const button = page.getByTestId(action)
    await button.evaluate(el => el.scrollIntoView({ block: 'center' }))
    const { x, y } = await button.evaluate(el => {
      const b = el.getBoundingClientRect()
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
    })
    const tap = () => isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y)
    await tap()
    // Put a live pad at the vacated point regardless of the saved tile order.
    expect(await pad.evaluate((el, p) => {
      const b = el.getBoundingClientRect()
      const cell = el.closest<HTMLElement>('.overview__cell')!
      cell.style.zIndex = '1'
      cell.style.translate = (p.x - b.left - b.width / 2) + 'px ' + (p.y - b.top - b.height / 2) + 'px'
      return el.contains(document.elementFromPoint(p.x, p.y))
    }, { x, y })).toBe(true)
    await tap()
    await expect(button).toHaveCount(0)
    await page.waitForTimeout(500)
    expect(printer.moves()).toEqual([])
    expect(printer.gcode).toEqual(action === 'number-send' ? ['SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=71'] : [])
  })
}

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
})

test('with 300 px of a 568 px screen above the keyboard the actions scroll into reach', async ({ page, open }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const printer = await usePrinter(page, idle(), { ticks: false, database: true })
  await open('/control')
  const field = page.getByRole('textbox', { name: 'Bed target' })
  await field.focus()
  await field.selectText()
  await field.evaluate(el => {
    Object.defineProperty(window.visualViewport!, 'height', { configurable: true, value: 300 })
    window.scrollBy(0, el.getBoundingClientRect().top - 240)
  })
  await page.keyboard.insertText('71')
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
