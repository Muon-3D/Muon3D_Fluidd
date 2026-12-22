/** A password change on Accounts ends both Control sessions over the live console stream. */
import { test, expect, ready } from '../fixtures'
import { answerConsole, consoleState, type ConsoleState } from '../fakes/console'
import { MOCK_PORT, VITE_PORT } from '../ports'
import type { BrowserContext, Page } from '@playwright/test'

const ORIGIN = `http://localhost:${VITE_PORT}`

/** The sessions the fake console still honours, shared by both browsers. */
function fakeConsole () {
  const alive = new Set<string>()
  const account: ConsoleState = consoleState()
  // Resolved by the password change: what every other session's open stream waits for.
  let end!: (changer: string) => void
  const ended = new Promise<string>(resolve => { end = resolve })
  return { alive, account, ended, end, streams: new Set<string>() }
}

async function browser (context: BrowserContext, shared: ReturnType<typeof fakeConsole>, token: string) {
  // Signed in once per tab, as a person is. An init script runs on EVERY load, so a plain seed would sign the tab back in
  // on the signed-out page (the sign-out cleared the tokens, and /logout and /signed-out are loads): the page then saw a
  // signed-in account for a moment and went home ("/") before the console's 401 reached it. sessionStorage lives as long
  // as the tab, across those loads, so it marks the tab as seeded.
  await context.addInitScript(([url, access, refresh]) => {
    try {
      if (sessionStorage.getItem('e2e.seeded')) return
      sessionStorage.setItem('e2e.seeded', '1')
      localStorage.setItem('muon.cloud.url', url)
      localStorage.setItem('muon.cloud.token', access)
      localStorage.setItem('muon.cloud.refresh', refresh)
    } catch { /* an opaque document (a fulfilled redirect) has no storage: nothing to seed */ }
  }, [ORIGIN, token, `refresh-${token}`])
  await context.route('**/config.json', async route => {
    const response = await route.fetch()
    const config = await response.json()
    config.blacklist = [...(config.blacklist ?? []), 'localhost', '127.0.0.1']
    config.endpoints = [`http://localhost:${MOCK_PORT}`]
    await route.fulfill({ response, json: config })
  })
  await context.route(`${ORIGIN}/v1/**`, async route => {
    const auth = route.request().headers().authorization ?? ''
    // The printer poll (every 10 s) would also find the session ended; the fake keeps answering it, so only the focus check can.
    const polled = new URL(route.request().url()).pathname === '/v1/printers'
    if (!polled && !shared.alive.has(auth.replace('Bearer ', ''))) {
      return route.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: 'auth_session_ended' }) })
    }
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() === 'GET' && path === '/v1/me/session-events') {
      // The live push: open until the password changes, then `session_ended` and close. The session that made the
      // change is not signalled (its own answer says so), as the console does.
      shared.streams.add(auth)
      const changer = await shared.ended
      if (`Bearer ${changer}` === auth) return new Promise<void>(() => {})
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        headers: { 'access-control-allow-origin': '*' },
        body: 'event: session_ended\ndata: {"reason":"password_changed"}\n\n'
      })
    }
    if (request.method() === 'GET' && path === '/v1/me') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ account: { ...shared.account.account, display_name: 'Jack' }, endpoint_id: null, sign_in: { password: true, two_step: false, passkeys: 0, identities: [] } })
      })
    }
    if (request.method() === 'GET' && (path === '/v1/me/passkeys' || path === '/v1/me/identities' || path === '/v1/me/events')) {
      const key = path.split('/').pop()!
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ [key]: [] }) })
    }
    return answerConsole(route, shared.account)
  })
  // The refresh and the silent sign-in both say the session is over.
  await context.route(`${ORIGIN}/token`, route => route.fulfill({ status: 400, contentType: 'application/json', body: '{"error":"invalid_grant"}' }))
  await context.route(`${ORIGIN}/authorize**`, route => route.fulfill({ status: 400, contentType: 'application/json', body: '{"error":"login_required"}' }))
  // The console's /logout sends the browser back to /, which goes on to /signed-out.
  await context.route(`${ORIGIN}/logout`, route => route.fulfill({ status: 303, headers: { location: `${ORIGIN}/` } }))
}

async function openControl (page: Page) {
  await page.goto('/settings/appearance')
  await ready(page)
  await expect(page.getByTestId('account-appearance')).toBeVisible()
}

test.setTimeout(180_000)

/**
 * Signing out is a whole page load, not a route change: the console's /logout comes back to `/`, which boots Control
 * again and then goes on to /signed-out, and a session that ended elsewhere does `location.assign('/signed-out')`. On a
 * 2-core runner that boot re-fetches and transforms every module of the page, and /signed-out's own are compiled by
 * vite for the first time in the run, so it can take well over the default 15 s. The final state is what is asserted;
 * only the wait for it is longer.
 */
const PAGE_LOAD = { timeout: 90_000 }

test('a password change on Accounts signs out both, and each says so', async ({ page, browser: launcher }) => {
  const shared = fakeConsole()
  shared.alive.add('access-a').add('access-b')
  await browser(page.context(), shared, 'access-a')
  const contextB = await launcher.newContext({ baseURL: ORIGIN, colorScheme: 'dark', viewport: page.viewportSize() ?? undefined, hasTouch: false })
  try {
    await browser(contextB, shared, 'access-b')
    const other = await contextB.newPage()

    await openControl(page)
    await openControl(other)
    // The push can only reach a browser whose stream is open at the console.
    await expect.poll(() => [...shared.streams].sort()).toEqual(['Bearer access-a', 'Bearer access-b'])

    shared.alive.clear()
    shared.end('accounts-host')

    // A: to the signed-out page, with the reason.
    await expect(page.getByTestId('signed-out-page')).toBeVisible(PAGE_LOAD)
    await expect(page.getByTestId('signed-out-line')).toHaveText('You were signed out because your password changed.', PAGE_LOAD)

    // B: nobody looked at it, no focus, no click: the stream told it, and it says why.
    await expect(other.getByTestId('signed-out-page')).toBeVisible(PAGE_LOAD)
    await expect(other.getByTestId('signed-out-line')).toHaveText('You were signed out because your password changed.', PAGE_LOAD)
  } finally {
    await contextB.close()
  }
})
