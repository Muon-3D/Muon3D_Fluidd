/* Local-only (not committed): row screenshots for done-1112, real GPU, mock printer. */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

const DIR = 'C:/Users/jack/OneDrive/Desktop/Coding/Muon/control-mockups/v3/done-1112'
test.use({ launchOptions: { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] } })

const MACROS = {
  'gcode_macro LOAD_FILAMENT': {},
  'gcode_macro UNLOAD_FILAMENT': {},
  'filament_switch_sensor filament_sensor_toolhead': { enabled: true, filament_detected: true },
  configfile: { settings: { 'gcode_macro load_filament': { gcode: 'FILAMENT_INSERT_FLOW {rawparams}' }, 'gcode_macro unload_filament': { gcode: 'M104 S250\nG1 E-30 F3600' } } }
}

async function ready (page: Page) {
  const stage = page.getByTestId('m1-live')
  await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 120_000 })
  await expect(stage).toHaveAttribute('data-model', 'accurate', { timeout: 60_000 })
  await page.waitForTimeout(1500)
}

async function pick (page: Page, part: string, isMobile: boolean) {
  const chip = page.getByTestId(`m1-part-${part}`)
  if (isMobile) await chip.tap()
  else await chip.focus()
  await expect(page.getByTestId('m1-parts')).toHaveAttribute('data-selected', part)
  await page.waitForTimeout(1500)
}

test('w1 rows', async ({ page, open, isMobile }, info) => {
  test.setTimeout(400_000)
  const kind = info.project.name === 'desktop' ? 'desktop' : 'phone'
  const stageShot = async (row: string) => {
    await page.getByTestId('overview-stage').scrollIntoViewIfNeeded()
    await page.getByTestId('overview-stage').screenshot({ path: `${DIR}/${row}-${kind}.png` })
  }
  await usePrinter(page, { ...PRESETS.idleHomed(), ...MACROS })
  await page.route('**/panel/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><body style="margin:0;background:#101214;color:#e8e8ea;font:600 28px system-ui;display:grid;place-items:center;height:100vh">Printer screen (stub /panel/)</body>' }))
  await open('/')
  await ready(page)
  await stageShot('3D-01')
  // Plate: handle, live line, menu with icons.
  await pick(page, 'plate', isMobile)
  await stageShot('3D-12')
  await stageShot('3D-30')
  // Toolhead: top view, axes at reach, bounds, live line, grouped menu with icons.
  await pick(page, 'toolhead', isMobile)
  await stageShot('3D-16')
  await stageShot('3D-09')
  await stageShot('NC-18')
  // Filament: Change, Load, Unload.
  await pick(page, 'filament', isMobile)
  await stageShot('3D-24')
  await stageShot('3D-36')
  // Deselect: back to no selection.
  if (!isMobile) await page.keyboard.press('Escape')
  else await page.getByTestId('m1-part-filament').tap()
  await page.waitForTimeout(1200)
  await stageShot('3D-08')
  // Screen: fly in top-down, the stub panel framed.
  if (isMobile) await page.getByTestId('m1-part-screen').tap()
  else { await page.getByTestId('m1-part-screen').focus(); await page.getByTestId('m1-part-screen').press('Enter') }
  await expect(page.getByTestId('m1-screen')).toHaveAttribute('data-phase', 'open')
  await page.waitForTimeout(2000)
  await stageShot('3D-21')
  await stageShot('3D-38')
})
