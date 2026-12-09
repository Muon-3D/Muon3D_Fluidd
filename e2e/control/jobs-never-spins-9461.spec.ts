/**
 * KAN-9461: the Jobs page never sits on its spinner. An empty printer says so,
 * and a listing that never comes says it could not load, with Try again.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

function listing (path: string, files: any[]) {
  return {
    dirs: [],
    files: files.map(f => ({ permissions: 'rw', ...f })),
    disk_usage: { total: 29_000_000_000, used: 6_100_000_000, free: 22_900_000_000 },
    root_info: { name: path.split('/')[0], permissions: 'rw' }
  }
}

const gcode = { filename: 'cable_clip.gcode', size: 40_000, modified: Math.floor(Date.now() / 1000) - 60 }

async function emptyPrinter (page: Page) {
  const printer = await usePrinter(page, PRESETS.idleHomed())
  printer.state.answers['server.files.get_directory'] = (params: any) => listing(String(params.path ?? 'gcodes'), [])
  return printer
}

test('an empty printer shows the empty state, not the spinner', async ({ page, open }) => {
  await emptyPrinter(page)
  await open('/jobs')
  await expect(page.getByTestId('jobs-empty')).toContainText('No G-code on the printer yet')
  await expect(page.getByTestId('jobs-loading')).toHaveCount(0)
})

test('a listing the printer never answers ends in "Couldn\'t load the file list", and Try again works once it answers', async ({ page, open }) => {
  await page.clock.install()
  const printer = await usePrinter(page, PRESETS.idleHomed())
  printer.state.answers['server.files.get_directory'] = (params: any) => listing(String(params.path ?? 'gcodes'), [gcode])
  printer.state.dropOn['server.files.get_directory'] = true
  await open('/jobs')
  await expect(page.getByTestId('jobs-loading')).toBeVisible()
  await page.clock.fastForward(16000)
  await expect(page.getByTestId('jobs-error')).toContainText("Couldn't load the file list")
  await expect(page.getByTestId('jobs-loading')).toHaveCount(0)
  delete printer.state.dropOn['server.files.get_directory']
  await page.getByTestId('jobs-retry').click()
  await expect(page.getByTestId('jobs-error')).toHaveCount(0)
  await expect(page.getByTestId('jobs-row')).toHaveCount(1)
})
