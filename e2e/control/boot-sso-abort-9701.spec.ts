/**
 * KAN-9701: Control never waits on silent sign-in at start-up. A browser (the Claude desktop pane) can abort the
 * return from /authorize; the page must still mount signed out, drop its loader in under 2 s, and ask /authorize
 * once per tab, not again on a reload.
 */
import type { Page } from '@playwright/test'
import { test, expect } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'
import { VITE_PORT } from '../ports'

const ORIGIN = `http://localhost:${VITE_PORT}`

/** `/authorize` the way the pane treats it: the request is aborted (or never answered). */
async function authorizeBehaves (page: Page, how: 'abort' | 'hang') {
  const seen: string[] = []
  await page.route(`${ORIGIN}/authorize**`, route => {
    seen.push(route.request().url())
    if (how === 'abort') return route.abort('aborted')
    // never answered: the request stays open for the whole test
  })
  return seen
}

for (const how of ['abort', 'hang'] as const) {
  test(`with /authorize ${how === 'abort' ? 'aborted' : 'never answered'}, Control mounts signed out in under 2 s and asks once`, async ({ page, account }) => {
    await serveConsoleHere(page, account, ORIGIN)
    const seen = await authorizeBehaves(page, how)

    // Warm the browser cache with one load, so the timing below is the start-up, not a cold dev server.
    await page.goto('/')
    await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: 60_000 })
    await page.evaluate(() => sessionStorage.clear())
    seen.length = 0

    const started = Date.now()
    await page.goto('/', { waitUntil: 'commit' })
    await expect(page.getByRole('main').first()).toBeVisible({ timeout: 2000 })
    await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: 2000 })
    expect(Date.now() - started).toBeLessThan(2000)

    // Signed out, honestly: no token, no code in the address.
    expect(page.url()).not.toMatch(/code=|token/)
    const stored = await page.evaluate(() => ({ access: localStorage.getItem('muon.cloud.token'), refresh: localStorage.getItem('muon.cloud.refresh') }))
    expect(stored).toEqual({ access: null, refresh: null })

    // The tab's marker is set, so a reload inside it does not ask again.
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('muon.cloud.silent'))).toBe('1')
    expect(seen.length).toBeLessThanOrEqual(1)
    const first = seen.length
    await page.reload({ waitUntil: 'commit' })
    await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: 5000 })
    await page.waitForTimeout(500)
    expect(seen).toHaveLength(first)
  })
}

test('exactly one /authorize is asked on a fresh tab, and the page is up without waiting for it', async ({ page, account }) => {
  await serveConsoleHere(page, account, ORIGIN)
  const seen = await authorizeBehaves(page, 'abort')
  await page.goto('/')
  await expect(page.locator('#muon-loader')).toHaveCount(0, { timeout: 60_000 })
  await expect.poll(() => seen.length).toBe(1)
  await page.waitForTimeout(500)
  expect(seen).toHaveLength(1)
})
