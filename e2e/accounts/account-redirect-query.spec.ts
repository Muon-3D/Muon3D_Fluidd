/**
 * KAN-9488: with the accounts-host cut-over on, Control's /account/* redirect carries the query and the hash.
 * The data-export email link /account/privacy?export=<token> must reach the accounts host with its token, and
 * /account?return=... with its return. The accounts host is a fake page served by the test at <origin>/accounts.
 */
import { test, expect } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'
import { assetRecoverySource } from '../../vite.config.startup'

const PORT = Number(process.env.E2E_ACCOUNTS_PORT || 8092)
const ORIGIN = `http://localhost:${PORT}`
const ISS = `${ORIGIN}/accounts`

test.use({ signedIn: true })

test.beforeEach(async ({ page, account }) => {
  await serveConsoleHere(page, account, ORIGIN)
  await page.route(`${ISS}/account**`, route => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>accounts</title><main>accounts host</main>' }))
})

test('a data-export email link lands on the accounts host with its token intact', async ({ page }) => {
  const token = 'exp_Ab-1_x%2By%3D'
  const landed = page.waitForRequest(r => r.url().startsWith(`${ISS}/account/privacy`))
  await page.goto(`/account/privacy?export=${token}`)
  expect((await landed).url()).toBe(`${ISS}/account/privacy?export=${token}`)
  await expect(page.locator('main')).toHaveText('accounts host')
  expect(page.url()).toBe(`${ISS}/account/privacy?export=${token}`)
})

test('/account keeps its return and its hash', async ({ page }) => {
  const ret = encodeURIComponent('/boxwood-367a/files?dir=a b')
  await page.goto(`/account?return=${ret}#top`)
  await expect(page.locator('main')).toHaveText('accounts host')
  expect(page.url()).toBe(`${ISS}/account?return=${ret}#top`)
})

test('a printer-scoped account link preserves its section, query and fragment', async ({ page }) => {
  await page.goto('/boxwood-367a/account/devices?return=%2Fjobs#device')
  await expect(page.locator('main')).toHaveText('accounts host')
  expect(page.url()).toBe(`${ISS}/account/sessions?return=%2Fjobs#device`)
})

test('in-app navigation uses the target suffix and maps the old delete link', async ({ page }) => {
  await page.goto('/settings/appearance?stale=1#old')
  await expect(page.getByTestId('account-appearance')).toBeVisible()
  await page.evaluate(() => { void (document.querySelector('#app') as any).__vue__.$router.push('/account/delete?return=%2Fjobs') })
  await expect(page.locator('main')).toHaveText('accounts host')
  expect(page.url()).toBe(`${ISS}/account/privacy?return=%2Fjobs#delete`)
})

test('a lost file while the accounts host is answering cannot reload Control home', async ({ page }) => {
  // The page server may have no recovery script. Run the built recovery on the departing document.
  await page.addInitScript({ content: `(function () {
    ${assetRecoverySource}
    window.addEventListener('beforeunload', function () {
      setTimeout(function () {
        sessionStorage.setItem('failedDuringRedirect', 'yes')
        muonAssetRecovery({ now: Date.now, getStorage: function () { return sessionStorage }, location: location, history: history })
      }, 0)
    }, { once: true })
  })()` })
  await page.route(`${ISS}/account/privacy**`, async route => {
    await new Promise(resolve => setTimeout(resolve, 500))
    await route.fallback()
  })
  await page.goto('/account/privacy?export=fixture', { waitUntil: 'commit' })
  await expect(page.locator('main')).toHaveText('accounts host')
  expect(page.url()).toBe(`${ISS}/account/privacy?export=fixture`)
  expect(await page.evaluate(() => sessionStorage.getItem('failedDuringRedirect'))).toBe('yes')
  expect(await page.evaluate(() => sessionStorage.getItem('muon.assetReload'))).toBeNull()
})
