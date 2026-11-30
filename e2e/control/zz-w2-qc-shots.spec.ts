// Scratch (not committed): OV-29 / OV-30 screenshots.
import type { Page } from '@playwright/test'
import { test } from '../fixtures'
import { overlay, usePrinter, PRESETS } from './printer'

const OUT = 'C:/Users/jack/OneDrive/Desktop/Coding/Muon/control-mockups/v3/done-1112'
const EXTRA = ['PURGE_LINE', 'PARK_HEAD', 'LIGHTS_ON', 'LIGHTS_OFF', 'CHECK_FANS', 'COOL_THE_CHAMBER', 'WIPE_NOZZLE', 'PRIME_NOZZLE', 'MEASURE_PLATE', 'TEST_SPEED', 'BEEP']
function withCommands () {
  const settings: Record<string, unknown> = {}
  for (const name of EXTRA) settings[`gcode_macro ${name.toLowerCase()}`] = { gcode: 'M118 hello', description: '' }
  return overlay(PRESETS.idleHomed(), { configfile: { settings } })
}
async function noGl (page: Page) {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext as any
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return /webgl/i.test(type) ? null : getContext.call(this, type, ...rest)
    } as any
  })
}

for (const [size, span, rows] of [['XS', 3, 1], ['S', 3, 2], ['M', 8, 1], ['L', 12, 1]] as const) {
  test(`OV-29 ${size}`, async ({ page, open, isMobile }) => {
    await noGl(page)
    await page.addInitScript((json: string) => {
      const get = Storage.prototype.getItem
      Storage.prototype.getItem = function (this: Storage, key: string) { return key.startsWith('muon.overview.layout.v3') ? json : get.call(this, key) }
    }, JSON.stringify({ version: 1, savedAt: 1, tiles: [{ id: 'macros', span, rows }], hidden: [] }))
    await usePrinter(page, withCommands())
    await open('/')
    const t = page.locator('[data-cell="macros"]')
    await t.scrollIntoViewIfNeeded()
    await page.waitForTimeout(600)
    await t.screenshot({ path: `${OUT}/OV-29-${size}-${isMobile ? 'phone' : 'desktop'}.png` })
  })
}

test('OV-29 default and OV-30', async ({ page, open, isMobile }) => {
  test.setTimeout(240_000)
  await noGl(page)
  await usePrinter(page, withCommands())
  await open('/')
  const name = isMobile ? 'phone' : 'desktop'
  await page.locator('[data-cell="trackpad"]').scrollIntoViewIfNeeded()
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${OUT}/OV-29-default-${name}.png`, fullPage: !isMobile ? false : false })
  await open('/settings#macros')
  await page.getByTestId('quick-command-picker').scrollIntoViewIfNeeded()
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${OUT}/OV-30-${name}.png` })
})
