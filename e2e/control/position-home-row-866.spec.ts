/**
 * KAN-6008 / I-866, corrected by KAN-9180 / I-870 (Jack): Home XY (G28 X Y),
 * Home (G28) and Motors off (M84) are small icon buttons in the Position
 * widget's title bar, in that order, not a big row. No per-axis Home X/Y/Z
 * buttons. All three are disabled when Klipper is not ready.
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
  test(`title bar has Home XY, Home, Motors off as small icon buttons on ${name} (${width} px), with no per-axis home`, async ({ page, open }, info) => {
    await page.setViewportSize({ width, height })
    await start(page)
    await open('/')

    const position = page.locator('[data-tile="position"]')
    await expect(position).toBeVisible()
    await position.scrollIntoViewIfNeeded()

    // The three buttons live inside the widget's title bar, in this order.
    const head = position.locator('.ot__head')
    const buttons = head.locator('button')
    await expect(buttons).toHaveCount(3)
    await expect(head.getByRole('button', { name: 'Home XY', exact: true })).toBeVisible()
    await expect(head.getByRole('button', { name: 'Home all', exact: true })).toBeVisible()
    await expect(head.getByRole('button', { name: 'Motors off', exact: true })).toBeVisible()
    expect(await buttons.evaluateAll(els => els.map(el => el.getAttribute('aria-label')))).toEqual(['Home XY', 'Home all', 'Motors off'])
    await expect(buttons.nth(0)).toContainText('XY')
    // The big row is gone.
    await expect(position.getByTestId('position-home-row')).toHaveCount(0)

    // No per-axis home buttons anywhere in the Position panel.
    for (const axis of ['x', 'y', 'z']) {
      await expect(position.getByTestId(`home-${axis}`)).toHaveCount(0)
    }
    await expect(position.getByRole('button', { name: /^Home [XYZ]$/i })).toHaveCount(0)

    // Small and in one line: no taller than the title bar, inside the tile bounds.
    const tileBox = (await position.boundingBox())!
    const boxes = await Promise.all([0, 1, 2].map(async i => (await buttons.nth(i).boundingBox())!))
    for (const b of boxes) {
      expect(b.height).toBeLessThanOrEqual(32)
      expect(b.x).toBeGreaterThanOrEqual(tileBox.x - 1)
      expect(b.x + b.width).toBeLessThanOrEqual(tileBox.x + tileBox.width + 1)
    }
    const tops = boxes.map(b => b.y)
    expect(Math.max(...tops) - Math.min(...tops), `tops ${tops.join(', ')}`).toBeLessThanOrEqual(1)
    expect(boxes[0].x).toBeLessThan(boxes[1].x)
    expect(boxes[1].x).toBeLessThan(boxes[2].x)

    await info.attach(`position-title-icons-${name}.png`, {
      body: await position.screenshot(),
      contentType: 'image/png'
    })
  })
}

test('clicking the title-bar Home XY, Home, and Motors off sends G28 X Y, G28, and M84', async ({ page, open }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const printer = await start(page)
  await open('/')

  const position = page.locator('[data-tile="position"] .ot__head')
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

  const position = page.locator('[data-tile="position"] .ot__head')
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

  const position = page.locator('[data-tile="position"] .ot__head')
  await expect(position).toBeVisible()
  const homeXY = position.getByTestId('home-xy')
  await expect(homeXY).toBeVisible()
  await expect(homeXY).toBeDisabled()
  await expect(homeXY).toHaveAttribute('title', 'Connect the toolhead first')
  await expect(homeXY).toHaveAccessibleName('Home XY')
  await expect(page.locator('[data-tile="position"]').getByTestId('home-xy-reason')).toHaveText('Connect the toolhead first')
  await expect(position.getByTestId('home-all')).toBeEnabled()
  await expect(position.getByTestId('motors-off')).toBeEnabled()
  expect(printer.gcode).toEqual([])
})
