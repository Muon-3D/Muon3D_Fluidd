/**
 * KAN-7616 (Jack, 30 Nov, Newt over Bluetooth, signed out, printer Open and unlinked).
 *
 * - A stall while the first load fills the radio (Moonraker's messages quiet, the radio itself alive) must not tear the
 *   session down and ask for the whole load again; the link is kept.
 * - With no session and no link Muon3D is never tried, not even by a redial after the Bluetooth choice was cleared.
 *
 * The WASM and the radio are the managedBluetooth fake; Control's own link driver, socket and transport are real.
 * Desktop and phone run it.
 */
import { test, expect, PRINTER } from '../fixtures'
import { MOCK_PORT } from '../ports'
import { usePrinter, PRESETS } from './printer'

test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page, open }) => {
  await page.clock.install()
  await usePrinter(page, PRESETS.idleHomed(), { ticks: false })
  await open('/system')
  await page.evaluate(async ({ port, prefix }) => {
    const fixture = await import(/* @vite-ignore */ '../../../../../../../../e2e/fakes/managedBluetooth.ts')
    ;(window as any).managedBle = await fixture.managedBluetooth(`http://localhost:${port}`, { operator: true, linked: false })
    const { default: router } = await import(/* @vite-ignore */ '../../../../../../../../src/router/index.ts')
    await router.push(`${prefix}/jobs`)
  }, { port: MOCK_PORT, prefix: PRINTER })
  await expect.poll(() => page.evaluate(() => (window as any).managedBle.label())).toBe('Via Bluetooth')
})

test('a quiet socket during the first load does not drop the link or replace the socket', async ({ page }) => {
  const before = await page.evaluate(() => (window as any).managedBle.counts.sockets)
  await page.evaluate(() => { (window as any).managedBle.silence.ws = true })
  await page.clock.runFor(35_000)
  const after = await page.evaluate(() => ({ sockets: (window as any).managedBle.counts.sockets, dropped: (window as any).managedBle.dropped(), label: (window as any).managedBle.label() }))
  expect(after).toEqual({ sockets: before, dropped: null, label: 'Via Bluetooth' })
  // Moonraker speaks again.
  await page.evaluate(() => { (window as any).managedBle.silence.ws = false })
  await page.clock.runFor(3_000)
})

test('signed out with an unlinked printer, a redial never goes to Muon3D', async ({ page }) => {
  const asked: string[] = []
  page.on('request', request => { if (/\/v1\//.test(request.url())) asked.push(`${request.method()} ${new URL(request.url()).pathname}`) })
  const dials = await page.evaluate(() => (window as any).managedBle.counts.dials)
  // Whatever cleared the Bluetooth choice (a fallback, a printer switch), then the session ends and is dialled again.
  await page.evaluate(() => { (window as any).managedBle.forgetBluetooth(); (window as any).managedBle.cutSession() })
  await page.clock.runFor(20_000)
  expect(asked.filter(a => a.includes('/access') || a.includes('/endpoint'))).toEqual([])
  expect(await page.evaluate(() => (window as any).managedBle.counts.dials)).toBe(dials)
})
