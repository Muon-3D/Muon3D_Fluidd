import { test } from '../fixtures'
import { usePrinter, PRESETS } from './printer'
import { existsSync } from 'fs'
const OUT = 'C:/Users/jack/OneDrive/Desktop/Coding/Muon/control-mockups/v3/done-1112'
const PAGES: Array<[string, string]> = [
  ['general', '/settings#general'], ['network', '/wifi'], ['access', '/settings#access'], ['security', '/settings#security'],
  ['updates', '/settings#versions'], ['system', '/system'], ['cameras', '/settings#camera'], ['materials', '/settings#presets'],
  ['macros', '/settings#macros'], ['timelapse', '/settings#timelapse'], ['console', '/settings#console'], ['files', '/settings#browser'],
  ['motion', '/settings#toolhead'], ['preview', '/settings#gcodePreview'], ['devmode', '/settings#developer'], ['spoolman', '/settings#spoolman']
]
for (const [name, path] of PAGES) {
  test(`audit ${name}`, async ({ page, open, isMobile }) => {
    test.setTimeout(400000)
    if (existsSync(`${OUT}/ST-${name}-${isMobile ? 'phone' : 'desktop'}.png`)) return
    await usePrinter(page, PRESETS.idleHomed(), { database: true, components: ['authorization', 'update_manager', 'muon_protection', 'muon_access', 'timelapse', 'spoolman'] })
    await open(path)
    await page.locator('#muon-loader').waitFor({ state: 'detached', timeout: 120000 })
    await page.getByTestId('page-title').waitFor({ timeout: 120000 })
    await page.waitForTimeout(3000)
    await page.screenshot({ path: `${OUT}/ST-${name}-${isMobile ? 'phone' : 'desktop'}.png`, fullPage: true })
  })
}
