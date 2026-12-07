import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { expectNoA11yViolations } from '../a11y'
import { AccountsFake, accountsResponse, serveAccounts } from '../fakes/accounts'
import { forEachTheme } from './themes'

const account = { email: 'tester@example.test', name: 'Test Person', password: 'fixture-password', twoStep: false, passkeys: [], verified: true }
const target = '/authorize?client_id=fluidd&state=fixture-state'
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true })
const digit = (page: Page, index: number) => field(page, `Digit ${index} of 6`)
const miss = "That email and password don't match."
const wrongCode = "That code didn't work. Check it and try again."

async function installAccountsFake (page: Page, setup?: (state: AccountsFake) => void) {
  const state = new AccountsFake()
  state.accounts.push({ ...account })
  setup?.(state)
  await serveAccounts(page, state)
  return state
}

async function open (page: Page, query = '?client=fluidd', setup?: (state: AccountsFake) => void) {
  const state = await installAccountsFake(page, setup)
  await page.goto('/signin' + query)
  return state
}

async function chooseEmail (page: Page, email = account.email) {
  await field(page, 'Email').fill(email)
  await button(page, 'Continue').click()
  await expect(title(page, 'Enter your password')).toBeVisible()
}

async function submitPassword (page: Page, password = account.password) {
  await field(page, 'Password').fill(password)
  await button(page, 'Sign in').click()
}

async function twoStep (page: Page) {
  const state = await open(page, '', state => { state.accounts[0].twoStep = true })
  await chooseEmail(page)
  await submitPassword(page)
  await expect(title(page, 'Enter your code')).toBeVisible()
  return state
}

async function paste (page: Page, code: string) {
  await digit(page, 1).focus()
  await digit(page, 1).evaluate((input, text) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', text)
    input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }))
  }, code)
}

async function screenshot (page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready)
  const path = info.outputPath(name + '.png')
  await page.screenshot({ path, animations: 'disabled', fullPage: true, scale: 'css' })
  await info.attach(name, { path, contentType: 'image/png' })
}

function assertNoSecrets (page: Page) {
  return page.evaluate(secrets => {
    const surface = [location.href, JSON.stringify(history.state), JSON.stringify(localStorage), JSON.stringify(sessionStorage)]
    return surface.every(value => secrets.every(secret => !value.includes(secret) && !value.includes(encodeURIComponent(secret))))
  }, [account.email, account.name, account.password, 'fixture-session', 'fixture-mfa'])
}

function signInCases () {
  test.use({ actionTimeout: 12_000 })
  test.beforeEach(async ({ page }) => {
    // Keep the shipped stills and let the layout suite cover the animated scene.
    await page.route('**/vendor/muon3d-scenes/element.js', route => route.abort())
  })

  // The outer theme hook audits the rendered screen. Wait for both phases
  // of out-in before it measures colours so opacity does not skew contrast.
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

  test('2.3 shows passkey, a 2 × 2 provider grid spanning the column, email and Continue', async ({ page }, info) => {
    await open(page)
    await expect(page.getByText('MUON3D', { exact: true })).toBeVisible({ timeout: 12_000 })
    await expect(title(page, 'Sign in')).toBeVisible({ timeout: 12_000 })
    await expect(page.getByText('to continue to', { exact: false })).toContainText('Muon3D Control')
    await expect(button(page, 'Sign in with a passkey')).toBeVisible()
    const providers = page.getByRole('group', { name: 'Sign-in providers' })
    const boxes = await Promise.all(['Google', 'GitHub', 'Microsoft', 'Apple'].map(async provider => {
      const item = providers.getByRole('button', { name: `Continue with ${provider}`, exact: true })
      const label = item.getByText(provider, { exact: false }).last()
      await expect(label).toBeVisible()
      expect(await label.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
      return (await item.boundingBox())!
    }))
    const column = (await page.locator('.auth-col').boundingBox())!
    expect(boxes[0].y).toBe(boxes[1].y)
    expect(boxes[2].y).toBe(boxes[3].y)
    expect(boxes[2].y).toBeGreaterThan(boxes[0].y)
    expect(Math.abs(boxes[0].x - column.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(boxes[1].x + boxes[1].width - column.x - column.width)).toBeLessThanOrEqual(1)
    await expect(page.getByText('or', { exact: true })).toBeVisible()
    await expect(field(page, 'Email')).toHaveAttribute('autocomplete', 'username webauthn')
    await expect(button(page, 'Continue')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Create an account' })).toHaveAttribute('href', '/signup?client=fluidd')
    await screenshot(page, info, 'choose')
  })

  test('2.3 GitHub and Microsoft are greyed Soon and not focusable', async ({ page }) => {
    await open(page)
    for (const provider of ['GitHub', 'Microsoft']) {
      const box = button(page, `Continue with ${provider}`)
      await expect(box).toBeDisabled({ timeout: 12_000 })
      await expect(box.getByText('Soon', { exact: true })).toBeVisible()
      expect(await box.evaluate(el => (el as HTMLElement).tabIndex)).toBe(-1)
    }
  })

  test('2.3 an enabled provider is unavailable until its finish route ships', async ({ page }) => {
    let oauthStarts = 0
    await page.route(url => url.pathname === '/oauth/google/start', route => {
      oauthStarts++
      return route.fulfill({ status: 303, headers: { Location: '/signin/finish' } })
    })
    const providers = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/auth/providers')
    await open(page)
    expect((await (await providers).json()).providers).toContainEqual(expect.objectContaining({ id: 'google', enabled: true }))
    const google = button(page, 'Continue with Google')
    await expect(google).toBeDisabled()
    await expect(google.getByText('Soon', { exact: true })).toBeVisible()
    expect(await google.evaluate(el => (el as HTMLElement).tabIndex)).toBe(-1)
    await google.dispatchEvent('click')
    await expect(title(page, 'Sign in')).toBeVisible()
    await expect(page).toHaveURL(/\/signin\?client=fluidd$/)
    expect(oauthStarts).toBe(0)
  })

  test('2.3 passkey button is hidden without WebAuthn', async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(window, 'PublicKeyCredential', { value: undefined }) })
    await open(page)
    await expect(title(page, 'Sign in')).toBeVisible({ timeout: 12_000 })
    await expect(button(page, 'Sign in with a passkey')).toHaveCount(0)
  })

  test('2.3 Continue sends no request', async ({ page }) => {
    const state = await open(page)
    await expect(button(page, 'Continue')).toBeVisible({ timeout: 12_000 })
    await expect(page.getByText('Muon3D Control', { exact: true })).toBeVisible()
    const before = [...state.seen]
    await chooseEmail(page, ' ' + account.email + ' ')
    expect(state.seen).toEqual(before)
  })

  test('2.3 invalid email shows the field error', async ({ page }) => {
    await open(page)
    await field(page, 'Email').fill('jack@')
    await button(page, 'Continue').click()
    await expect(field(page, 'Email')).toHaveAccessibleDescription('Enter an email address like you@example.com.')
  })

  test('2.3 a known answer after 800 ms is ignored', async ({ page }) => {
    const state = await installAccountsFake(page, state => {
      state.known = [{ handle: 'fixture-handle', name: account.name, email: account.email, avatar_url: null, initial: 'T', last_method: 'password', has_passkey: false, has_password: true, last_used: true }]
    })
    let releaseKnown!: () => void
    const held = new Promise<void>(resolve => { releaseKnown = resolve })
    await page.route('/v1/auth/known', async route => {
      await held
      return route.fulfill(accountsResponse(state, 'GET', '/v1/auth/known'))
    })
    try {
      const requested = page.waitForRequest('/v1/auth/known')
      await page.goto('/signin?client=fluidd')
      await requested
      await expect(title(page, 'Sign in')).toBeVisible({ timeout: 12_000 })
      await field(page, 'Email').fill('typed@example.test')
      await expect(button(page, 'Continue')).toBeEnabled()
      const response = page.waitForResponse('/v1/auth/known')
      releaseKnown()
      expect((await (await response).json()).accounts).toHaveLength(1)
      await expect(field(page, 'Email')).toHaveValue('typed@example.test')
      await expect(page.getByText(account.email)).toHaveCount(0)
    } finally {
      releaseKnown()
    }
  })

  test('2.3 email autofocus only on a fine pointer at 1024 px or wider', async ({ page }) => {
    await open(page)
    const desktop = await page.evaluate(() => matchMedia('(pointer: fine) and (min-width: 1024px)').matches)
    await expect(field(page, 'Email')).toBeVisible({ timeout: 12_000 })
    if (desktop) await expect(field(page, 'Email')).toBeFocused()
    else await expect(field(page, 'Email')).not.toBeFocused()
  })

  test('2.3 handoff_expired error shows the took-too-long alert', async ({ page }) => {
    await open(page, '?error=handoff_expired')
    const alert = page.getByText('That sign-in took too long. Sign in again.', { exact: true })
    await expect(alert).toBeVisible({ timeout: 12_000 })
    expect((await alert.boundingBox())!.y).toBeLessThan((await button(page, 'Sign in with a passkey').boundingBox())!.y)
  })

  test('2.3 an unverified provider email shows the email verification alert', async ({ page }) => {
    const state = await open(page, '?error=provider_email_unverified&provider=github')
    await expect(page.getByRole('alert')).toHaveText("Your GitHub account hasn't confirmed this email. Continue with your email instead.", { timeout: 12_000 })
    await expect(field(page, 'Email')).toBeFocused()
    const before = [...state.seen]
    await chooseEmail(page)
    await expect(field(page, 'Password')).toBeVisible()
    await expect(button(page, 'Email me a sign-in link instead')).toHaveCount(0)
    expect(state.seen).toEqual(before)
  })

  test('2.3 offline shows the offline alert', async ({ page, context }) => {
    await open(page)
    await chooseEmail(page)
    await context.setOffline(true)
    await submitPassword(page)
    await expect(page.getByRole('alert')).toContainText("You're offline. Check your connection and try again.")
    await expect(button(page, 'Sign in')).toBeEnabled()
    await context.setOffline(false)
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('2.4 chip shows the full email', async ({ page }) => {
    await open(page)
    await chooseEmail(page)
    await expect(page.getByText(account.email, { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /Change email/ })).toBeVisible()
  })

  test('2.4 Change keeps the address and focuses it on desktop', async ({ page }) => {
    await open(page)
    await chooseEmail(page)
    await page.getByRole('button', { name: /Change email/ }).click()
    const address = field(page, 'Email')
    await expect(address).toHaveValue(account.email)
    const desktop = await page.evaluate(() => matchMedia('(pointer: fine) and (min-width: 1024px)').matches)
    if (desktop) await expect(address).toBeFocused()
    else await expect(title(page, 'Sign in')).toBeFocused()
  })

  test("2.4 wrong password says the email and password don't match", async ({ page }, info) => {
    await open(page)
    await chooseEmail(page)
    await submitPassword(page, 'incorrect')
    await expect(field(page, 'Password')).toHaveAccessibleDescription(miss)
    await screenshot(page, info, 'password-error')
    await expectNoA11yViolations(page)
    await page.getByRole('button', { name: /Change email/ }).click()
    await chooseEmail(page, 'unknown@example.test')
    await submitPassword(page, 'incorrect')
    await expect(field(page, 'Password')).toHaveAccessibleDescription(miss)
  })

  for (const format of ['legacy JSON', 'problem document']) {
    test(`2.4 an expired step-up prompts for fresh sign-in after a ${format} response`, async ({ page, context }) => {
      const state = await open(page, '?flow=fixture-flow&return=' + encodeURIComponent(target))
      const restartUrl = target + (format === 'legacy JSON' ? '&prompt=login' : '&max_age=0')
      await context.addCookies([{
        name: 'fixture_console_session',
        value: 'fixture-live-session',
        url: new URL(page.url()).origin,
        httpOnly: true
      }])
      await page.route('/v1/auth/sign-in', route => {
        if (format === 'legacy JSON') {
          return route.fulfill({
            status: 401,
            json: { error: 'that sign-in has expired; sign in again', restart_url: restartUrl }
          })
        }
        return route.fulfill({
          status: 401,
          contentType: 'application/problem+json',
          json: {
            status: 401,
            code: 'ticket_invalid',
            title: 'That sign-in has expired',
            restart_url: restartUrl
          }
        })
      })
      const freshSignIn = '/signin?flow=fresh-flow&return=' + encodeURIComponent(target)
      await page.route(url => url.pathname === '/authorize', async route => {
        const request = route.request()
        const params = new URL(request.url()).searchParams
        const fresh = params.get('prompt') === 'login' || params.get('max_age') === '0'
        const live = (await request.headerValue('cookie'))?.includes('fixture_console_session=') === true
        expect(live).toBe(true)
        if (!fresh && live) return route.fulfill({ status: 204 })
        return route.fulfill({ status: 303, headers: { Location: freshSignIn } })
      })
      await chooseEmail(page)
      await submitPassword(page)
      const alert = page.getByRole('alert')
      await expect(alert).toContainText('That sign-in has expired.')
      await expect(page.getByText(miss, { exact: true })).toHaveCount(0)
      await expect(field(page, 'Password')).toHaveValue('')
      const restart = alert.getByRole('link', { name: 'Sign in again' })
      await expect(restart).toHaveAttribute('href', restartUrl)
      await restart.click()
      await expect(page).toHaveURL(freshSignIn)
      await expect(title(page, 'Sign in')).toBeVisible()
      expect(state.seen).not.toContain('POST /v1/handoff')
    })
  }

  test('2.4 an expired step-up without a restart URL does not use its normalized return', async ({ page }) => {
    await open(page, '?flow=fixture-flow&return=' + encodeURIComponent(target))
    await page.route('/v1/auth/sign-in', route => route.fulfill({
      status: 401,
      json: { error: 'that sign-in has expired; sign in again' }
    }))
    await chooseEmail(page)
    await submitPassword(page)
    const alert = page.getByRole('alert')
    await expect(alert).toContainText('Return to the app and start sign-in again.')
    await expect(alert.getByRole('link', { name: 'Sign in again' })).toHaveCount(0)
  })

  test('2.4 too many tries disables Sign in with a countdown', async ({ page }) => {
    await open(page)
    await page.route('/v1/auth/sign-in', route => route.fulfill({
      status: 429,
      contentType: 'application/problem+json',
      json: { title: 'Too many requests', status: 429, code: 'rate_limited', retry_after_s: 3 }
    }))
    await chooseEmail(page)
    await submitPassword(page)
    await expect(page.getByText(/Too many tries. Try again in/)).toBeVisible()
    await expect(button(page, 'Sign in')).toBeDisabled()
    await expect(button(page, 'Sign in')).toBeEnabled()
    await submitPassword(page)
    await expect(button(page, 'Sign in')).toBeDisabled()
  })

  test('2.4 a 429 with only a Retry-After header starts the countdown from it', async ({ page }) => {
    await open(page, '', state => { state.limits['POST /v1/auth/sign-in'] = { remaining: 0, retry_after_s: 90 } })
    await chooseEmail(page)
    await submitPassword(page)
    await expect(page.getByText('1:30', { exact: true })).toBeVisible()
    await expect(button(page, 'Sign in')).toBeDisabled()
    await page.getByRole('button', { name: /Change email/ }).click()
    await chooseEmail(page)
    await expect(button(page, 'Sign in')).toBeDisabled()
  })

  test('2.4 a 429 with no retry information starts the countdown at 60 s', async ({ page }) => {
    await open(page, '', state => { state.limits['POST /v1/auth/sign-in'] = { remaining: 0 } })
    await chooseEmail(page)
    await submitPassword(page)
    await expect(page.getByText('1:00', { exact: true })).toBeVisible()
    await expect(button(page, 'Sign in')).toBeDisabled()
  })

  test('2.4 forgot password sends a reset request', async ({ page }, info) => {
    const state = await open(page)
    await chooseEmail(page)
    await button(page, 'Forgot password?').click()
    await expect(title(page, 'Reset your password')).toBeVisible()
    await screenshot(page, info, 'forgot')
    await expectNoA11yViolations(page)
    await button(page, 'Send reset link').click()
    await expect(title(page, 'Check your email')).toBeVisible()
    await expect(page.getByText('If there\'s a MUON3D account for this email, we\'ve sent a link to reset its password. The link works for 1 hour.')).toBeVisible()
    expect(state.seen).toContain('POST /v1/auth/password/forgot')
    await screenshot(page, info, 'forgot-sent')
  })

  test('2.4 reset=1 opens the reset screen', async ({ page }) => {
    await open(page, '?reset=1')
    await expect(title(page, 'Reset your password')).toBeVisible({ timeout: 12_000 })
    await expect(field(page, 'Email')).toBeVisible()
  })

  test('2.4 a suspended account shows the suspended alert and does not hand off', async ({ page }) => {
    const state = await open(page, '', state => { state.suspended = true })
    await chooseEmail(page)
    await submitPassword(page)
    const alert = page.getByRole('alert')
    await expect(alert).toContainText('This account is suspended. Contact us through Help.')
    await expect(alert.getByRole('link', { name: 'Help' })).toBeVisible()
    expect(state.seen).not.toContain('POST /v1/handoff')
  })

  test('2.5 six code boxes fill the column width', async ({ page }) => {
    await twoStep(page)
    await expect.poll(async () => {
      const [first, last, col] = await Promise.all([digit(page, 1).boundingBox(), digit(page, 6).boundingBox(), page.locator('.auth-col').boundingBox()])
      return Math.max(Math.abs(first!.x - col!.x), Math.abs(last!.x + last!.width - (col!.x + col!.width)))
    }).toBeLessThanOrEqual(1)
  })

  test('2.5 paste fills all boxes and submits', async ({ page }) => {
    const state = await twoStep(page)
    await paste(page, '123 456')
    await expect.poll(() => state.handoffs.length).toBe(1)
    expect(state.seen).toContain('POST /v1/auth/mfa')
    expect(new URL(state.handoffs[0]).searchParams.get('next')).toBe('/account')
  })

  test('2.5 backspace moves to the previous box', async ({ page }) => {
    await twoStep(page)
    await digit(page, 1).press('1')
    await expect(digit(page, 2)).toBeFocused()
    await digit(page, 2).press('Backspace')
    await expect(digit(page, 1)).toBeFocused()
    await expect(digit(page, 1)).toHaveValue('')
  })

  test('2.5 recovery code signs in', async ({ page }, info) => {
    const state = await twoStep(page)
    await button(page, 'Use a recovery code').click()
    await expect(title(page, 'Enter a recovery code')).toBeVisible()
    await field(page, 'Recovery code').fill('wrong')
    await button(page, 'Verify').click()
    await expect(field(page, 'Recovery code')).toHaveAccessibleDescription("That recovery code didn't work. Each code works once.")
    await screenshot(page, info, 'recovery')
    await expectNoA11yViolations(page)
    await field(page, 'Recovery code').fill('ABCD-1234')
    await button(page, 'Verify').click()
    await expect.poll(() => state.handoffs.length).toBe(1)
  })

  test('2.5 accepted recovery code clears before handoff and does not need resubmitting', async ({ page }) => {
    const state = await twoStep(page)
    let attempts = 0
    await page.route('/v1/handoff', route => {
      if (++attempts === 1) return route.fulfill({ status: 503, json: { error: 'Service unavailable' } })
      return route.fallback()
    })
    await button(page, 'Use a recovery code').click()
    const recovery = field(page, 'Recovery code')
    await recovery.fill('ABCD-1234')
    await button(page, 'Verify').click()
    const retry = page.getByRole('alert').getByRole('button', { name: 'Try again' })
    await expect(retry).toBeEnabled()
    await expect(recovery).toHaveValue('')
    await retry.click()
    await expect.poll(() => state.handoffs.length).toBe(1)
    expect(attempts).toBe(2)
    expect(state.seen.filter(call => call === 'POST /v1/auth/mfa')).toHaveLength(1)
  })

  test('2.5 a wrong code before either limit shows the wrong-code error', async ({ page }, info) => {
    await twoStep(page)
    await paste(page, '000000')
    await expect(digit(page, 1)).toHaveAccessibleDescription(wrongCode)
    await screenshot(page, info, 'code-error')
  })

  test('2.5 an mfa token older than 300 s goes back to the password step', async ({ page }) => {
    await page.clock.install()
    const state = await twoStep(page)
    await page.clock.fastForward(301_000)
    await paste(page, '123456')
    await expect(title(page, 'Enter your password')).toBeVisible()
    await expect(page.getByText('That took too long. Enter your password again.')).toBeVisible()
    await expect(page.getByText(account.email, { exact: true })).toBeVisible()
    expect(state.seen).not.toContain('POST /v1/auth/mfa')
  })

  test('2.5 five wrong codes go back to the password step', async ({ page }) => {
    const state = await twoStep(page)
    for (let attempt = 1; attempt <= 5; attempt++) {
      await paste(page, '000000')
      await expect.poll(() => state.seen.filter(call => call === 'POST /v1/auth/mfa').length).toBe(attempt)
      if (attempt < 5) await expect(digit(page, 1)).toHaveValue('')
    }
    await expect(title(page, 'Enter your password')).toBeVisible()
    await expect(page.getByText('Too many wrong codes. Enter your password again.')).toBeVisible()
    await expect(page.getByText(account.email, { exact: true })).toBeVisible()
    expect(state.seen.filter(call => call === 'POST /v1/auth/mfa')).toHaveLength(5)
  })

  test('2.3 to 2.7 handoff fades out and goes to /handoff with next = return', async ({ page }) => {
    const state = await open(page, '?client=fluidd&return=' + encodeURIComponent(target))
    const signup = page.getByRole('link', { name: 'Create an account' })
    const signupUrl = new URL((await signup.getAttribute('href'))!, page.url())
    expect(signupUrl.searchParams.get('return')).toBe(target)
    await chooseEmail(page)
    await page.getByRole('main').evaluate(element => {
      element.addEventListener('transitionrun', event => {
        if ((event as TransitionEvent).propertyName === 'opacity' && event.target === event.currentTarget) {
          document.documentElement.dataset.handoffFade = getComputedStyle(event.currentTarget as Element).transitionDuration
        }
      })
    })
    await submitPassword(page)
    await expect.poll(() => state.handoffs.length).toBe(1)
    expect(new URL(state.handoffs[0]).searchParams.get('next')).toBe(target)
    expect(state.seen).toContain('POST /v1/handoff')
    expect(await page.evaluate(() => document.documentElement.dataset.handoffFade)).toBe('0.24s')
  })

  test('2.7 a delayed client lookup preserves the authorization request', async ({ page }) => {
    const state = await installAccountsFake(page)
    let releaseClient!: () => void
    const held = new Promise<void>(resolve => { releaseClient = resolve })
    await page.route('/v1/auth/clients/fluidd', async route => {
      await held
      return route.fallback()
    })
    await page.clock.install()
    try {
      const requested = page.waitForRequest('/v1/auth/clients/fluidd')
      await page.goto('/signin?return=' + encodeURIComponent(target))
      await requested
      await page.clock.fastForward(900)
      await chooseEmail(page)
      const accepted = page.waitForResponse('/v1/auth/sign-in')
      await submitPassword(page)
      expect((await accepted).ok()).toBe(true)
      await expect(field(page, 'Password')).toHaveValue('')
      expect(state.seen).not.toContain('POST /v1/handoff')
      releaseClient()
      await expect.poll(() => state.handoffs.length).toBe(1)
      expect(new URL(state.handoffs[0]).searchParams.get('next')).toBe(target)
    } finally {
      releaseClient()
    }
  })

  test('2.7 a failed client lookup can be retried without reposting credentials', async ({ page }) => {
    const state = await installAccountsFake(page)
    let attempts = 0
    await page.route('/v1/auth/clients/fluidd', route => {
      if (++attempts === 1) return route.fulfill({ status: 503, json: { error: 'Service unavailable' } })
      return route.fallback()
    })
    await page.goto('/signin?return=' + encodeURIComponent(target))
    await chooseEmail(page)
    await submitPassword(page)
    const alert = page.getByRole('alert').filter({ hasText: "We couldn't check which app you're signing in to." })
    const retry = alert.getByRole('button', { name: 'Try again' })
    await expect(retry).toBeEnabled()
    await expect(field(page, 'Password')).toHaveValue('')
    expect(state.seen).not.toContain('POST /v1/handoff')
    await retry.click()
    await expect.poll(() => state.handoffs.length).toBe(1)
    expect(attempts).toBe(2)
    expect(state.seen.filter(call => call === 'POST /v1/auth/sign-in')).toHaveLength(1)
    expect(new URL(state.handoffs[0]).searchParams.get('next')).toBe(target)
  })

  test('2.7 a hung client lookup is aborted and can be retried with the accepted session', async ({ page }) => {
    const state = await installAccountsFake(page)
    const clientPath = '/v1/auth/clients/fluidd'
    let attempts = 0
    let releaseClient!: () => void
    const held = new Promise<void>(resolve => { releaseClient = resolve })
    await page.route(clientPath, async route => {
      if (++attempts > 1) return route.fallback()
      await held
      await route.abort().catch(() => {})
    })
    await page.clock.install()
    try {
      const requested = page.waitForRequest(clientPath)
      await page.goto('/signin?return=' + encodeURIComponent(target))
      await requested
      await chooseEmail(page)
      const accepted = page.waitForResponse('/v1/auth/sign-in')
      await submitPassword(page)
      expect((await accepted).ok()).toBe(true)
      await expect(field(page, 'Password')).toHaveValue('')
      await expect(button(page, 'Sign in')).toBeDisabled()
      expect(state.seen).not.toContain('POST /v1/handoff')

      const aborted = page.waitForEvent('requestfailed', request => new URL(request.url()).pathname === clientPath)
      await page.clock.fastForward(5000)
      expect((await aborted).failure()?.errorText).toBe('net::ERR_ABORTED')
      const alert = page.getByRole('alert').filter({ hasText: "We couldn't check which app you're signing in to." })
      const retry = alert.getByRole('button', { name: 'Try again' })
      await expect(retry).toBeEnabled()
      await retry.click()
      await expect.poll(() => state.handoffs.length).toBe(1)
      expect(attempts).toBe(2)
      expect(state.seen.filter(call => call === 'POST /v1/auth/sign-in')).toHaveLength(1)
      expect(new URL(state.handoffs[0]).searchParams.get('next')).toBe(target)
    } finally {
      releaseClient()
    }
  })

  test('L-14 H1 is Krona One 26 px over 32 px and buttons and fields are 48 px', async ({ page }) => {
    await open(page)
    const heading = title(page, 'Sign in')
    await expect(heading).toHaveCSS('font-family', /^["']?Krona One["']?(?:,|$)/, { timeout: 12_000 })
    await expect(heading).toHaveCSS('font-size', '26px')
    await expect(heading).toHaveCSS('line-height', '32px')
    await expect(heading).toHaveCSS('font-weight', '400')
    await expect(button(page, 'Sign in with a passkey')).toHaveCSS('height', '48px')
    await expect(button(page, 'Continue')).toHaveCSS('height', '48px')
    await expect(field(page, 'Email')).toHaveCSS('height', '48px')
  })

  test('15 sign-in screens set document.title', async ({ page }) => {
    await open(page, '', state => { state.accounts[0].twoStep = true })
    await expect(page).toHaveTitle('Sign in · MUON3D', { timeout: 12_000 })
    await chooseEmail(page)
    await expect(page).toHaveTitle('Enter your password · MUON3D')
    await button(page, 'Forgot password?').click()
    await expect(page).toHaveTitle('Reset your password · MUON3D')
    await button(page, 'Send reset link').click()
    await expect(page).toHaveTitle('Check your email · MUON3D')
    await button(page, 'Back to sign-in').click()
    await chooseEmail(page)
    await submitPassword(page)
    await expect(page).toHaveTitle('Enter your code · MUON3D')
    await button(page, 'Use a recovery code').click()
    await expect(page).toHaveTitle('Enter a recovery code · MUON3D')
  })

  test('A-14 foreign return is ignored', async ({ page }) => {
    const state = await open(page, '?return=' + encodeURIComponent('https://evil.example'))
    await chooseEmail(page)
    await submitPassword(page)
    await expect.poll(() => state.handoffs.length).toBe(1)
    expect(new URL(state.handoffs[0]).searchParams.get('next')).toBe('/account')
  })

  test('no secrets in storage or URL', async ({ page }) => {
    const state = await open(page, '', state => { state.accounts[0].twoStep = true })
    await expect(title(page, 'Sign in')).toBeVisible({ timeout: 12_000 })
    expect(await assertNoSecrets(page)).toBe(true)
    await chooseEmail(page)
    expect(await assertNoSecrets(page)).toBe(true)
    await submitPassword(page)
    await expect(title(page, 'Enter your code')).toBeVisible()
    expect(await assertNoSecrets(page)).toBe(true)
    await paste(page, '123456')
    await expect.poll(() => state.handoffs.length).toBe(1)
    expect(await assertNoSecrets(page)).toBe(true)
    expect(state.handoffs[0]).not.toMatch(/fixture-(session|mfa)|tester|Test.Person/)
  })

  test('the small MUON3D logo links to muon3d.com in the same tab with one keyboard focus ring', async ({ page }) => {
    await open(page)
    await expect(title(page, 'Sign in')).toBeVisible({ timeout: 12_000 })
    const logo = page.getByRole('link', { name: 'MUON3D home', exact: true })
    for (const step of ['choose', 'password'] as const) {
      if (step === 'password') {
        await chooseEmail(page)
        await expect(title(page, 'Enter your password')).toBeVisible()
      }
      await expect(logo).toHaveCount(1)
      await expect(logo).toHaveText('MUON3D')
      await expect(logo).toHaveAttribute('href', 'https://muon3d.com')
      expect(await logo.getAttribute('target')).toBeNull()
    }
    // Keyboard focus: exactly one ring (an outline), no box-shadow on top of it.
    // Let the screen's enter transition finish first: at its end the screen moves focus to its first field.
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)
    await button(page, 'Back').focus()
    await page.keyboard.press('Shift+Tab')
    await expect(logo).toBeFocused()
    const ring = () => logo.evaluate(el => {
      const cs = getComputedStyle(el)
      return { outline: cs.outlineStyle, wide: parseFloat(cs.outlineWidth) > 0, shadow: cs.boxShadow }
    })
    await expect.poll(ring).toEqual({ outline: 'solid', wide: true, shadow: 'none' })
    await expect(logo).toBeFocused()
    // A click navigates this tab to the home page (the request is stopped so the test stays offline).
    await page.route('https://muon3d.com/**', route => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>home</title>' }))
    await logo.click()
    await expect(page).toHaveURL(/^https:\/\/muon3d\.com\/?$/)
    // Come back so the shared afterEach finds the sign-in page.
    await page.goBack()
    await expect(page.getByRole('main')).toBeVisible({ timeout: 12_000 })
  })

  test('back button and browser Back/Forward navigate choose <-> password without changing URL', async ({ page }) => {
    await open(page)
    await expect(title(page, 'Sign in')).toBeVisible({ timeout: 12_000 })
    const startUrl = page.url()
    await expect(button(page, 'Back')).toHaveCount(0)

    await chooseEmail(page)
    await expect(button(page, 'Back')).toBeVisible()
    expect(page.url()).toBe(startUrl)
    expect(await assertNoSecrets(page)).toBe(true)

    await button(page, 'Back').click()
    await expect(title(page, 'Sign in')).toBeVisible()
    await expect(field(page, 'Email')).toHaveValue(account.email)
    await expect(title(page, 'Sign in')).toBeFocused()
    expect(page.url()).toBe(startUrl)
    expect(await assertNoSecrets(page)).toBe(true)

    await page.goForward()
    await expect(title(page, 'Enter your password')).toBeVisible()
    expect(page.url()).toBe(startUrl)
    expect(await assertNoSecrets(page)).toBe(true)

    await page.goBack()
    await expect(title(page, 'Sign in')).toBeVisible()
    await expect(field(page, 'Email')).toHaveValue(account.email)
    await expect(title(page, 'Sign in')).toBeFocused()
    expect(page.url()).toBe(startUrl)
    expect(await assertNoSecrets(page)).toBe(true)
  })

  test('back button navigates recovery -> code -> password and ends the challenge', async ({ page }) => {
    await twoStep(page)
    const startUrl = page.url()

    await button(page, 'Use a recovery code').click()
    await expect(title(page, 'Enter a recovery code')).toBeVisible()
    await expect(button(page, 'Back')).toBeVisible()

    await button(page, 'Back').click()
    await expect(title(page, 'Enter your code')).toBeVisible()
    await expect(title(page, 'Enter your code')).toBeFocused()
    expect(page.url()).toBe(startUrl)
    expect(await assertNoSecrets(page)).toBe(true)

    await button(page, 'Back').click()
    await expect(title(page, 'Enter your password')).toBeVisible()
    await expect(title(page, 'Enter your password')).toBeFocused()
    expect(page.url()).toBe(startUrl)
    expect(await assertNoSecrets(page)).toBe(true)

    // The challenge was cleared, so browser Forward cannot reopen the code step.
    await page.goForward()
    await expect(title(page, 'Enter your password')).toBeVisible()
    expect(page.url()).toBe(startUrl)
  })

  test('back button from ?reset=1 goes to choose and from forgot-sent returns to forgot', async ({ page }) => {
    await open(page, '?reset=1')
    await expect(title(page, 'Reset your password')).toBeVisible({ timeout: 12_000 })
    const startUrl = page.url()
    await expect(button(page, 'Back')).toBeVisible()

    await button(page, 'Back').click()
    await expect(title(page, 'Sign in')).toBeVisible()
    await expect(title(page, 'Sign in')).toBeFocused()
    expect(page.url()).toBe(startUrl)

    await chooseEmail(page)
    await button(page, 'Forgot password?').click()
    await expect(title(page, 'Reset your password')).toBeVisible()
    await button(page, 'Send reset link').click()
    await expect(title(page, 'Check your email')).toBeVisible()

    await button(page, 'Back').click()
    await expect(title(page, 'Reset your password')).toBeVisible()
    await expect(title(page, 'Reset your password')).toBeFocused()

    await button(page, 'Back').click()
    await expect(title(page, 'Enter your password')).toBeVisible()
    await expect(title(page, 'Enter your password')).toBeFocused()
    expect(page.url()).toBe(startUrl)
    expect(await assertNoSecrets(page)).toBe(true)
  })

  test('text fields and code boxes show a single focus ring on click and keyboard Tab', async ({ page }) => {
    await open(page, '', state => { state.accounts[0].twoStep = true })
    const emailInput = field(page, 'Email')
    const emailWell = page.locator('.auth-field__well').first()
    await expect(emailInput).toBeVisible({ timeout: 12_000 })

    await emailInput.click()
    await expect(emailInput).toBeFocused()
    await expect(emailInput).toHaveCSS('outline-style', 'none')
    await expect(emailWell).toHaveCSS('box-shadow', /0px 0px 0px 3\.5px/)

    await button(page, 'Continue').focus()
    await page.keyboard.press('Shift+Tab')
    await expect(emailInput).toBeFocused()
    await expect(emailInput).toHaveCSS('outline-style', 'none')
    await expect(emailWell).toHaveCSS('box-shadow', /0px 0px 0px 3\.5px/)

    await chooseEmail(page)
    await submitPassword(page)
    await expect(title(page, 'Enter your code')).toBeVisible()
    const firstDigit = digit(page, 1)
    const secondDigit = digit(page, 2)
    await firstDigit.click()
    await expect(firstDigit).toBeFocused()
    await expect(firstDigit).toHaveCSS('outline-style', 'none')
    await expect(firstDigit).toHaveCSS('box-shadow', /0px 0px 0px 3\.5px/)

    await page.keyboard.press('Tab')
    await expect(secondDigit).toBeFocused()
    await expect(secondDigit).toHaveCSS('outline-style', 'none')
    await expect(secondDigit).toHaveCSS('box-shadow', /0px 0px 0px 3\.5px/)
  })

  test('no Layer step label renders on any sign-in screen', async ({ page }) => {
    await open(page, '', state => { state.accounts[0].twoStep = true })
    await expect(title(page, 'Sign in')).toBeVisible({ timeout: 12_000 })
    await expect(page.getByText(/layer/i)).toHaveCount(0)

    await chooseEmail(page)
    await expect(page.getByText(/layer/i)).toHaveCount(0)

    await button(page, 'Forgot password?').click()
    await expect(title(page, 'Reset your password')).toBeVisible()
    await expect(page.getByText(/layer/i)).toHaveCount(0)

    await button(page, 'Back').click()
    await expect(title(page, 'Enter your password')).toBeVisible()
    await submitPassword(page)
    await expect(title(page, 'Enter your code')).toBeVisible()
    await expect(page.getByText(/layer/i)).toHaveCount(0)

    await button(page, 'Use a recovery code').click()
    await expect(title(page, 'Enter a recovery code')).toBeVisible()
    await expect(page.getByText(/layer/i)).toHaveCount(0)
  })

  test('form side scales proportionally across desktop viewports and stays unscaled on tablet and phone', async ({ page }, info) => {
    test.skip(info.project.name === 'host-phone', 'Multi-viewport scaling check runs on desktop browser context')
    await open(page)
    await expect(title(page, 'Sign in')).toBeVisible({ timeout: 12_000 })

    // 1280x800: scale 1, matches storyboard frame 2.3 exactly.
    await page.setViewportSize({ width: 1280, height: 800 })
    const col1280 = (await page.locator('.auth-col').boundingBox())!
    const wm1280 = (await page.locator('.auth-wordmark').boundingBox())!
    expect(Math.abs(col1280.width - 420)).toBeLessThanOrEqual(2)
    expect(Math.abs(col1280.x - 634)).toBeLessThanOrEqual(2)
    expect(Math.abs(wm1280.y - 64)).toBeLessThanOrEqual(2)

    // 1920x1080: scale = min(1920/1280, 1080/800) = 1.35 -> column 567 px, h1 scaled the same.
    await page.setViewportSize({ width: 1920, height: 1080 })
    const scale1080 = Math.min(1920 / 1280, 1080 / 800)
    await expect.poll(async () => (await page.locator('.auth-col').boundingBox())!.width)
      .toBeCloseTo(420 * scale1080, 0)
    const col1080 = (await page.locator('.auth-col').boundingBox())!
    expect(Math.abs(col1080.width - 567)).toBeLessThanOrEqual(2)
    const h1Metrics = await title(page, 'Sign in').evaluate(el => {
      const form = el.closest('.auth-form')!
      return {
        fontSize: parseFloat(getComputedStyle(el).fontSize),
        zoom: parseFloat(getComputedStyle(form).zoom || '1'),
        height: el.getBoundingClientRect().height
      }
    })
    expect(h1Metrics.zoom).toBeCloseTo(scale1080, 3)
    expect(Math.abs(h1Metrics.fontSize * h1Metrics.zoom - 26 * scale1080)).toBeLessThanOrEqual(1)
    expect(Math.abs(h1Metrics.height - 32 * scale1080)).toBeLessThanOrEqual(2)

    // 2560x1440: scale capped at 1.6.
    await page.setViewportSize({ width: 2560, height: 1440 })
    await expect.poll(() =>
      page.locator('.auth-page').evaluate(el => getComputedStyle(el).getPropertyValue('--auth-scale').trim())
    ).toBe('1.6')
    const col1440 = (await page.locator('.auth-col').boundingBox())!
    expect(Math.abs(col1440.width - 420 * 1.6)).toBeLessThanOrEqual(2)

    // 800x1024 (tablet): unscaled.
    await page.setViewportSize({ width: 800, height: 1024 })
    await expect.poll(() =>
      page.locator('.auth-page').evaluate(el => getComputedStyle(el).getPropertyValue('--auth-scale').trim())
    ).toBe('1')
    const panelTablet = (await page.locator('.auth-art').boundingBox())!
    const colTablet = (await page.locator('.auth-col').boundingBox())!
    const wmTablet = (await page.locator('.auth-wordmark').boundingBox())!
    expect(Math.abs(panelTablet.width - 800 * 0.38)).toBeLessThanOrEqual(1)
    expect(Math.abs((colTablet.x - panelTablet.width) - 48)).toBeLessThanOrEqual(2)
    expect(Math.abs(wmTablet.y - 48)).toBeLessThanOrEqual(2)

    // 390x844 (phone): unscaled.
    await page.setViewportSize({ width: 390, height: 844 })
    await expect.poll(() =>
      page.locator('.auth-page').evaluate(el => getComputedStyle(el).getPropertyValue('--auth-scale').trim())
    ).toBe('1')
    const panelPhone = (await page.locator('.auth-art').boundingBox())!
    const wmPhone = (await page.locator('.auth-wordmark').boundingBox())!
    expect(panelPhone.width).toBe(390)
    expect(panelPhone.height).toBe(160)
    expect(Math.abs(wmPhone.y - 184)).toBeLessThanOrEqual(2)
  })
}

forEachTheme(() => test.describe(signInCases))
