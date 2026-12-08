/**
 * KAN-6008 / I-866 (Jack, 7 Dec): the Position panel has a top row of exactly
 * three equal-width buttons in order: "Home XY" (G28 X Y), "Home" (G28),
 * "Motors off" (M84). No per-axis Home X/Y/Z buttons anywhere in the panel.
 * All three stay disabled when Klipper is not ready, and fit in one row on a phone.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { overlay, usePrinter, PRESETS } from './printer'

// Viewports are set explicitly per test so both desktop and phone are checked in one pass.
test.skip(({ isMobile }) => isMobile, 'viewports are set per case')

const FAN_MODES = { mode: 'normal', modes: ['quiet', 'normal', 'turbo'] }

const start = (page: Page, extra: Record<string, unknown> = {}, homed = '') =>
  usePrinter(page, overlay(PRESETS.idleHomed({ homed }), { fan_modes: FAN_MODES, ...extra }), { ticks: false, database: true })

for (const [name, width, height] of [['desktop', 1440, 900], ['phone', 390, 844]] as const) {
  test(`top row has Home XY, Home, Motors off in one equal-width row on ${name} (${width} px), with no per-axis home`, async ({ page, open }, info) => {
    await page.setViewportSize({ width, height })
    await start(page)
    await open('/')

    const position = page.locator('[data-tile="position"]')
    await expect(position).toBeVisible()
    await position.scrollIntoViewIfNeeded()

    const row = position.getByTestId('position-home-row')
    const buttons = row.locator('button')
    await expect(buttons).toHaveCount(3)
    await expect(buttons).toHaveText(['Home XY', 'Home', 'Motors off'])

    // No per-axis home buttons anywhere in the Position panel.
    for (const axis of ['x', 'y', 'z']) {
      await expect(position.getByTestId(`home-${axis}`)).toHaveCount(0)
    }
    await expect(position.getByRole('button', { name: /^Home [XYZ]$/i })).toHaveCount(0)

    // Equal width in one row, inside the tile bounds, with no text overflow.
    const tileBox = (await position.boundingBox())!
    const boxes = await Promise.all([0, 1, 2].map(async i => (await buttons.nth(i).boundingBox())!))
    const widths = boxes.map(b => b.width)
    const tops = boxes.map(b => b.y)
    expect(Math.max(...widths) - Math.min(...widths), `widths ${widths.join(', ')}`).toBeLessThanOrEqual(1)
    expect(Math.max(...tops) - Math.min(...tops), `tops ${tops.join(', ')}`).toBeLessThanOrEqual(1)
    for (const b of boxes) {
      expect(b.x).toBeGreaterThanOrEqual(tileBox.x - 1)
      expect(b.x + b.width).toBeLessThanOrEqual(tileBox.x + tileBox.width + 1)
    }
    const overflows = await buttons.evaluateAll(els =>
      els.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.textContent?.trim())
    )
    expect(overflows).toEqual([])

    await info.attach(`position-home-row-${name}.png`, {
      body: await position.screenshot(),
      contentType: 'image/png'
    })
  })
}

test('clicking Home XY, Home, and Motors off sends G28 X Y, G28, and M84', async ({ page, open }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const printer = await start(page)
  await open('/')

  const position = page.locator('[data-tile="position"]')
  expect(printer.gcode).toEqual([])

  await position.getByTestId('home-xy').click()
  await expect.poll(() => printer.gcode).toEqual(['G28 X Y'])

  await position.getByTestId('home-all').click()
  await expect.poll(() => printer.gcode).toEqual(['G28 X Y', 'G28'])

  await position.getByTestId('motors-off').click()
  await expect.poll(() => printer.gcode).toEqual(['G28 X Y', 'G28', 'M84'])
})

test('all three buttons are disabled when Klipper is not ready', async ({ page, open }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const printer = await start(page, { webhooks: { state: 'shutdown', state_message: 'Shutdown' } })
  printer.state.results['server.info'] = { klippy_state: 'shutdown', klippy_connected: true }
  await open('/')

  const position = page.locator('[data-tile="position"]')
  await expect(position).toBeVisible()
  for (const tid of ['home-xy', 'home-all', 'motors-off']) {
    await expect(position.getByTestId(tid)).toBeDisabled()
  }
  expect(printer.gcode).toEqual([])
})

test('Home XY is disabled with the plain reason when m1_machine says home_xy is not ready; Home and Motors off stay enabled', async ({ page, open }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const printer = await start(page, {
    m1_machine: {
      ready: { home_xy: false },
      missing: { home_xy: ['toolhead_disconnected'] }
    }
  })
  await open('/')

  const position = page.locator('[data-tile="position"]')
  await expect(position).toBeVisible()
  const homeXY = position.getByTestId('home-xy')
  await expect(homeXY).toBeVisible()
  await expect(homeXY).toBeDisabled()
  await expect(homeXY).toHaveAttribute('title', 'Connect the toolhead first')
  await expect(position.getByTestId('home-xy-reason')).toHaveText('Connect the toolhead first')
  await expect(position.getByTestId('home-all')).toBeEnabled()
  await expect(position.getByTestId('motors-off')).toBeEnabled()
  expect(printer.gcode).toEqual([])
})
