/**
 * KAN-13770: Control asks accounts in a hidden frame whether the person is signed in there. Whether that works is the
 * browser's to say (the cookie of another address of the same site, frame headers on a redirect, reading the frame's
 * address), so it is tried in all three, with the built Control and the headers accounts really sends (sites.mjs).
 */
import { test, expect, type Page } from '@playwright/test'

const CONTROL = 'https://control.muon3d.com'
const ACCOUNTS = 'https://accounts.muon3d.com'
const ADDRESS = '/?view=list#card'

/** Every document the page itself loads, as its path. */
function watchLoads (page: Page): string[] {
  const loads: string[] = []
  page.on('request', request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads.push(new URL(request.url()).pathname)
  })
  return loads
}

/** The questions put to accounts. */
function watchQuestions (page: Page): string[] {
  const asked: string[] = []
  page.on('request', request => {
    if (request.url().startsWith(`${ACCOUNTS}/authorize`)) asked.push(new URL(request.url()).searchParams.get('prompt') ?? '')
  })
  return asked
}

/**
 * Waits until the page has asked for nothing and had no answer for a second (KAN-14084). The hidden frame's page is
 * taken away with its own files still on their way, and Firefox gives up a reload that starts into the end of that
 * (NS_BINDING_ABORTED). Playwright's 'networkidle' is no help: the page reached it once already.
 */
function watchRest (page: Page): () => Promise<void> {
  let last = Date.now()
  const stir = () => { last = Date.now() }
  for (const event of ['request', 'requestfinished', 'requestfailed'] as const) page.on(event, stir)
  return () => expect.poll(() => Date.now() - last, { timeout: 30_000 }).toBeGreaterThan(1000)
}

const token = (page: Page) => page.evaluate(() => localStorage.getItem('muon.cloud.token'))
const signedIn = (page: Page) => page.locator('[data-tid="account"]')
const signedOut = (page: Page) => page.locator('[data-tid="topbar-sign-in"]')

test('somebody signed in at accounts is signed in here after one load, at the same address', async ({ page }) => {
  await page.goto(`${ACCOUNTS}/stand-in?session=1`)
  const loads = watchLoads(page)
  const asked = watchQuestions(page)
  await page.goto(CONTROL + ADDRESS)
  await expect(signedIn(page)).toBeVisible()
  expect(await token(page)).toBe('issued-access')
  expect(asked).toEqual(['none'])
  expect(loads).toEqual(['/'])
  expect(page.url()).toBe(CONTROL + ADDRESS)
  await expect.poll(() => page.frames().length).toBe(1)
})

test('the same where the console keeps the session in a cookie: no token reaches the page', async ({ page }) => {
  await page.goto(`${CONTROL}/stand-in?bff=1`)
  await page.goto(`${ACCOUNTS}/stand-in?session=1`)
  const loads = watchLoads(page)
  await page.goto(CONTROL + ADDRESS)
  await expect(signedIn(page)).toBeVisible()
  expect(await token(page)).toBeNull()
  expect(loads).toEqual(['/'])
  expect(page.url()).toBe(CONTROL + ADDRESS)
})

test('somebody signed in nowhere stays signed out, and is asked about once', async ({ page }) => {
  const loads = watchLoads(page)
  const asked = watchQuestions(page)
  const atRest = watchRest(page)
  await page.goto(CONTROL + ADDRESS)
  await expect(signedOut(page)).toBeVisible()
  await expect.poll(() => asked).toEqual(['none'])
  await expect.poll(() => page.frames().length).toBe(1)
  await atRest()
  await page.reload()
  await expect(signedOut(page)).toBeVisible()
  await page.waitForTimeout(1000)
  expect(asked).toEqual(['none'])
  expect(loads).toEqual(['/', '/'])
  expect(await token(page)).toBeNull()
})

test('accounts that does not answer is asked once more when the page is seen again', async ({ page }) => {
  await page.goto(`${ACCOUNTS}/stand-in?session=1&silent=1`)
  const loads = watchLoads(page)
  const asked = watchQuestions(page)
  await page.goto(CONTROL + ADDRESS)
  await expect(signedOut(page)).toBeVisible()
  // Five seconds without an answer, and the frame is gone.
  await expect.poll(() => asked.length).toBe(1)
  await expect.poll(() => page.frames().length, { timeout: 15_000 }).toBe(1)
  await page.waitForTimeout(500)
  await expect(signedOut(page)).toBeVisible()
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')) })
  await expect(signedIn(page)).toBeVisible()
  expect(asked).toEqual(['none', 'none'])
  expect(loads).toEqual(['/'])
})
