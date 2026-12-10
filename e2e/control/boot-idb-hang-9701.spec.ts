/**
 * KAN-9701 (the real cause): the browser-only printers database (IndexedDB 'muon3d-foreign-printers') can hang
 * forever without a single event (a pending delete, a connection elsewhere that never closes). Start-up used to
 * wait for it before mounting, so the loader stayed at 0.8. Control must mount without it, under 2 s, with
 * /authorize also aborted.
 */
import { test, expect } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'
import { VITE_PORT } from '../ports'

const ORIGIN = `http://localhost:${VITE_PORT}`

test('with the foreign printers database never answering, Control still mounts in under 2 s and signed out', async ({ page, account }) => {
  await serveConsoleHere(page, account, ORIGIN)
  const authorize: string[] = []
  await page.route(`${ORIGIN}/authorize**`, route => {
    authorize.push(route.request().url())
    return route.abort('aborted')
  })
  await page.addInitScript(() => {
    const real = indexedDB.open.bind(indexedDB)
    // A request that never fires success, error, blocked or upgradeneeded.
    indexedDB.open = ((name: string, version?: number) => name === 'muon3d-foreign-printers' ? ({ result: undefined, error: null } as unknown as IDBOpenDBRequest) : real(name, version)) as typeof indexedDB.open
  })

  // Warm the browser cache so the timing below is start-up, not a cold dev server.
  await page.goto('/')
  await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: 60_000 })
  await page.evaluate(() => sessionStorage.clear())
  authorize.length = 0

  const started = Date.now()
  await page.goto('/', { waitUntil: 'commit' })
  await expect(page.getByRole('main').first()).toBeVisible({ timeout: 2000 })
  await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: 2000 })
  expect(Date.now() - started).toBeLessThan(2000)
  expect(page.url()).not.toMatch(/code=|token/)
  const stored = await page.evaluate(() => ({ access: localStorage.getItem('muon.cloud.token'), refresh: localStorage.getItem('muon.cloud.refresh') }))
  expect(stored).toEqual({ access: null, refresh: null })
  expect(authorize.length).toBeLessThanOrEqual(1)
})
