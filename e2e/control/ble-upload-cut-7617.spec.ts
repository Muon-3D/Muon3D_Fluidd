/**
 * KAN-7617 (Jack, 30 Nov): a real G-code file over Bluetooth failed a few minutes in with "Connection cut during upload: closed".
 * The printer writes nothing until the whole request has arrived (muon-link-device refuses chunked bodies and has no
 * offset to resume from), so a short drop is met by sending the file again from the start, and the file lands once.
 *
 * The radio and WASM are the managedBluetooth fake; Control's link driver, transport and upload code are real.
 * Desktop and phone run it.
 */
import { createHash } from 'node:crypto'
import { test, expect, PRINTER } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { usePrinter, PRESETS } from './printer'

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page, open }) => {
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/system')
  await page.evaluate(async ({ port, prefix }) => {
    const fixture = await import(/* @vite-ignore */ '../../../../../../../../e2e/fakes/managedBluetooth.ts')
    ;(window as any).managedBle = await fixture.managedBluetooth(`http://localhost:${port}`, { operator: true })
    const { default: router } = await import(/* @vite-ignore */ '../../../../../../../../src/router/index.ts')
    await router.push(`${prefix}/jobs`)
  }, { port: MOCK_PORT, prefix: PRINTER })
  await expect.poll(() => page.evaluate(() => (window as any).managedBle.label())).toBe('Via Bluetooth')
  await expect(page.getByTestId('jobs-upload')).toBeEnabled()
})

test('a short drop mid-upload is sent again from the start, and the file completes once', async ({ page }) => {
  await page.evaluate(() => { (window as any).managedBle.upload.dropAfter = 96 * 1024 })
  const bytes = Buffer.alloc(384 * 1024, 'G')
  await page.getByTestId('jobs-upload-input').setInputFiles({ name: 'bluetooth-cut.gcode', mimeType: 'text/x-gcode', buffer: bytes })
  const flash = page.getByTestId('flash-message')
  await expect(flash).toContainText('Uploaded bluetooth-cut.gcode', { timeout: 60_000 })
  await expect(flash).not.toContainText('Connection cut during upload')
  const checksum = createHash('sha256').update(bytes).digest('hex')
  expect(await page.evaluate(() => (window as any).managedBle.upload.attempts)).toEqual([
    expect.objectContaining({ name: 'bluetooth-cut.gcode', size: bytes.length, checksum, completed: false }),
    expect.objectContaining({ name: 'bluetooth-cut.gcode', size: bytes.length, checksum, completed: true })
  ])
  await expect(page.getByTestId('upload-progress')).toBeHidden()
})
