/**
 * KAN-13065: restarting the whole printer over Bluetooth. The page asks the printer through muon-link, shows its
 * refusal, and offers nothing on a printer that is too old to be asked.
 *
 * Nobody is signed in. The radio and the wasm client are faked at their edges (e2e/fakes/blePair.ts).
 */
import type { Page } from '@playwright/test'
import { test, expect, ready } from '../fixtures'
import { MAPLE, setPairingGate, useNearbyPrinters } from '../fakes/blePair'

test.use({ signedIn: false, serviceWorkers: 'block' })

type Fake = Record<string, any>
const fake = (page: Page, set: (s: Fake) => void) => page.evaluate(`(${set})(window.__e2ePair)`)
const restarts = (page: Page) => page.evaluate(() => (window as any).__e2ePair.restarts ?? [])

async function openSystem (page: Page, before: Fake) {
  await useNearbyPrinters(page, MAPLE, { advertise: true, ownerOnly: 'after-160' })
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
  await page.getByRole('dialog').getByTestId('confirm-ok').last().click()
  const run = page.getByTestId('system-run-computer')
  await expect(run).toContainText(message)
  expect(await restarts(page)).toEqual(['POST /muon-link/restart 0'])

  await fake(page, s => { s.restart = { status: 202, body: { restarting: true, starts_in_s: 2 } } })
  await page.getByTestId('system-reboot').click()
  await page.getByRole('dialog').getByTestId('confirm-ok').last().click()
  await expect(run).toHaveAttribute('data-phase', 'running')
  await expect(run).toContainText('Usually 1 to 2 minutes')
})

test('a printer that is too old to be asked says where it can be restarted, and nothing is sent', async ({ page }) => {
  await openSystem(page, { level: 0 })
  await expect(page.getByTestId('system-refused-computer')).toContainText('At the printer or on its Wi-Fi')
  await expect(page.getByTestId('system-reboot')).toBeDisabled()
  expect(await restarts(page)).toEqual([])
})
