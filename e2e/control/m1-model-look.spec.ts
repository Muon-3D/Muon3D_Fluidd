/**
 * Overview: the live M1 has the spool on its back (Jack, 9 Nov), and is drawn
 * without a warning. The stage's element marks it (M1Live.markDrawn).
 */
import { test, expect } from '../fixtures'
import { usePrinter, PRESETS } from './printer'

// About the 3D stage: it needs WebGL, which the e2e fixtures turn off by default (KAN-2781).
test.use({ webgl: true })

const GPU = process.platform === 'win32'

// Only on a GPU host: an empty launchOptions override still puts the file in its own worker bucket, and Playwright shards bucket by bucket (KAN-4847).
if (GPU) test.use({ launchOptions: { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] } })

test.fixme(({ isMobile }) => isMobile && !!process.env.CI, 'the stage never appears on CI phone (software WebGL); passes locally')

test('the model shows its spool', async ({ page, open }) => {
  test.setTimeout(150_000)
  const warnings: string[] = []
  page.on('console', message => { if (message.type() === 'warning') warnings.push(message.text()) })
  await usePrinter(page, PRESETS.idleHomed({ position: [100, 90, 40] }))
  await open('/')

  const stage = page.getByTestId('m1-live')
  await expect(stage).toHaveAttribute('data-live', 'on', { timeout: 60_000 })
  await expect(stage).toHaveAttribute('data-spool', 'on')
  expect(warnings.filter(w => w.includes('[m1]'))).toEqual([])
})
