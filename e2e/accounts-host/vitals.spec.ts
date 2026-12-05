import { errors, expect, test, type Page, type Request } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { AccountsFake, serveAccounts } from '../fakes/accounts'
import { forEachTheme } from './themes'

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }
const release = `${pkg.version}-${(process.env.GITHUB_SHA ?? 'dev').slice(0, 7)}`
const isBeacon = (request: Request) =>
  request.method() === 'POST' && new URL(request.url()).pathname === '/v1/client-events'

function hide (page: Page) {
  return page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

async function expectNoBeaconOnHide (page: Page) {
  const request = page.waitForRequest(isBeacon, { timeout: 1000 })
  await hide(page)
  await expect(request).rejects.toBeInstanceOf(errors.TimeoutError)
}

forEachTheme(() => {
  test('13 hiding the page sends one client-events beacon with only the allowed keys', async ({ page }) => {
    const fake = new AccountsFake()
    await serveAccounts(page, fake)
    await page.goto('/legal/privacy?from=signup#example')
    await expect(page.getByText('MUON3D', { exact: true })).toBeVisible()

    const request = page.waitForRequest(isBeacon)
    await hide(page)
    expect((await request).headers().referer).toBeUndefined()
    await expect.poll(() => fake.clientEvents, { timeout: 5000 }).toHaveLength(1)
    const event = fake.clientEvents[0] as Record<string, unknown>
    expect(event).toEqual({
      surface: 'accounts',
      version: release,
      route_template: '/legal/:doc',
      lcp_ms: event.lcp_ms,
      inp_ms: null,
      cls: event.cls,
      errors: 0
    })
    for (const value of [event.lcp_ms, event.cls]) {
      if (value !== null) expect(typeof value).toBe('number')
    }
    expect(release).toMatch(/^[A-Za-z0-9._+-]{1,40}$/)

    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expectNoBeaconOnHide(page)
  })

  test('13 no beacon when muon3d.reports is off', async ({ page }) => {
    const fake = new AccountsFake()
    await serveAccounts(page, fake)
    await page.goto('/signin')
    await expect(page.getByText('MUON3D', { exact: true })).toBeVisible()
    await page.evaluate(() => localStorage.setItem('muon3d.reports', 'off'))

    await expectNoBeaconOnHide(page)
    expect(fake.clientEvents).toEqual([])

    // A fresh load with reporting on proves the opt-out caused the silence.
    await page.evaluate(() => localStorage.setItem('muon3d.reports', 'on'))
    await page.reload()
    await expect(page.getByText('MUON3D', { exact: true })).toBeVisible()
    const request = page.waitForRequest(isBeacon)
    await hide(page)
    expect((await request).headers().referer).toBeUndefined()
    await expect.poll(() => fake.clientEvents, { timeout: 5000 }).toHaveLength(1)
  })
})
