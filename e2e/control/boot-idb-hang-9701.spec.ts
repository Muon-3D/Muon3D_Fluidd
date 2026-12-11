/**
 * KAN-9701 (the real cause): the browser-only printers database (IndexedDB 'muon3d-foreign-printers') can hang
 * forever without a single event (a pending delete, a connection elsewhere that never closes). Start-up used to
 * wait for it before mounting, so the loader stayed at 0.8. Control must mount without it, with /authorize also
 * aborted.
 *
 * The bar is relative, not an absolute 2 s: on the vite dev server (CI runs it, loaded, in 9 shards) even a normal
 * boot takes 0.9-1.8 s locally and 2.2-4.4 s and more in CI (run 48563325841; develop base median 1585 ms desktop, 1738 ms phone), so an absolute
 * 2 s fails on runner noise. A second boot in the same test is also about 0.5-0.8 s slower than the first even when
 * both are normal, so the hung boot is judged A-B-A: warm-up (discarded), normal boot, hung boot, normal boot. The
 * hung boot must be within 1 s of the mean of the two normal ones and under a hard ceiling (the bug was a loader
 * stuck for 60 s). Measured locally, hang boot median 1547 ms desktop, 1538 ms phone. The 2 s goal stays for the
 * production build (KAN-9701).
 */
import { test, expect } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'
import { VITE_PORT } from '../ports'

// Every timed load uses the same Vite/module-cache path, including after the warm-up.
test.use({ serviceWorkers: 'block' })

const ORIGIN = `http://localhost:${VITE_PORT}`
/** Hard ceiling for the hung boot, in ms (the bug was 60 s and more). */
const HUNG_CAP_MS = 15_000
/** A normal boot is only measured, so it may take as long as CI's dev server needs. */
const NORMAL_WAIT_MS = 30_000

test('with the foreign printers database never answering, Control still mounts promptly (within 1 s of the normal boots around it) and signed out', async ({ page, account }) => {
  await serveConsoleHere(page, account, ORIGIN)
  const authorize: string[] = []
  await page.route(`${ORIGIN}/authorize**`, route => {
    authorize.push(route.request().url())
    return route.abort('aborted')
  })
  await page.addInitScript(() => {
    // Record readiness inside the browser so Playwright polling and IPC do not enter the boot budget.
    const observer = new MutationObserver(() => {
      const main = document.querySelector('main, [role="main"]')
      if (!main || document.getElementById('muon-loader') || !main.getClientRects().length) return
      performance.mark('e2e:boot-ready')
      observer.disconnect()
    })
    observer.observe(document, { childList: true, subtree: true, attributes: true })

    const real = indexedDB.open.bind(indexedDB)
    const hang = () => localStorage.getItem('muon.test.idb-hang') === '1'
    // While the flag is set: a request that never fires success, error, blocked or upgradeneeded.
    indexedDB.open = (name: string, version?: number) => {
      if (!hang() || name !== 'muon3d-foreign-printers') return real(name, version)
      performance.mark('e2e:foreign-idb-held')
      return { result: undefined, error: null } as unknown as IDBOpenDBRequest
    }
  })

  const bootMs = async (limit: number) => {
    await page.evaluate(async () => {
      // Finish the previous document's idle work before beginning the next measured navigation.
      const { prefetchRoutes } = await import(/* @vite-ignore */ ['', 'src', 'services', 'startup', 'idle.ts'].join('/'))
      await prefetchRoutes()
      sessionStorage.clear()
    })
    await page.goto('/', { waitUntil: 'commit' })
    await expect(page.getByRole('main').first()).toBeVisible({ timeout: limit })
    await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: limit })
    const readyAt = await page.evaluate(() => performance.getEntriesByName('e2e:boot-ready', 'mark')[0]?.startTime)
    expect(readyAt).toBeDefined()
    return readyAt!
  }

  // Warm-up (discarded): the cold dev-server compile is not part of the timing.
  await page.goto('/')
  await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: 60_000 })
  const baseline1 = await bootMs(NORMAL_WAIT_MS)

  await page.evaluate(() => localStorage.setItem('muon.test.idb-hang', '1'))
  authorize.length = 0
  const hung = await bootMs(HUNG_CAP_MS)
  await expect.poll(() => page.evaluate(() => performance.getEntriesByName('e2e:foreign-idb-held').length)).toBeGreaterThan(0)
  expect(page.url()).not.toMatch(/code=|token/)
  const stored = await page.evaluate(() => ({ access: localStorage.getItem('muon.cloud.token'), refresh: localStorage.getItem('muon.cloud.refresh') }))
  expect(stored).toEqual({ access: null, refresh: null })
  expect(authorize.length).toBeLessThanOrEqual(1)

  // A-B-A: a second normal boot after the hung one.
  await page.evaluate(() => localStorage.removeItem('muon.test.idb-hang'))
  const baseline2 = await bootMs(NORMAL_WAIT_MS)
  expect(hung).toBeLessThanOrEqual((baseline1 + baseline2) / 2 + 1000)
  expect(hung).toBeLessThan(HUNG_CAP_MS)
})
