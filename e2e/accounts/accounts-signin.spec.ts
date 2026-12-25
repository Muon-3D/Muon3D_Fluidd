/**
 * KAN-7197: Control signs in through accounts.muon3d.com (code + PKCE S256). Runs against a vite built with
 * VITE_CONTROL_ACCOUNTS_SIGNIN=true on this origin (playwright.accounts.config.ts); the accounts issuer is a fake
 * served by the test at <origin>/accounts.
 */
import type { Page } from '@playwright/test'
import { createHash } from 'node:crypto'
import { test, expect, PRINTER, ready } from '../fixtures'
import { serveConsoleHere } from '../fakes/console'
import { ACCOUNTS_HEADERS } from '../fakes/accounts'
import { expectNoA11yViolations } from '../a11y'
import { useAppearance } from '../theme'

const PORT = Number(process.env.E2E_ACCOUNTS_PORT || 8092)
const ORIGIN = `http://localhost:${PORT}`
const ISS = `${ORIGIN}/accounts`

interface Seen { authorize: URLSearchParams[], token: URLSearchParams[] }

/** What the fake issuer does with each /authorize: `answer` returns the query of the redirect back. */
async function fakeAccounts (page: Page, answer: (q: URLSearchParams, n: number) => Record<string, string>): Promise<Seen> {
  const seen: Seen = { authorize: [], token: [] }
  await page.route(`${ISS}/authorize**`, route => {
    const q = new URL(route.request().url()).searchParams
    seen.authorize.push(q)
    const back = new URLSearchParams(answer(q, seen.authorize.length))
    route.fulfill({ status: 303, headers: { ...ACCOUNTS_HEADERS, location: `${ORIGIN}/?${back.toString()}` } })
  })
  await page.route(`${ISS}/token`, route => {
    seen.token.push(new URLSearchParams(route.request().postData() ?? ''))
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ access_token: 'issued-access', refresh_token: 'issued-refresh', token_type: 'Bearer', expires_in: 900 }) })
  })
  return seen
}

test.beforeEach(async ({ page, account }) => {
  await serveConsoleHere(page, account, ORIGIN)
})

/** Every navigation of the page itself, as its path: a hidden frame's do not count. */
function watchNavigations (page: Page): string[] {
  const navs: string[] = []
  page.on('request', request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navs.push(new URL(request.url()).pathname)
  })
  return navs
}

const granted = (q: URLSearchParams) => ({ code: 'code-1', state: q.get('state')!, iss: ISS })
const tokens = (page: Page) => page.evaluate(() => ({ access: localStorage.getItem('muon.cloud.token'), refresh: localStorage.getItem('muon.cloud.refresh') }))

test('with no session, Control asks accounts beside the page (prompt=none) and is signed in without leaving it', async ({ page, open }) => {
  const seen = await fakeAccounts(page, granted)
  const navs = watchNavigations(page)
  await open('/')
  await expect.poll(async () => (await tokens(page)).access).toBe('issued-access')
  expect((await tokens(page)).refresh).toBe('issued-refresh')
  const q = seen.authorize[0]
  expect(q.get('prompt')).toBe('none')
  expect(q.get('client_id')).toBe('fluidd')
  expect(q.get('code_challenge_method')).toBe('S256')
  expect(q.get('redirect_uri')).toBe(`${ORIGIN}/`)
  expect(q.has('nonce')).toBe(false)
  expect(q.get('scope') ?? '').not.toContain('openid')
  // The code is redeemed at accounts with the verifier whose S256 is the challenge, and nothing is left in storage.
  expect(seen.token).toHaveLength(1)
  const verifier = seen.token[0].get('code_verifier')!
  expect(createHash('sha256').update(verifier).digest('base64url')).toBe(q.get('code_challenge'))
  expect(seen.token[0].get('client_id')).toBe('fluidd')
  const stored = await page.evaluate(() => JSON.stringify({ ...sessionStorage }) + JSON.stringify({ ...localStorage }))
  expect(stored).not.toContain(verifier)
  // KAN-13770: one load, and code, state and iss were never in this page's address.
  expect(navs).toEqual([`${PRINTER}/`])
  expect(page.url()).not.toMatch(/[?&](code|state|iss)=/)
  await expect.poll(() => page.frames().length).toBe(1)
})

test('an address keeps its query and fragment while accounts is asked', async ({ page }) => {
  const seen = await fakeAccounts(page, granted)
  await page.goto('/?view=list#card')
  await expect.poll(async () => (await tokens(page)).access).toBe('issued-access')
  expect(seen.authorize).toHaveLength(1)
  expect(new URL(page.url()).hash).toBe('#card')
})

test('login_required leaves Control signed out, and accounts is asked only once', async ({ page, open }) => {
  const seen = await fakeAccounts(page, q => ({ error: 'login_required', state: q.get('state')!, iss: ISS }))
  await open('/')
  await expect.poll(() => seen.authorize.length).toBe(1)
  await page.waitForTimeout(1500)
  expect(seen.authorize).toHaveLength(1)
  expect(seen.authorize[0].get('prompt')).toBe('none')
  expect(page.url().startsWith(ORIGIN)).toBe(true)
  expect((await tokens(page)).access).toBeNull()
})

test('an answer with the wrong state redeems nothing', async ({ page, open }) => {
  const seen = await fakeAccounts(page, () => ({ code: 'code-1', state: 'not-ours', iss: ISS }))
  await open('/')
  await expect.poll(() => seen.authorize.length).toBe(1)
  await expect.poll(() => page.frames().length).toBe(1)
  expect(seen.token).toHaveLength(0)
  expect((await tokens(page)).access).toBeNull()
})

test('a return from the wrong issuer redeems nothing', async ({ page, open }) => {
  // The person's own trip: the tab has asked in the background already.
  await page.addInitScript(() => sessionStorage.setItem('muon.cloud.silent', '1'))
  const seen = await fakeAccounts(page, q => ({ code: 'code-1', state: q.get('state')!, iss: 'https://control.muon3d.com' }))
  await open('/')
  const signIn = page.locator('[data-tid="topbar-sign-in"]:visible').first()
  if (!await signIn.isVisible()) await page.getByTestId('tab-more').click()
  await Promise.all([
    page.waitForURL(url => url.searchParams.get('code') === 'code-1', { waitUntil: 'commit' }),
    signIn.click()
  ])
  expect(seen.authorize).toHaveLength(1)
  await expect.poll(() => page.evaluate(async (stateModule) => {
    const { cloudState } = await import(stateModule)
    return cloudState.error
  }, '/src/services/muon-cloud/state.ts')).toBe('That sign-in came from the wrong place. Sign in again.')
  await expect.poll(() => page.url()).not.toContain('code=')
  expect(seen.token).toHaveLength(0)
  expect((await tokens(page)).access).toBeNull()
})

for (const theme of ['dark', 'light'] as const) {
  test.describe(theme, () => {
    test.beforeEach(async ({ page }) => {
      await useAppearance(page, theme)
    })

    test('2.2 Sign in lands on the accounts authorize and returns signed in', async ({ page }) => {
      // Simulate a tab that has already tried silent sign-in so the request must come from the click.
      await page.addInitScript(() => sessionStorage.setItem('muon.cloud.silent', '1'))
      const seen = await fakeAccounts(page, granted)
      await page.goto('/')
      await ready(page)
      const signIn = page.getByTestId('topbar-sign-in')
      await expect(signIn).toBeVisible()
      await expectNoA11yViolations(page, { include: '[data-tid="topbar-sign-in"]' })

      const [authorize, me] = await Promise.all([
        page.waitForRequest(request => request.url().startsWith(`${ISS}/authorize?`)),
        page.waitForResponse(response => new URL(response.url()).pathname === '/v1/me' && response.ok()),
        signIn.click()
      ])
      expect(authorize.isNavigationRequest()).toBe(true)
      expect(await me.json()).toMatchObject({
        staff_roles: [],
        beta: { member: false, since: null },
        orgs: [],
        passkey_prompt: 'hidden',
        email_verified: true
      })
      await expect(page.getByTestId('account')).toBeVisible()
      expect(seen.authorize).toHaveLength(1)
      expect(seen.authorize[0].get('client_id')).toBe('fluidd')
      expect(seen.authorize[0].has('prompt')).toBe(false)
      await expectNoA11yViolations(page, { include: '[data-tid="account"]' })
    })

    test('2.7 an id from https://accounts.muon3d.com is accepted', async ({ page }) => {
      const seen = await fakeAccounts(page, q => ({ ...granted(q), iss: 'https://accounts.muon3d.com' }))
      await page.goto('/')
      await expect(page.getByTestId('account')).toBeVisible()
      expect(seen.token).toHaveLength(1)
      expect(seen.token[0].get('client_id')).toBe('fluidd')
      await expectNoA11yViolations(page, { include: '[data-tid="account"]' })
    })
  })
}
