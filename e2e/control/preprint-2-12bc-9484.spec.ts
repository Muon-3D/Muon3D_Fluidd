/**
 * KAN-9484 / KAN-9485 part C: the "Correct material loaded" row (frame 2.12a) reads the printer's one filament
 * record (save_variables muon_filament) and shows colour dots on both chips. Control only reads it; a printer
 * without the record falls back to the legacy variables, as before.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { overlay, PRESETS, usePrinter } from './printer'

const FILE = 'Spring clip v2.gcode'
const TITLE = 'Spring clip v2'

const record = (over: Record<string, unknown> = {}) => ({ v: 1, loaded: true, material: 'PETG', colour: '#2F63C6', name: 'Blue', brand: null, remaining_g: null, source: 'user', ...over })

async function setup (page: Page, variables: Record<string, unknown>, fileColour: string | null = '#2F63C6') {
  const now = Date.now() / 1000
  const printer = await usePrinter(page, overlay(PRESETS.idleHomed(), { save_variables: { variables } }), { ticks: false })
  const meta = { filename: FILE, size: 1_200_000, modified: now - 3600, slicer: 'OrcaSlicer', layer_height: 0.2, filament_type: 'PETG', ...(fileColour ? { filament_colors: [fileColour] } : {}), estimated_time: 2700, thumbnails: [] }
  printer.state.answers['server.files.get_directory'] = (params: Record<string, any>) => ({
    dirs: [],
    files: String(params.path ?? 'gcodes') === 'gcodes' ? [{ ...meta, permissions: 'rw' }] : [],
    disk_usage: { total: 29_000_000_000, used: 6_100_000_000, free: 22_900_000_000 },
    root_info: { name: 'gcodes', permissions: 'rw' }
  })
  printer.state.answers['server.files.list'] = [{ path: FILE, modified: now - 3600, size: 1_200_000, permissions: 'rw' }]
  printer.state.answers['server.files.metadata'] = meta
  printer.state.answers['server.history.list'] = { count: 1, jobs: [{ job_id: '000001', filename: FILE, status: 'completed', start_time: now - 7200, end_time: now - 4500, print_duration: 2700, total_duration: 2700, filament_used: 4200, exists: true, metadata: meta }] }
  printer.state.answers['printer.print.start'] = 'ok'
  return printer
}

async function openChecklist (page: Page, isMobile: boolean) {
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
  const dlg = page.getByTestId('confirm')
  await expect(dlg).toBeVisible()
  return dlg
}

test('2.12b: two of three shows a dash, 2 of 3, a polite count, and Start print stays off and says why', async ({ page, open, isMobile }) => {
  await setup(page, { muon_filament: record() })
  await open('/jobs')
  const dlg = await openChecklist(page, isMobile)
  await dlg.getByTestId('preprint-plate').click()
  await dlg.getByTestId('preprint-clean').click()
  const all = dlg.getByTestId('preprint-all')
  await expect(all).toHaveAttribute('role', 'checkbox')
  await expect(all).toHaveAttribute('aria-checked', 'mixed')
  await expect(all).toContainText('Confirm all')
  await expect(all).toHaveClass(/pp-all--mixed/)
  const count = dlg.getByTestId('preprint-count')
  await expect(count).toHaveText('2 of 3 checked')
  await expect(count).toHaveAttribute('aria-live', 'polite')
  const ok = dlg.getByTestId('confirm-ok')
  await expect(ok).toBeDisabled()
  const hintId = await dlg.getByTestId('preprint-hint').getAttribute('id')
  await expect(ok).toHaveAttribute('aria-describedby', hintId!)
  await expect(dlg.getByTestId('preprint-hint')).toHaveText('Start print turns on when all three are ticked.')
})

test('2.12c: all ticked reads All confirmed, 3 of 3, and Start print turns on; one more click on Confirm all unticks', async ({ page, open, isMobile }) => {
  const printer = await setup(page, { muon_filament: record() })
  await open('/jobs')
  const dlg = await openChecklist(page, isMobile)
  const all = dlg.getByTestId('preprint-all')
  await all.click()
  await expect(all).toHaveAttribute('aria-checked', 'true')
  await expect(all).toContainText('All confirmed')
  await expect(dlg.getByTestId('preprint-count')).toHaveText('3 of 3 checked')
  const ok = dlg.getByTestId('confirm-ok')
  await expect(ok).toBeEnabled()
  await expect(ok).not.toHaveAttribute('aria-describedby', /.+/)
  await expect(dlg.getByTestId('preprint-hint')).toHaveText('All three are ticked. You are good to go.')
  expect(printer.called('printer.print.start')).toEqual([])
  await all.click()
  await expect(all).toHaveAttribute('aria-checked', 'false')
  await expect(ok).toBeDisabled()
})

test('unticking one after all three puts the dash back and Start print off again', async ({ page, open, isMobile }) => {
  await setup(page, { muon_filament: record() })
  await open('/jobs')
  const dlg = await openChecklist(page, isMobile)
  await dlg.getByTestId('preprint-all').click()
  await dlg.getByTestId('preprint-material').click()
  await expect(dlg.getByTestId('preprint-all')).toHaveAttribute('aria-checked', 'mixed')
  await expect(dlg.getByTestId('confirm-ok')).toBeDisabled()
})
