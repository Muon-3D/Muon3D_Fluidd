import { expect, test, type Page } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'
import { forEachTheme } from './themes'

const title = (page: Page, name: string) => page.getByRole('heading', { level: 1, name, exact: true })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true })
const digit = (page: Page, index: number) => field(page, `Digit ${index} of 6`)

async function open (page: Page, query = '?client=fluidd', setup?: (state: AccountsFake) => void) {
  const state = new AccountsFake()
  setup?.(state)
  await serveAccounts(page, state)
  await page.goto('/signup' + query)
  await expect(title(page, 'Create an account')).toBeVisible({ timeout: 12_000 })
  return state
}

async function createAccount (page: Page, email = 'new@example.test') {
  await field(page, 'Name').fill('Nova Person')
  await field(page, 'Email').fill(email)
  await field(page, 'Password').fill('a long enough phrase')
  await page.getByRole('checkbox').check()
  await button(page, 'Create account').click()
  await expect(title(page, 'Verify your email')).toBeVisible()
}

async function typeCode (page: Page, code: string) {
  await digit(page, 1).focus()
  await page.keyboard.type(code)
}

function signUpCases () {
  test.use({ actionTimeout: 12_000 })
  test.beforeEach(async ({ page }) => {
    await page.route('**/vendor/muon3d-scenes/element.js', route => route.abort())
  })

  test('5.1 shows no step label, a 2 × 2 provider grid, the fields, the terms box and Sign in instead', async ({ page }) => {
    await open(page)
    await expect(page.getByText(/Step \d of 3|Layer 0\d/)).toHaveCount(0)
    await expect(page.locator('.auth-col')).toHaveCSS('row-gap', '16px')
    await expect(page.locator('.signup-form')).toHaveCSS('row-gap', '16px')
    await expect(page.locator('.auth-field').first()).toHaveCSS('row-gap', '8px')
    await expect(page.getByText(/Already have an account/)).toHaveText('Already have an account? Sign in instead')
    const boxes = await Promise.all(['Google', 'GitHub', 'Microsoft', 'Apple'].map(async provider =>
      (await page.getByRole('group', { name: 'Sign-up providers' }).getByRole('button', { name: `Continue with ${provider}`, exact: true }).boundingBox())!
    ))
    expect(boxes[0].y).toBe(boxes[1].y)
    expect(boxes[2].y).toBeGreaterThan(boxes[0].y)
    const column = (await page.locator('.auth-col').boundingBox())!
    expect(Math.abs(boxes[0].x - column.x)).toBeLessThanOrEqual(1)
    await expect(page.getByText('or', { exact: true })).toBeVisible()
    await expect(field(page, 'Name')).toHaveAttribute('autocomplete', 'name')
    await expect(field(page, 'Email')).toHaveAttribute('autocomplete', 'email')
    await expect(field(page, 'Password')).toHaveAttribute('autocomplete', 'new-password')
    await expect(field(page, 'Age')).toHaveCount(0)
    await expect(page.locator('form').getByRole('link', { name: /Terms/ })).toHaveAttribute('href', '/legal/terms?from=signup')
    await expect(page.locator('form').getByRole('link', { name: /Privacy notice/ })).toHaveAttribute('href', '/legal/privacy?from=signup')
    await expect(page.getByRole('link', { name: 'Sign in instead', exact: true })).toHaveAttribute('href', '/signin?client=fluidd')
  })

  test('5.1 names every missing field and sends nothing', async ({ page }) => {
    const state = await open(page)
    await button(page, 'Create account').click()
    await expect(page.getByText('Enter your name.')).toBeVisible()
    await expect(page.getByText('Enter an email address like you@example.com.')).toBeVisible()
    await expect(page.getByText('Use at least 8 characters.').first()).toBeVisible()
    await expect(page.getByText('Tick the box to agree to the Terms and the Privacy notice.')).toBeVisible()
    expect(state.seen).not.toContain('POST /v1/auth/sign-up')
  })

  test('5.1 the strength meter hint follows the password', async ({ page }) => {
    await open(page)
    await field(page, 'Password').fill('abcdefgh')
    await expect(page.getByText('Weak. A longer phrase is stronger.')).toBeVisible()
    await field(page, 'Password').fill('Abcdefghijklmno1')
    await expect(page.getByText('Strong.')).toBeVisible()
  })

  test('5.1 asks for an age only when the server says it is required', async ({ page }) => {
    const state = await open(page, '?client=fluidd', fake => { fake.signupAge = 'required' })
    await expect(field(page, 'Age')).toBeVisible()
    await field(page, 'Name').fill('Kid')
    await field(page, 'Email').fill('kid@example.test')
    await field(page, 'Password').fill('a long enough phrase')
    await field(page, 'Age').fill('12')
    await page.getByRole('checkbox').check()
    await button(page, 'Create account').click()
    await expect(page.getByText('You must be 13 or older to use MUON3D.').last()).toBeVisible()
    expect(state.signUps).toHaveLength(0)
  })

  test('5.1 an address that has an account points to Sign in instead', async ({ page }) => {
    await open(page, '?client=fluidd', fake => fake.accounts.push({ email: 'taken@example.test', name: 'T', password: 'x', twoStep: false, passkeys: [], verified: true }))
    await field(page, 'Name').fill('Nova')
    await field(page, 'Email').fill('taken@example.test')
    await field(page, 'Password').fill('a long enough phrase')
    await page.getByRole('checkbox').check()
    await button(page, 'Create account').click()
    await expect(page.getByText("There's already an account with this email.")).toBeVisible()
    await expect(page.getByRole('link', { name: 'Sign in instead' })).toHaveAttribute('href', '/signin?client=fluidd')
  })

  test('5.1 to 5.3 creates the account, verifies the code and hands off to the account page', async ({ page }) => {
    const state = await open(page)
    await createAccount(page)
    await expect(page.getByText(/Step \d of 3|Layer 0\d/)).toHaveCount(0)
    await expect(page.getByText('new@example.test')).toBeVisible()
    await expect(button(page, 'Send a new code')).toHaveCount(0)
    await expect(page.getByText('Resend in')).toBeVisible()
    expect(state.signUps).toHaveLength(1)
    // A wrong code keeps the person here with the spec copy.
    await typeCode(page, '000000')
    await expect(page.getByText("That code didn't work. Check it and try again.")).toBeVisible()
    await typeCode(page, '123456')
    await expect(title(page, "You're signed in")).toBeVisible()
    const [first] = (state.signUps[0] as { name: string }).name.split(' ')
    await expect(page.getByText('Welcome, ' + first, { exact: true })).toBeVisible()
    await expect(page.locator('.welcome-tile')).toHaveCount(3)
    await expect(page.getByRole('link', { name: /Add a printer/ })).toHaveAttribute('href', 'https://control.muon3d.com/')
    await expect(page.locator('.welcome-qr svg')).toBeVisible()
    await expect(page.getByText('Your MUON3D account is ready.')).toBeVisible()
    await expect(page.getByRole('link', { name: /Discover models/ })).toHaveAttribute('href', 'https://library.muon3d.com/discover')
    await button(page, 'Continue to Muon3D Control').click()
    await expect.poll(() => state.handoffs.length).toBe(1)
    expect(new URL(state.handoffs[0]).searchParams.get('next')).toBe('/account')
  })

  test('5.1 to 5.3 an OAuth return path is carried through to the handoff', async ({ page }) => {
    const target = '/authorize?client_id=fluidd&state=fixture-state'
    const state = await open(page, '?client=fluidd&return=' + encodeURIComponent(target))
    await createAccount(page)
    await expect(field(page, 'Password')).toHaveCount(0)
    await typeCode(page, '123456')
    await expect(title(page, "You're signed in")).toBeVisible()
    const [first] = (state.signUps[0] as { name: string }).name.split(' ')
    await expect(page.getByText('Welcome, ' + first, { exact: true })).toBeVisible()
    await expect(page.locator('.welcome-tile')).toHaveCount(3)
    await expect(page.getByRole('link', { name: /Add a printer/ })).toHaveAttribute('href', 'https://control.muon3d.com/')
    await expect(page.locator('.welcome-qr svg')).toBeVisible()
    await button(page, 'Continue to Muon3D Control').click()
    await expect.poll(() => state.handoffs.length).toBe(1)
    expect(new URL(state.handoffs[0]).searchParams.get('next')).toBe(target)
  })

  test('5.1 the strength hint is announced with the password field', async ({ page }) => {
    await open(page)
    await expect(field(page, 'Password')).toHaveAccessibleDescription(/Use at least 8 characters/)
  })

  test('5.2 Change goes back with the fields filled and replaces the unverified address', async ({ page }) => {
    await open(page)
    await createAccount(page)
    await page.getByRole('button', { name: 'Change', exact: true }).click()
    await expect(title(page, 'Create an account')).toBeVisible()
    await expect(field(page, 'Name')).toHaveValue('Nova Person')
    await expect(field(page, 'Email')).toHaveValue('new@example.test')
    await field(page, 'Email').fill('other@example.test')
    await button(page, 'Change email').click()
    await expect(title(page, 'Verify your email')).toBeVisible()
    await expect(page.getByText('other@example.test')).toBeVisible()
  })

  test('5.2 without the in-memory session it redirects to sign-in with the notice', async ({ page }) => {
    const state = new AccountsFake()
    await serveAccounts(page, state)
    await page.goto('/signup/verify?client=fluidd')
    await expect(title(page, 'Sign in')).toBeVisible({ timeout: 12_000 })
    await expect(page.getByText('Sign in to finish verifying your email.')).toBeVisible()
  })

  test('5.3 without the in-memory session it redirects to sign-in', async ({ page }) => {
    await serveAccounts(page, new AccountsFake())
    await page.goto('/welcome')
    await expect(title(page, 'Sign in')).toBeVisible({ timeout: 12_000 })
  })

  test('5.1 strips a provider ticket from the address and asks for the terms only', async ({ page }) => {
    await serveAccounts(page, new AccountsFake())
    await page.goto('/signup#pending=ticket-1&provider=google')
    await expect(page.getByText('One more thing before we create your account with Google.')).toBeVisible({ timeout: 12_000 })
    expect(new URL(page.url()).hash).toBe('')
    await expect(field(page, 'Name')).toHaveCount(0)
    await expect(page.getByRole('checkbox')).toBeVisible()
  })
}

forEachTheme(() => test.describe(signUpCases))
