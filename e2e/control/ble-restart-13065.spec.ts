/**
 * KAN-13065: restarting the whole printer over Bluetooth. The page asks the printer through muon-link, shows its
 * refusal, and offers nothing on a printer that is too old to be asked.
 *
 * Nobody is signed in. The radio and the wasm client are faked at their edges (e2e/fakes/blePair.ts).
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { MAPLE, setPairingGate, useNearbyPrinters } from '../fakes/blePair'
import { usePrinter, PRESETS } from './printer'

test.use({ signedIn: false, serviceWorkers: 'block' })

type Fake = Record<string, any>

const heat = (nozzle: number, bed: number) => ({ extruder: { temperature: nozzle || 24, target: nozzle }, heater_bed: { temperature: bed || 24, target: bed } })
const COLD = heat(0, 0)
const HOT = heat(210, 60)
const fake = (page: Page, set: (s: Fake) => void) => page.evaluate(`(${set})(window.__e2ePair)`)
const restarts = (page: Page) => page.evaluate(() => (window as any).__e2ePair.restarts ?? [])

/** `owner`: this device is the printer's owner's, so muon-link refuses it nothing. */
async function openSystem (page: Page, before: Fake, owner = false, heaters = COLD) {
  // The shared stand-in is mid-print. A restart is offered only of an idle, cold printer (KAN-13065).
  await usePrinter(page, { ...PRESETS.idleHomed(), ...heaters }, { ticks: false })
  await useNearbyPrinters(page, MAPLE, { advertise: true, ...(owner ? {} : { ownerOnly: 'after-160' as const }) })
  await page.addInitScript(before => { Object.assign((window as any).__e2ePair, before) }, before)
  await page.goto('/')
  await ready(page)
  await page.getByRole('button', { name: 'Look nearby' }).click()
  await setPairingGate(page, true)
  await expect(page.getByTestId('found-pair-bluetooth')).toBeVisible()
  await page.getByRole('button', { name: 'Pair over Bluetooth', exact: true }).click()
  await expect(page).toHaveURL(/maple-e5ca(\/|$)/, { timeout: 30_000 })
  const printer = `/${new URL(page.url()).pathname.split('/')[1]}`
  await page.evaluate(async to => {
    const { default: router } = await import(/* @vite-ignore */ /* eslint-disable-line import/no-absolute-path */ '/src/router/index.ts')
    await router.push(to)
  }, `${printer}/system`)
  await expect(page.getByTestId('system-restart')).toBeVisible({ timeout: 30_000 })
}

test('over Bluetooth the printer is asked through muon-link, and its refusal is shown', async ({ page }) => {
  const message = 'Pair this device with the printer first, or restart it from its home network.'
  await openSystem(page, { level: 0, components: ['muon_restart'], restart: { status: 403, body: { detail: { code: 'paired_only', message } } } })
  await page.getByTestId('system-reboot').click()
  await page.waitForTimeout(700)
  await page.getByTestId('system-question-yes').click()
  const run = page.getByTestId('system-run-computer')
  await expect(run).toContainText(message)
  expect(await restarts(page)).toEqual(['POST /muon-link/restart 0'])

  await fake(page, s => { s.restart = { status: 202, body: { restarting: true, starts_in_s: 2 } } })
  // The answer's line has moved the rows: a press counts once they have stood still.
  await page.waitForTimeout(700)
  await page.getByTestId('system-reboot').click()
  await page.waitForTimeout(700)
  await page.getByTestId('system-question-yes').click()
  await expect(run).toHaveAttribute('data-phase', 'running')
  await expect(run).toContainText('Usually 1 to 2 minutes')
})

test('a printer that is too old to be asked says where it can be done, and nothing is sent', async ({ page }) => {
  await openSystem(page, { level: 0 })
  for (const [row, button] of [['computer', 'system-reboot'], ['shutdown', 'system-shutdown']]) {
    await expect(page.getByTestId(`system-refused-${row}`)).toHaveText('At the printer or on its Wi-Fi')
    await expect(page.getByTestId(button)).toBeDisabled()
  }
  expect(await restarts(page)).toEqual([])
})

test("on such a printer its owner's device keeps both, because the printer names it as the owner's", async ({ page }) => {
  await openSystem(page, { level: 0 }, true)
  await expect(page.getByTestId('system-reboot')).toBeEnabled({ timeout: 20_000 })
  await expect(page.getByTestId('system-shutdown')).toBeEnabled()
  await expect(page.getByTestId('system-refused-computer')).toHaveCount(0)
  expect(await restarts(page), 'nothing is sent before it is asked for').toEqual([])
})

test('KAN-15200: a hot printer is asked about over Bluetooth, with the nozzle\'s temperature, and No sends nothing', async ({ page }) => {
  await openSystem(page, { level: 0, components: ['muon_restart'] }, true, HOT)
  await page.getByTestId('system-reboot').click()
  await expect(page.getByTestId('system-question')).toContainText('The nozzle is still at')
  await page.getByTestId('system-question-no').click()
  expect(await restarts(page)).toEqual([])
})
