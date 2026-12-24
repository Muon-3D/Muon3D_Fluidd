/**
 * Pre-print checklist before every print start (E15-T01, R-152, frames 2.12a–2.12c).
 *
 * Every print start opens the three-item checklist (Plate clear, Correct material loaded,
 * Plate clean) with nothing ticked and Start print disabled until all three are ticked.
 * Confirm all is tri-state (false / mixed / true). A material mismatch warns without
 * blocking Start print.
 */
import type { Locator, Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { expectNoA11yViolations } from '../a11y'
import { useAppearance, type Theme } from '../theme'
import { overlay, PRESETS, usePrinter, type PrinterHandle } from './printer'
import { answerStartCheck } from '../start-check'

const FILE = 'Spring clip v2.gcode'
const TITLE = 'Spring clip v2'
const GREY = '8B8F94'

interface LoadedSetup {
  material?: string | null;
  colour?: string | null;
}

function statusWithLoaded (loaded: LoadedSetup | null) {
  const variables: Record<string, string> = {}
  if (loaded?.material) variables.muon_material = `"${loaded.material}"`
  else variables.muon_material = ''
  if (loaded?.colour) variables.muon_material_colour = `"${loaded.colour}"`
  else variables.muon_material_colour = ''
  return overlay(PRESETS.idleHomed(), { save_variables: { variables } })
}

async function setupPrinter (page: Page, loaded: LoadedSetup | null = { material: 'PETG', colour: GREY }): Promise<PrinterHandle> {
  const now = Date.now() / 1000
  const printer = await usePrinter(page, statusWithLoaded(loaded), { ticks: false })
  const meta = {
    filename: FILE,
    size: 1_200_000,
    modified: now - 3600,
    slicer: 'OrcaSlicer',
    layer_height: 0.2,
    filament_type: 'PETG',
    estimated_time: 2700,
    thumbnails: []
  }
  printer.state.answers['server.files.get_directory'] = (params: Record<string, any>) => {
    const path = String(params.path ?? 'gcodes')
    return {
      dirs: [],
      files: path === 'gcodes' ? [{ ...meta, permissions: 'rw' }] : [],
      disk_usage: { total: 29_000_000_000, used: 6_100_000_000, free: 22_900_000_000 },
      root_info: { name: path.split('/')[0], permissions: 'rw' }
    }
  }
  printer.state.answers['server.files.list'] = [{ path: FILE, modified: now - 3600, size: 1_200_000, permissions: 'rw' }]
  printer.state.answers['server.files.metadata'] = meta
  printer.state.answers['server.history.list'] = {
    count: 1,
    jobs: [{
      job_id: '000001',
      filename: FILE,
      status: 'completed',
      start_time: now - 7200,
      end_time: now - 4500,
      print_duration: 2700,
      total_duration: 2700,
      filament_used: 4200,
      exists: true,
      metadata: meta
    }]
  }
  printer.state.answers['printer.print.start'] = 'ok'
  return printer
}

async function openChecklistFromJobs (page: Page, isMobile: boolean) {
  const row = page.getByTestId('jobs-row').filter({ hasText: TITLE })
  await expect(row).toBeVisible()
  if (isMobile) {
    const sticky = page.getByTestId('jobs-sticky')
    if (await sticky.count() === 0) await row.click()
    await sticky.getByTestId('jobs-print').click()
  } else {
    await row.click()
    await page.getByTestId('jobs-detail').getByTestId('jobs-print').click()
  }
  await expect(page.getByTestId('confirm')).toBeVisible()
}

async function tabUntilFocused (page: Page, target: Locator, maxTabs = 8) {
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press('Tab')
    if (await target.evaluate(el => document.activeElement === el)) return
  }
  await expect(target).toBeFocused()
}

test('2.12a print start opens the checklist with nothing ticked', async ({ page, open, isMobile }) => {
  const printer = await setupPrinter(page)
  await open('/jobs')
  await openChecklistFromJobs(page, isMobile)

  const dlg = page.getByTestId('confirm')
  await expect(dlg).toContainText('Before you print')
  await expect(dlg).toContainText('Check Boxwood, then start')
  await expect(dlg.getByTestId('confirm-message')).toHaveText('Spring clip v2.gcode · about 45 min · PETG')
  await expect(dlg.getByTestId('preprint-count')).toHaveText('0 of 3 checked')

  const all = dlg.getByTestId('preprint-all')
  await expect(all).toHaveAttribute('aria-checked', 'false')
  await expect(all).toContainText('Confirm all')

  const rows = dlg.locator('.pp-row')
  await expect(rows).toHaveCount(3)
  expect(await rows.evaluateAll(els => els.map(el => el.getAttribute('data-tid')))).toEqual([
    'preprint-plate',
    'preprint-material',
    'preprint-clean'
  ])
  for (const key of ['plate', 'material', 'clean']) {
    await expect(dlg.getByTestId(`preprint-${key}`).locator('input[type="checkbox"]')).not.toBeChecked()
  }

  const ok = dlg.getByTestId('confirm-ok')
  await expect(ok).toHaveText('Start print')
  await expect(ok).toBeDisabled()
  await expect(dlg.getByTestId('preprint-hint')).toHaveText('Start print turns on when all three are ticked.')
  expect(printer.called('printer.print.start')).toEqual([])
})

test('2.12b two of three ticked keeps Start off', async ({ page, open, isMobile }) => {
  await setupPrinter(page)
  await open('/jobs')
  await openChecklistFromJobs(page, isMobile)

  const dlg = page.getByTestId('confirm')
  await dlg.getByTestId('preprint-plate').click()
  await dlg.getByTestId('preprint-clean').click()

  await expect(dlg.getByTestId('preprint-count')).toHaveAttribute('aria-live', 'polite')
  await expect(dlg.getByTestId('confirm-ok')).toHaveAccessibleDescription('Start print turns on when all three are ticked.')
  await expect(dlg.getByTestId('preprint-count')).toHaveText('2 of 3 checked')
  await expect(dlg.getByTestId('preprint-all')).toHaveAttribute('aria-checked', 'mixed')
  await expect(dlg.getByTestId('confirm-ok')).toBeDisabled()
  await expect(dlg.getByTestId('preprint-hint')).toHaveText('Start print turns on when all three are ticked.')
})

test('2.12c all three ticked turns Start on', async ({ page, open, isMobile }) => {
  await answerStartCheck(page)
  const printer = await setupPrinter(page)
  await open('/jobs')
  await openChecklistFromJobs(page, isMobile)

  const dlg = page.getByTestId('confirm')
  await dlg.getByTestId('preprint-plate').click()
  await dlg.getByTestId('preprint-clean').click()
  await dlg.getByTestId('preprint-material').click()

  await expect(dlg.getByTestId('preprint-count')).toContainText('3 of 3')
  const all = dlg.getByTestId('preprint-all')
  await expect(all).toHaveAttribute('aria-checked', 'true')
  await expect(all).toContainText('All confirmed')
  await expect(dlg.getByTestId('preprint-hint')).toHaveText('All three are ticked. You are good to go.')

  const ok = dlg.getByTestId('confirm-ok')
  await expect(ok).toBeEnabled()
  await expect(ok).not.toHaveAttribute('aria-describedby')
  await ok.click()
  await expect.poll(() => printer.called('printer.print.start')).toEqual([{ filename: FILE }])
})

test('R-152 Confirm all ticks every box in one click', async ({ page, open, isMobile }) => {
  await setupPrinter(page)
  await open('/jobs')
  await openChecklistFromJobs(page, isMobile)

  const dlg = page.getByTestId('confirm')
  await dlg.getByTestId('preprint-all').click()

  await expect(dlg.getByTestId('preprint-count')).toHaveText('3 of 3 checked')
  await expect(dlg.getByTestId('preprint-all')).toHaveAttribute('aria-checked', 'true')
  await expect(dlg.getByTestId('preprint-all')).toContainText('All confirmed')
  for (const key of ['plate', 'material', 'clean']) {
    await expect(dlg.getByTestId(`preprint-${key}`).locator('input[type="checkbox"]')).toBeChecked()
  }
  await expect(dlg.getByTestId('confirm-ok')).toBeEnabled()
})

test('R-152 Confirm all again unticks all', async ({ page, open, isMobile }) => {
  await setupPrinter(page)
  await open('/jobs')
  await openChecklistFromJobs(page, isMobile)

  const dlg = page.getByTestId('confirm')
  const all = dlg.getByTestId('preprint-all')
  await all.click()
  await expect(all).toHaveAttribute('aria-checked', 'true')
  await all.click()

  await expect(dlg.getByTestId('preprint-count')).toHaveText('0 of 3 checked')
  await expect(all).toHaveAttribute('aria-checked', 'false')
  await expect(all).toContainText('Confirm all')
  for (const key of ['plate', 'material', 'clean']) {
    await expect(dlg.getByTestId(`preprint-${key}`).locator('input[type="checkbox"]')).not.toBeChecked()
  }
  await expect(dlg.getByTestId('confirm-ok')).toBeDisabled()
})

test('R-152 the material row names what the file wants', async ({ page, open, isMobile }) => {
  const printer = await setupPrinter(page, { material: 'PETG', colour: GREY })
  await open('/jobs')
  await openChecklistFromJobs(page, isMobile)

  const dlg = page.getByTestId('confirm')
  await expect(dlg.getByTestId('preprint-material-loaded')).toContainText('PETG · grey')
  await expect(dlg.getByTestId('preprint-material-match')).toContainText('Matches')
  await expect(dlg.getByTestId('preprint-material-wants')).toContainText('PETG · any colour')
  await dlg.getByTestId('confirm-cancel').click()
  await expect(dlg).toHaveCount(0)

  // Loaded PLA: mismatch warns, never blocks Start once all three are ticked.
  printer.report(statusWithLoaded({ material: 'PLA', colour: null }))
  await page.waitForTimeout(150)
  await openChecklistFromJobs(page, isMobile)
  await expect(dlg.getByTestId('preprint-material-loaded')).toContainText('PLA')
  await expect(dlg.getByTestId('preprint-material-match')).toContainText("Doesn't match")
  await expect(dlg.getByTestId('preprint-material-wants')).toContainText('PETG · any colour')
  await dlg.getByTestId('preprint-all').click()
  await expect(dlg.getByTestId('confirm-ok')).toBeEnabled()
  await dlg.getByTestId('confirm-cancel').click()
  await expect(dlg).toHaveCount(0)

  // Nothing loaded: Nothing loaded + Load it first.
  printer.report(statusWithLoaded(null))
  await page.waitForTimeout(150)
  await openChecklistFromJobs(page, isMobile)
  await expect(dlg.getByTestId('preprint-material-loaded')).toContainText('Nothing loaded')
  await expect(dlg.getByTestId('preprint-material-match')).toContainText('Load it first')
  await expect(dlg.getByTestId('preprint-material-wants')).toContainText('PETG · any colour')
  await dlg.getByTestId('confirm-cancel').click()
  expect(printer.called('printer.print.start')).toEqual([])
})

test('R-152 every print start path asks', async ({ page, open, isMobile }) => {
  const printer = await setupPrinter(page)
  const dlg = page.getByTestId('confirm')

  // 1. File browser / row menu Print on Jobs
  await open('/jobs')
  const row = page.getByTestId('jobs-row').filter({ hasText: TITLE })
  await expect(row).toBeVisible()
  await row.getByRole('button', { name: `Options for ${TITLE}` }).click()
  await page.getByRole('menuitem', { name: 'Print', exact: true }).click()
  await expect(dlg.getByTestId('preprint-checklist')).toBeVisible()
  await dlg.getByTestId('confirm-cancel').click()
  await expect(dlg).toHaveCount(0)

  // 2. Jobs primary Print button
  await openChecklistFromJobs(page, isMobile)
  await expect(dlg.getByTestId('preprint-checklist')).toBeVisible()
  await dlg.getByTestId('confirm-cancel').click()
  await expect(dlg).toHaveCount(0)

  // 3. Print again on Overview
  await open('/')
  await page.getByTestId('print-again-0').click()
  await expect(dlg.getByTestId('preprint-checklist')).toBeVisible()
  await dlg.getByTestId('confirm-cancel').click()
  await expect(dlg).toHaveCount(0)

  // 4. Command palette "Print <file>"
  await page.keyboard.press('Control+k')
  const bar = page.getByTestId('command-bar')
  await expect(bar).toBeVisible()
  await bar.locator('input').fill(TITLE)
  await bar.getByTestId(`command-job-${FILE}`).click()
  await expect(dlg.getByTestId('preprint-checklist')).toBeVisible()
  await dlg.getByTestId('confirm-cancel').click()
  await expect(dlg).toHaveCount(0)

  expect(printer.called('printer.print.start')).toEqual([])
})

test.describe('printer-served origin', () => {
  test.use({ printerHosted: true })

  test('R-152 printer-served origin asks too', async ({ page, open, isMobile }) => {
    const printer = await setupPrinter(page)
    await open('/jobs')
    await openChecklistFromJobs(page, isMobile)
    const dlg = page.getByTestId('confirm')
    await expect(dlg.getByTestId('preprint-checklist')).toBeVisible()
    await expect(dlg.getByTestId('confirm-ok')).toBeDisabled()
    await dlg.getByTestId('confirm-cancel').click()
    expect(printer.called('printer.print.start')).toEqual([])
  })
})

test('R-152 keyboard', async ({ page, open, isMobile }) => {
  const printer = await setupPrinter(page)
  await open('/jobs')
  await openChecklistFromJobs(page, isMobile)

  const dlg = page.getByTestId('confirm')
  const all = dlg.getByTestId('preprint-all')
  const plate = dlg.getByTestId('preprint-plate').locator('input[type="checkbox"]')
  const material = dlg.getByTestId('preprint-material').locator('input[type="checkbox"]')
  const clean = dlg.getByTestId('preprint-clean').locator('input[type="checkbox"]')
  const cancel = dlg.getByTestId('confirm-cancel')
  const ok = dlg.getByTestId('confirm-ok')

  await expect(dlg.locator('.m3-dlg__title')).toBeFocused()
  await tabUntilFocused(page, all)
  await tabUntilFocused(page, plate)
  await page.keyboard.press('Space')
  await expect(plate).toBeChecked()

  await tabUntilFocused(page, material)
  await page.keyboard.press('Space')
  await expect(material).toBeChecked()

  await tabUntilFocused(page, clean)
  await page.keyboard.press('Space')
  await expect(clean).toBeChecked()
  await expect(ok).toBeEnabled()

  await tabUntilFocused(page, cancel)
  await tabUntilFocused(page, ok)

  await page.keyboard.press('Escape')
  await expect(dlg).toHaveCount(0)
  expect(printer.called('printer.print.start')).toEqual([])
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('R-152 phone', async ({ page, open }) => {
    await setupPrinter(page)
    await open('/jobs')
    await openChecklistFromJobs(page, true)

    const dlg = page.getByTestId('confirm')
    const frame = page.locator('.v-dialog.m3-confirm-preprint-frame')
    await expect(frame).toBeVisible()

    // Measure the sheet once its open animation has settled: full width, down to the bottom edge.
    await expect.poll(async () => (await frame.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(388)
    await expect.poll(async () => { const b = await frame.boundingBox(); return b ? b.y + b.height : 0 }).toBeGreaterThanOrEqual(840)

    for (const button of [dlg.getByTestId('preprint-all'), dlg.getByTestId('confirm-cancel'), dlg.getByTestId('confirm-ok')]) {
      const b = (await button.boundingBox())!
      expect(b.height).toBeGreaterThanOrEqual(44)
    }

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })
})

test.describe('themes', () => {
  for (const theme of ['light', 'dark'] as Theme[]) {
    test(`axe has no serious or critical violations in ${theme} theme (2.12a and 2.12c)`, async ({ page, open, isMobile }) => {
      await useAppearance(page, theme)
      await setupPrinter(page)
      await open('/jobs')
      await expect(page.locator('.v-application').first()).toHaveClass(new RegExp(`theme--${theme}`))
      await openChecklistFromJobs(page, isMobile)

      // 2.12a: nothing ticked
      await expectNoA11yViolations(page, { include: '[data-tid="confirm"]' })

      // 2.12c: all three ticked
      await page.getByTestId('preprint-all').click()
      await expect(page.getByTestId('confirm-ok')).toBeEnabled()
      await expectNoA11yViolations(page, { include: '[data-tid="confirm"]' })
    })
  }
})
