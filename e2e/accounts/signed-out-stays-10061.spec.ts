/**
 * KAN-10061: a signed-out visit stays on Control. The one silent `prompt=none` check answers `login_required` (accounts has
 * no browser session), and nothing then sends the visitor to accounts' sign-in page: only the Sign in button does.
 * Runs with the accounts sign-in flag on (playwright.accounts.config.ts); the accounts issuer is a fake.
 */
import type { Page, Request } from '@playwright/test'
import { test, expect } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'

const PORT = Number(process.env.E2E_ACCOUNTS_PORT || 8092)
const ORIGIN = `http://localhost:${PORT}`
const ISS = `${ORIGIN}/accounts`
const STAY_MS = Number(process.env.E2E_STAY_MS || 60000)

interface Fake { asked: URLSearchParams[], answers: URLSearchParams[] }

/** A fake accounts with no browser session: /authorize says login_required to a silent ask, and records both sides. */
async function noSession (page: Page): Promise<Fake> {
  const fake: Fake = { asked: [], answers: [] }
  await page.route(`${ISS}/authorize**`, route => {
    const q = new URL(route.request().url()).searchParams
    fake.asked.push(q)
    const back = new URLSearchParams(q.get('prompt') === 'none'
      ? { error: 'login_required', state: q.get('state')!, iss: ISS }
      : { code: 'code-1', state: q.get('state')!, iss: ISS })
    fake.answers.push(back)
    route.fulfill({ status: 303, headers: { location: `${ORIGIN}/?${back.toString()}` } })
  })
  await page.route(`${ISS}/token`, route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ access_token: 'issued-access', refresh_token: 'issued-refresh', token_type: 'Bearer', expires_in: 900 })
  }))
  return fake
}

/** Every top-level navigation the page makes, as its path. */
function watchNavigations (page: Page): string[] {
  const navs: string[] = []
  page.on('request', (request: Request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navs.push(new URL(request.url()).pathname)
  })
  return navs
}

test.beforeEach(async ({ page, account }) => {
  await serveConsoleHere(page, account, ORIGIN)
})

test('a fresh signed-out visit stays on Control for 60 s after one silent check', async ({ page, open }) => {
  test.setTimeout(STAY_MS + 300_000)
  const fake = await noSession(page)
  const navs = watchNavigations(page)
  await open('/')
  // The check really ran: accounts got exactly one silent /authorize and answered login_required.
  await expect.poll(() => fake.asked.length).toBe(1)
  expect(fake.asked[0].get('prompt')).toBe('none')
  expect(fake.answers[0].get('error')).toBe('login_required')
  // Other Control pages in the same tab, then the stay.
  for (const path of ['/library', '/settings', '/help']) {
    await page.goto(path)
    expect(page.url().startsWith(ORIGIN)).toBe(true)
  }
  await page.waitForTimeout(STAY_MS)

  expect(page.url().startsWith(ORIGIN)).toBe(true)
  expect(new URL(page.url()).pathname).not.toMatch(/sign-?in/)
  expect(fake.asked).toHaveLength(1)
  expect(navs.filter(path => /sign-?in/.test(path))).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('muon.cloud.token'))).toBeNull()
})

test('Sign in still works when clicked', async ({ page, open }) => {
  const { asked } = await noSession(page)
  await open('/')
  await expect.poll(() => asked.length).toBe(1)
  // Desktop has a Sign in button in the top bar; the phone's is in the More sheet of the tab bar.
  const signIn = page.locator('[data-tid="topbar-sign-in"]:visible').first()
  if (!await signIn.isVisible()) await page.getByTestId('tab-more').click()
  await expect(signIn).toBeVisible()
  await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/v1/me' && response.ok()),
    signIn.click()
  ])
  expect(asked).toHaveLength(2)
  expect(asked[1].has('prompt')).toBe(false)
  expect(asked[1].get('state')).not.toBe(asked[0].get('state'))
  // Signed in: the issued token is stored (the phone's avatar lives in the More sheet, so check the session itself).
  await expect.poll(() => page.evaluate(() => localStorage.getItem('muon.cloud.token'))).toBe('issued-access')
})
