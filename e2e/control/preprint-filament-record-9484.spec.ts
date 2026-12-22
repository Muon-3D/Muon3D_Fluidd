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

test('the record says PETG blue is loaded: both chips show a dot and it matches', async ({ page, open, isMobile }) => {
  await setup(page, { muon_filament: record() })
  await open('/jobs')
  const dlg = await openChecklist(page, isMobile)
  await expect(dlg.getByTestId('preprint-material-loaded')).toContainText('PETG')
  await expect(dlg.getByTestId('preprint-loaded-dot')).toBeVisible()
  await expect(dlg.getByTestId('preprint-wants-dot')).toBeVisible()
  await expect(dlg.getByTestId('preprint-material-match')).toContainText('Matches')
})

test('loaded=false reads Nothing loaded, with no dot, even though the old variable still says PLA', async ({ page, open, isMobile }) => {
  await setup(page, { muon_filament: record({ loaded: false }), muon_material: '"PLA"', muon_material_colour: '"E8A53B"' })
  await open('/jobs')
  const dlg = await openChecklist(page, isMobile)
  await expect(dlg.getByTestId('preprint-material-loaded')).toContainText('Nothing loaded')
  await expect(dlg.getByTestId('preprint-loaded-dot')).toHaveCount(0)
  await expect(dlg.getByTestId('preprint-material-match')).toContainText('Load it first')
})

test('a printer without the record falls back to the legacy variables', async ({ page, open, isMobile }) => {
  await setup(page, { muon_material: '"PETG"', muon_material_colour: '"2F63C6"' })
  await open('/jobs')
  const dlg = await openChecklist(page, isMobile)
  await expect(dlg.getByTestId('preprint-material-loaded')).toContainText('PETG')
  await expect(dlg.getByTestId('preprint-material-match')).toContainText('Matches')
})

test('a malformed record is ignored (legacy fallback), and a file with no colour has no wants dot', async ({ page, open, isMobile }) => {
  await setup(page, { muon_filament: record({ material: 'PETG; M104' }), muon_material: '"PETG"' }, null)
  await open('/jobs')
  const dlg = await openChecklist(page, isMobile)
  await expect(dlg.getByTestId('preprint-material-loaded')).toContainText('PETG')
  await expect(dlg.getByTestId('preprint-wants-dot')).toHaveCount(0)
})

test('Control sends nothing to the printer to read the record', async ({ page, open, isMobile }) => {
  const printer = await setup(page, { muon_filament: record() })
  await open('/jobs')
  await openChecklist(page, isMobile)
  expect(printer.gcode.filter(g => /MUON_(SET|CLEAR)_FILAMENT|SAVE_VARIABLE/.test(g))).toEqual([])
})
