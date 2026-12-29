import { expect, test, type Page } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'

/**
 * Provider sign-in on the accounts host (E02-T26, KAN-9604). The provider is
 * MOCKED: the page route for /oauth/google/start plays the console redirect
 * to the provider and back, so no real provider or console is called.
 */
const account = { email: 'tester@example.test', name: 'Test Person', password: 'fixture-password', twoStep: false, passkeys: [], verified: true }
const target = '/authorize?client_id=fluidd&state=fixture-state'
const ticket = 'dGlja2V0LWZpeHR1cmUtb25seS1ub3QtcmVhbA'
const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const digit = (page: Page, index: number) => page.getByLabel(`Digit ${index} of 6`, { exact: true })

test.use({ actionTimeout: 12_000 })
test.beforeEach(async ({ page }) => {
  await page.route('**/vendor/muon3d-scenes/element.js', route => route.abort())
})

async function install (page: Page, setup?: (state: AccountsFake) => void) {
  const state = new AccountsFake()
  state.accounts.push({ ...account })
  state.finishTickets[ticket] = { account: state.accounts[0], used: false }
  setup?.(state)
  await serveAccounts(page, state)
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

function noSecretsOnSurface (page: Page) {
  return page.evaluate(secrets => {
    const surface = [location.href, JSON.stringify(history.state), JSON.stringify(localStorage), JSON.stringify(sessionStorage), document.referrer]
    return surface.every(value => secrets.every(secret => !value.includes(secret)))
  }, [ticket, 'fixture-session', 'fixture-mfa', account.password])
}

test.describe('12.3 provider sign-in', () => {
  test('12.3 only the providers the console supports are enabled; Apple, GitHub and Microsoft stay unavailable', async ({ page }) => {
    await install(page)
    let oauthStarts = 0
    await page.route(url => url.pathname.startsWith('/oauth/') && url.pathname.endsWith('/start'), route => {
      oauthStarts++
      return route.fulfill({ status: 303, headers: { Location: '/signin' } })
    })
    // The fake mirrors the console: the providers response lists Google as enabled.
    const providers = page.waitForResponse(response => new URL(response.url()).pathname === '/v1/auth/providers')
    await page.goto('/signin?client=fluidd')
    const listed = (await (await providers).json()).providers
    expect(listed).toContainEqual(expect.objectContaining({ id: 'google', enabled: true }))
    for (const id of ['apple', 'github', 'microsoft']) {
      expect(listed).toContainEqual(expect.objectContaining({ id, enabled: false, state: 'coming_soon' }))
    }
    await expect(button(page, 'Continue with Google')).toBeEnabled()
    for (const provider of ['Apple', 'GitHub', 'Microsoft']) {
      const box = button(page, `Continue with ${provider}`)
      await expect(box).toBeDisabled()
      await expect(box.getByText('Soon', { exact: true })).toBeVisible()
      expect(await box.evaluate(el => (el as HTMLElement).tabIndex)).toBe(-1)
      await box.dispatchEvent('click')
    }
    await expect(title(page, 'Sign in')).toBeVisible()
    await expect(page).toHaveURL(/\/signin\?client=fluidd$/)
    expect(oauthStarts).toBe(0)
  })

  test('12.3 clicking Google goes to /oauth/google/start with intent and return, and the finish signs in', async ({ page }) => {
    const state = await install(page)
    const starts: URL[] = []
    await page.route(url => url.pathname === '/oauth/google/start', route => {
      starts.push(new URL(route.request().url()))
      // The console would go to Google and back; the mocked callback lands here.
      return route.fulfill({ status: 303, headers: { Location: `/signin/finish?return=${encodeURIComponent(target)}#t=${ticket}&provider=google` } })
    })
    await page.goto('/signin?client=fluidd&return=' + encodeURIComponent(target))
    const google = button(page, 'Continue with Google')
    await expect(google).toBeEnabled()
    await expect(google.getByText('Soon', { exact: true })).toHaveCount(0)
    await google.click()
    await expect.poll(() => state.handoffs.length).toBe(1)
    expect(starts).toHaveLength(1)
    expect(starts[0].searchParams.get('intent')).toBe('signin')
    expect(starts[0].searchParams.get('return')).toBe(target)
    expect(new URL(state.handoffs[0]).searchParams.get('next')).toBe(target)
    expect(state.seen.filter(call => call === 'POST /v1/auth/oauth/finish')).toHaveLength(1)
    expect(state.handoffs[0]).not.toMatch(/fixture-(session|mfa)|tester|Test.Person/)
    expect(await noSecretsOnSurface(page)).toBe(true)
  })

  test('12.3 finish ticket from the fragment signs in and the ticket never stays in the URL', async ({ page }) => {
    const state = await install(page)
    await page.goto(`/signin/finish#t=${ticket}&provider=google`)
    await expect.poll(() => state.handoffs.length).toBe(1)
    expect(new URL(state.handoffs[0]).searchParams.get('next')).toBe('/account')
    expect(page.url()).not.toContain(ticket)
    expect(await noSecretsOnSurface(page)).toBe(true)
  })

  test('12.3 finish answering 403 mfa shows the code step', async ({ page }) => {
    const state = await install(page, state => { state.finishTickets[ticket].twoStep = true })
    await page.goto(`/signin/finish?return=${encodeURIComponent(target)}#t=${ticket}&provider=google`)
    await expect(title(page, 'Enter your authenticator code')).toBeVisible()
    await expect(page.getByText('t•••@example.test')).toBeVisible()
    expect(page.url()).not.toContain(ticket)
    await paste(page, '123456')
    await expect.poll(() => state.handoffs.length).toBe(1)
    expect(new URL(state.handoffs[0]).searchParams.get('next')).toBe(target)
    expect(state.handoffs[0]).not.toMatch(/fixture-(session|mfa)/)
  })

  test('12.3 finish answering 401 goes to sign-in with the provider_failed alert', async ({ page }) => {
    await install(page, state => { state.finishTickets[ticket].used = true })
    await page.goto(`/signin/finish?return=${encodeURIComponent(target)}&client=fluidd#t=${ticket}&provider=google`)
    await expect(title(page, 'Sign in')).toBeVisible()
    await expect(page.getByRole('alert')).toContainText("Google sign-in didn't work. Try again, or use another way.")
    await expect(page).toHaveURL(/\/signin\?/)
    expect(new URL(page.url()).searchParams.get('error')).toBe('provider_failed')
    expect(page.url()).not.toContain(ticket)
  })

  test('12.3 a missing or malformed ticket never reaches the console', async ({ page }) => {
    const state = await install(page)
    await page.goto('/signin/finish#t=short')
    await expect(page.getByRole('alert')).toContainText("sign-in didn't work")
    expect(state.seen).not.toContain('POST /v1/auth/oauth/finish')
  })

  test('12.3 finish still waiting after 10 s offers only a way out, never a Try again that cannot work', async ({ page }) => {
    const state = await install(page, state => { state.finishDelay = 12_500 })
    await page.goto(`/signin/finish#t=${ticket}&provider=google`)
    await expect(title(page, 'Signing you in…')).toBeVisible()
    await expect(page.getByRole('status')).toHaveCount(0)
    await expect(page.getByRole('status')).toContainText('taking longer than usual', { timeout: 14_000 })
    await expect(button(page, 'Try again')).toHaveCount(0)
    await expect(button(page, 'Sign in another way')).toBeVisible()
    await button(page, 'Sign in another way').click()
    await expect(title(page, 'Sign in')).toBeVisible()
    expect(state.handoffs).toHaveLength(0)
  })

  test('12.3 link_required error shows the link message', async ({ page }) => {
    await install(page)
    await page.goto('/signin?error=link_required&provider=google')
    await expect(page.getByRole('alert')).toContainText("There's already a MUON3D account with that email. Sign in to it, then link Google")
  })

  test('12.3 provider_failed shows its alert and provider_cancelled shows none', async ({ page }) => {
    await install(page)
    await page.goto('/signin?error=provider_failed&provider=google')
    await expect(page.getByRole('alert')).toContainText("Google sign-in didn't work")
    await page.goto('/signin?error=provider_cancelled&provider=google')
    await expect(title(page, 'Sign in')).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('12.3 two-step timeout from the provider return goes back to sign-in with the alert', async ({ page }) => {
    const state = await install(page, state => { state.finishTickets[ticket].twoStep = true })
    await page.goto(`/signin/finish#t=${ticket}&provider=google`)
    await expect(title(page, 'Enter your authenticator code')).toBeVisible()
    // Six minutes pass before the code is typed.
    await page.evaluate(() => {
      const real = Date.now
      Date.now = () => real() + 6 * 60_000
    })
    await paste(page, '123456')
    await expect(title(page, 'Sign in')).toBeVisible()
    // A warning notice is a status region; a failure is an alert.
    await expect(page.getByRole('status')).toContainText('That took too long. Sign in again.')
    expect(state.seen).not.toContain('POST /v1/auth/mfa')
  })
})
