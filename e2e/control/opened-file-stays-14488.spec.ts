import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'
import { stopOnTop } from './stop-press'

async function preview (page: Page, open: (path: string) => Promise<void>) {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  let reads = 0
  await page.route('**/server/files/gcodes/**', route => {
    reads++
    return route.fulfill({
      contentType: 'text/plain',
      body: 'G90\nM83\nG1 Z0.2\nG1 X10 Y10\nG1 X42 E2\nG1 Z0.4\nG1 Y42 E2\n'
    })
  })
  await open('/preview')
  const file = page.getByTestId('preview-open-list').locator('[data-file="calibration_cube.gcode"]')
  await expect(async () => {
    if (!await file.isVisible()) await page.getByTestId('preview-empty').getByTestId('preview-open').click()
    await expect(file).toBeVisible({ timeout: 5_000 })
  }).toPass({ timeout: 60_000 })
  await file.click()
  await expect(page.getByTestId('preview-layer-pill')).toContainText('of 2')
  await expect(page.getByTestId('preview-print')).toBeEnabled()
  return { printer, reads: () => reads }
}

test('KAN-14488 keeps the layers usable and locks printer writes until the same printer answers', async ({ page, open }) => {
  const { printer, reads } = await preview(page, open)
  const pill = page.getByTestId('preview-layer-pill')
  const print = page.getByTestId('preview-print')
  const requests = reads()
  await printer.offline()
  await expect(page.getByTestId('preview-offline')).toContainText(/offline.*printing.*settings/i)
  await expect(print).toBeDisabled()
  await expect(page.getByTestId('preview-reload')).toBeDisabled()
  await expect.poll(() => stopOnTop(page)).toBe(true)
  await page.getByRole('slider', { name: 'Layer', exact: true }).press('End')
  await expect(pill).toContainText('Layer 2 of 2')
  await page.getByTestId('preview-show-more').click()
  await expect(page.getByTestId('preview-show-open')).toBeDisabled()
  await expect(page.getByTestId('job-viewer-zoom')).toBeDisabled()
  await expect(page.getByRole('switch', { name: 'Hide the bounding box' })).toBeDisabled()
  await expect(page.getByTestId('preview-min-layer-input')).toBeDisabled()
  await page.keyboard.press('Escape')
  printer.online()
  await expect(print).toBeEnabled({ timeout: 30_000 })
  await expect(page.getByTestId('preview-offline')).toHaveCount(0)
  await expect(pill).toContainText('Layer 2 of 2')
  expect(reads()).toBe(requests)
  expect(printer.called('printer.print.start')).toHaveLength(0)
})

test('KAN-14488 a different printer on the same connection cannot print the open file', async ({ page, open }) => {
  const { printer } = await preview(page, open)
  await printer.offline()
  await expect(page.getByTestId('preview-offline')).toContainText('offline')
  await expect(page.getByTestId('preview-print')).toBeDisabled()
  printer.state.answers['server.muon.identity'] = { endpoint_id: 'other' }
  printer.online()
  await expect(page.getByTestId('preview-empty')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('preview-print')).toHaveCount(0)
  await expect(page.getByTestId('preview-layer-pill')).toHaveCount(0)
  expect(printer.called('printer.print.start')).toHaveLength(0)
})
