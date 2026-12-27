import { expect, test, type Page } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'
import { forEachTheme } from './themes'

const account = { email: 'tester@example.test', name: 'Test Person', password: 'fixture-password', twoStep: false, passkeys: [], verified: true }
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true })
const digit = (page: Page, index: number) => field(page, `Digit ${index} of 6`)

async function open (page: Page, path: string, setup?: (state: AccountsFake) => void) {
  const state = new AccountsFake()
  state.accounts.push({ ...account })
  setup?.(state)
  await serveAccounts(page, state)
  await page.goto(path)
  return state
}

/** Walk /signin to the 4.1 screen. */
async function askForLink (page: Page, path = '/signin?client=fluidd', setup?: (state: AccountsFake) => void) {
  const state = await open(page, path, setup)
  await field(page, 'Email').fill(account.email)
  await button(page, 'Continue').click()
  await button(page, 'Email me a sign-in link instead').click()
  return state
}

function linkCases () {
  test.use({ actionTimeout: 12_000 })
  test.beforeEach(async ({ page }) => {
    await page.route('**/vendor/muon3d-scenes/element.js', route => route.abort())
  })

  // The theme hook audits the page after each test. Let both phases of the out-in transition finish
  // first so opacity does not skew the contrast it measures.
  test.afterEach(async ({ page }, info) => {
    if (info.status !== 'passed') return
    await page.getByRole('main').evaluate(async element => {
      for (let phase = 0; phase < 2; phase++) {
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
        const animations = element.getAnimations({ subtree: true })
          .filter(animation => animation.effect?.getComputedTiming().endTime !== Infinity)
        await Promise.allSettled(animations.map(animation => animation.finished))
      }
    })
  })

  test('4.1 asks for the link, shows the chip, code boxes and a disabled resend countdown', async ({ page }) => {
    const state = await askForLink(page)
    await expect(title(page, 'Check your email')).toBeVisible()
    await expect(page.locator('.link-sent .auth-button--secondary')).toHaveCSS('height', page.viewportSize()!.width < 768 ? '50px' : '44px')
    expect(state.linkRequests).toEqual([{ email: account.email, client_id: 'fluidd' }])
    await expect(page.getByText(account.email)).toBeVisible()
    await expect(page.getByText('We sent a sign-in link and a 6-digit code. The link works once, for 15 minutes.')).toBeVisible()
    await expect(page.getByRole('group', { name: '6-digit code' })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Resend in/ })).toHaveAttribute('aria-disabled', 'true')
  })

  test('4.1 a correct code signs in and hands off', async ({ page }) => {
    const state = await askForLink(page)
    await digit(page, 1).focus()
    await page.keyboard.type('123456')
    await expect.poll(() => state.handoffs.length).toBe(1)
    expect(new URL(state.handoffs[0]).searchParams.get('next')).toBe('/account')
  })

  test('4.1 a wrong code and a burned code show their copy', async ({ page }) => {
    await askForLink(page)
    await digit(page, 1).focus()
    await page.keyboard.type('000000')
    await expect(page.getByText("That code didn't work. Check it and try again.")).toBeVisible()
    await digit(page, 1).focus()
    await page.keyboard.type('999999')
    await expect(page.getByText("That code can't be used any more. Send a new one.")).toBeVisible()
    await expect(button(page, 'Send again')).toBeEnabled()
  })

  test('4.5′ the link opened on another device turns the screen into the code-only view', async ({ page }) => {
    await askForLink(page, '/signin?client=fluidd', state => { state.linkState = 'used' })
    await expect(title(page, 'Signed in on another device')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('Enter the code from the email to sign in here too.')).toBeVisible()
    await expect(page.getByRole('button', { name: /Resend|Send again/ })).toHaveCount(0)
  })

  test('4.1 a cancelled link warns, locks the boxes and enables Send again', async ({ page }) => {
    await askForLink(page, '/signin?client=fluidd', state => { state.linkState = 'cancelled' })
    await expect(page.getByText('This sign-in was cancelled from the email.')).toBeVisible({ timeout: 15_000 })
    await expect(digit(page, 1)).toHaveJSProperty('readOnly', true)
    await expect(button(page, 'Send again')).toBeEnabled()
  })

  test('4.4 too many links shows the countdown and the other ways in', async ({ page }) => {
    await open(page, '/signin?client=fluidd', state => { state.limits['POST /v1/auth/magic-link'] = { remaining: 0, retry_after_s: 90 } })
    await field(page, 'Email').fill(account.email)
    await button(page, 'Continue').click()
    await button(page, 'Email me a sign-in link instead').click()
    await expect(title(page, 'Too many sign-in links')).toBeVisible()
    await expect(page.getByText('You can ask for 5 links an hour.')).toBeVisible()
    await expect(button(page, 'Use your password')).toBeVisible()
    await expect(page.getByRole('button', { name: /^New link in/ })).toHaveAttribute('aria-disabled', 'true')
    await button(page, 'Use your password').click()
    await expect(title(page, 'Enter your password')).toBeVisible()
  })

  test('4.2 the landing page shows the masked email and where it was requested, and the token leaves the address', async ({ page }) => {
    await open(page, '/link#token=good&continue=' + encodeURIComponent('/authorize?client_id=fluidd&state=s'))
    await expect(title(page, 'Sign in as t•••@example.test')).toBeVisible({ timeout: 12_000 })
    await expect(page.getByText('Requested from')).toBeVisible()
    await expect(page.getByText(/Chrome on Windows · London/)).toBeVisible()
    expect(new URL(page.url()).hash).toBe('')
    expect(new URL(page.url()).search).toBe('')
  })

  test('4.2 to 4.5 Continue signs in and Open hands off with the link continuation', async ({ page }) => {
    const state = await open(page, '/link#token=good&continue=' + encodeURIComponent('/authorize?client_id=fluidd&state=s'))
    await button(page, 'Continue').click()
    await expect(title(page, "You're signed in to Muon3D Control")).toBeVisible()
    await expect(page.getByText('You can close this tab.')).toBeVisible()
    await button(page, 'Open Muon3D Control').click()
    await expect.poll(() => state.handoffs.length).toBe(1)
    expect(new URL(state.handoffs[0]).searchParams.get('next')).toBe('/authorize?client_id=fluidd&state=s')
  })

  test('4.2′ This wasn\'t me cancels the link and offers the password reset', async ({ page }) => {
    const state = await open(page, '/link#token=good')
    await button(page, "This wasn't me").click()
    await expect(title(page, "We've cancelled this link")).toBeVisible()
    await button(page, 'Reset your password').click()
    await expect(page.getByText("We've sent a password reset link to t•••@example.test.")).toBeVisible()
    expect(state.seen).toContain('POST /v1/auth/password/forgot-ticket')
  })

  test('4.3 expired, used and unknown links say so and offer a new one only when the email is known', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await open(page, '/link#token=expired')
    await expect(title(page, 'This link has expired')).toBeVisible({ timeout: 12_000 })
    await expect(page.getByText('It goes to t•••@example.test.')).toBeVisible()
    const lights = page.locator('.link-lights')
    await expect(lights).toBeVisible()
    await expect(lights.locator('path')).toHaveCount(10)
    await expect(lights.locator('rect')).toHaveCount(6)
    await expect(lights.locator('path').first()).toHaveCSS('animation-duration', '0.9s')
    await expect(page.locator('img.art-still')).toHaveCSS('object-position', '50% 50%')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(lights).toBeHidden()
    await expect(lights.locator('rect').first()).toHaveCSS('animation-name', 'none')
    await expect(page.locator('img.art-still')).toBeVisible()
    await button(page, 'Send a new link').click()
    await expect(page.getByText("We've sent a new link to t•••@example.test.")).toBeVisible()
    await expect(lights).toHaveCount(0)
    await expect(page.locator('muon-scene')).toHaveAttribute('step', 'code')
  })

  test('4.3 an unknown link has no resend', async ({ page }) => {
    await open(page, '/link#token=unknown')
    await expect(title(page, "This link doesn't work")).toBeVisible({ timeout: 12_000 })
    await expect(button(page, 'Send a new link')).toHaveCount(0)
    await expect(button(page, 'Sign in another way')).toBeVisible()
  })

  test('4.3 a used link says so', async ({ page }) => {
    await open(page, '/link#token=used')
    await expect(title(page, 'This link has already been used')).toBeVisible({ timeout: 12_000 })
  })
}

forEachTheme(() => test.describe(linkCases))
