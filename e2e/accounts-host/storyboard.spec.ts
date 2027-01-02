import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'
import { addVirtualAuthenticator } from './webauthn'
import { expectTheme, setTheme } from './themes'

// Set ACCOUNTS_FRAMES to the output folder and run both accounts-host projects.
// Set VITE_ACCOUNTS_PHONE_APPROVAL=true to include the E2E-only phone pages.
// All identities, dates and requests in this capture are fixtures.
const directory = process.env.ACCOUNTS_FRAMES
const now = Math.floor(Date.now() / 1000) * 1000
const ago = (minutes: number) => new Date(now - minutes * 60000).toISOString()

function fixture () {
  const state = new AccountsFake()
  const account = {
    name: 'Account A',
    email: '•••@•••',
    password: '',
    twoStep: false,
    staff: true,
    verified: true,
    passkeys: [{ id: 'test', name: 'This device', created_at: stamp(1440) }]
  }
  state.accounts.push(account)
  return { account, state }
}

function passwordFixture () {
  const { account, state } = fixture()
  account.email = '•••@•••.test'
  account.password = '•'.repeat(12)
  account.passkeys = []
  account.staff = false
  return { state, account }
}

async function enterPassword (page: Page, state: AccountsFake) {
  const [account] = state.accounts
  await page.getByLabel('Email', { exact: true }).fill(account.email)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByLabel('Password', { exact: true }).fill(account.password)
}

function returning () {
  const { account, state } = fixture()
  state.known = [account, { name: 'Account B', email: '••••@•••' }].map((row, i) => ({
    name: row.name,
    email: row.email,
    handle: 'choice-' + i,
    initial: row.name.slice(-1),
    avatar_url: null,
    last_method: i === 0 ? 'passkey' : 'google',
    has_password: i === 0,
    has_passkey: i === 0,
    last_used: i === 0
  }))
  return state
}

const stamp = (minutes: number) => now / 1000 - minutes * 60

function member (count = 5) {
  const { state, account } = fixture()
  state.signedIn = {
    ...account,
    created_at: stamp(120 * 1440),
    password: '•'.repeat(12),
    twoStep: true,
    staff: false,
    passkeys: ['Laptop', 'Phone'].map((name, i) => ({
      id: 'device-' + i, name, created_at: stamp((90 - i * 20) * 1440), last_used_at: stamp(5 + i * 1440)
    }))
  }
  state.accounts = [state.signedIn]
  state.signedInAt = ago(2)
  state.identities = [{ provider: 'google', email: account.email, created_at: stamp(60 * 1440) }]
  state.events = ['sign_in', 'token_rotated', 'sign_in', 'passkey_added', 'sign_in', 'password_changed'].map((kind, i) => ({
    id: 'event-' + i,
    kind,
    device: ['Chrome on Windows', 'Safari on phone', 'Muon3D app'][i % 3],
    detail: { client: 'control', method: 'passkey', name: 'Script' },
    at: stamp(2 + 720 * i)
  }))
  const printers = Array.from({ length: count }, (_, i) => {
    const id = 'printer-' + i
    const name = 'Printer ' + String.fromCharCode(65 + i)
    const job = i === 0
      ? { state: 'printing', filename: 'Cable clips.gcode', print_duration: 1550, progress: 0.64 }
      : count === 12 && i <= 3
        ? { state: i === 3 ? 'paused' : 'printing', filename: ['Gear set', 'Bracket set', 'Phone stand'][i - 1], print_duration: 3720, progress: 0.5 }
        : { state: 'standby' }
    return {
      id,
      name,
      job,
      model: 'M1',
      online: i !== count - 1,
      shared: i === count - 2,
      shared_by: i === count - 2 ? 'Account B' : null,
      role: 'operator',
      share_count: i === 0 ? 2 : 0,
      last_seen: stamp(120 * i),
      last_used_at: stamp(i * 60),
      last_route: i % 3 === 2 ? 'cloud' : 'lan',
      linked_at: stamp((75 - i) * 1440)
    }
  })
  state.printers = printers
  const days = Array.from({ length: 365 }, (_, i) => {
    const prints = (3 + i * 7) % 9
    const entry = { prints, print_seconds: prints * (1700 + i % 5 * 800) }
    return { day: ago(i * 1440).slice(0, 10), ...entry, by_printer: [{ printer_id: printers[0].id, ...entry }] }
  })
  const printSeconds = days.reduce((sum, day) => sum + day.print_seconds, 0)
  state.activity = {
    printers: printers.map(({ id, name }) => ({ id, name })),
    days,
    totals: { busiest: count === 12 ? null : { printer_id: printers[0].id, print_seconds: printSeconds } }
  }
  return state
}

function tokensFixture () {
  const state = member()
  state.tokenNow = stamp(0)
  state.tokenOptions = {
    allow_no_expiry: true,
    grantable_permissions: [
      'printers:read', 'printers:control', 'printers:share', 'files:read', 'files:write',
      'library:read', 'library:publish', 'account:read'
    ]
  }
  state.tokens = ['Print script', 'Dashboard', 'Command line', 'Archive'].map((name, i) => ({
    id: 'record-' + i,
    name,
    prefix: 'demo',
    last4: '•••' + String.fromCharCode(65 + i),
    status: 'active',
    scope: ['permissions', 'apps', 'everything', 'permissions'][i],
    apps: i === 1 ? ['control'] : ['cli'],
    permissions: i === 1 ? [] : i ? ['files:read'] : ['printers:read', 'files:write', 'account:read'],
    created_at: stamp((20 + i * 30) * 1440),
    last_used_at: stamp([4, 60, 1440, 59040][i]),
    last_used_client: ['Script', 'Dashboard', 'CLI', 'Archive'][i],
    last_used_place: 'Region ' + (i + 1),
    expires_at: i === 3 ? null : stamp(-1440 * [72, 33, 6][i])
  }))
  return state
}

async function serveReturning (page: Page, state: AccountsFake) {
  await page.context().addCookies([{
    name: 'fixture-known',
    value: state.known.map(row => encodeURIComponent(row.handle)).join(','),
    url: test.info().project.use.baseURL!,
    httpOnly: true
  }])
  await serveAccounts(page, state)
}

async function openAccount (page: Page, state: AccountsFake, path = '') {
  await serveAccounts(page, state)
  await page.goto('/account' + path)
  await expect(page.locator('[data-tid="account-band"]')).toBeVisible()
}

async function capture (page: Page, frame: string, theme: 'light' | 'dark') {
  await expectTheme(page, theme)
  // Vue inserts the new content before its slide and fade finish. Phone approval
  // has two nested screens. Wait for both, leaving the looping artwork alone.
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.auth-screen')).every(screen => {
    if (/auth-(fwd|back)-(enter|leave)/.test(screen.className)) return false
    const style = getComputedStyle(screen)
    return style.opacity === '1' && style.transform === 'none' &&
      !screen.getAnimations().some(effect => effect.pending || effect.playState === 'running')
  }))
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(Array.from(document.querySelectorAll<HTMLImageElement>('.art-still'), image => image.decode()))
  })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0)
  const width = page.viewportSize()!.width
  await page.screenshot({
    path: join(directory!, `f${frame}-${width}-${theme}.png`),
    animations: 'disabled',
    scale: 'css',
    mask: [page.locator('[data-tid="tokens-secret"]')],
    maskColor: '#808080',
    fullPage: true
  })
}

// Hold the browser ceremony open to show the page underneath. The OS draws its own sheet.
async function waitForPasskey (page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.credentials, 'get', { value: () => new Promise(() => {}) })
  })
}

if (directory) {
  for (const theme of ['light', 'dark'] as const) {
    test.describe(`Account drawings in ${theme}`, () => {
      test.beforeEach(async ({ page }, info) => {
        await page.setViewportSize(info.project.name === 'host-phone' ? { width: 390, height: 844 } : { width: 1280, height: 800 })
        await setTheme(page, theme)
        await page.clock.setFixedTime(now)
      })

      test('2.3–2.5 · Sign in using a password and code', async ({ page }) => {
        const { state, account } = passwordFixture()
        account.twoStep = true
        await serveAccounts(page, state)
        await page.goto('/signin?client=fluidd')
        await expect(page.getByRole('link', { name: 'Create account', exact: true })).toBeVisible()
        await expect(page.locator('.provider-control')).toHaveCount(4)
        await capture(page, '2-3', theme)
        await enterPassword(page, state)
        await expect(page.locator('.account-chip__email')).toHaveText(account.email)
        await capture(page, '2-4', theme)
        await page.getByRole('button', { name: 'Sign in', exact: true }).click()
        await expect(page.getByRole('heading', { name: 'Enter your authenticator code' })).toBeVisible()
        await expect(page.locator('.account-chip__email')).toHaveText(account.email)
        await page.getByLabel('Digit 1 of 6').focus()
        await page.keyboard.type('4829')
        await expect(page.getByLabel('Digit 5 of 6')).toBeFocused()
        await capture(page, '2-5', theme)
      })

      if (process.env.VITE_ACCOUNTS_PHONE_APPROVAL === 'true') {
        test('2.5a–d · Match the number on a separate phone', async ({ page, context }) => {
          const { state, account } = passwordFixture()
          account.twoStep = true
          account.passkeys = [{ id: 'test', name: 'Passkey', created_at: stamp(1440) }]
          state.phoneApproval = { now: () => now }
          await serveAccounts(page, state)
          await page.goto('/signin?client=fluidd')
          await enterPassword(page, state)
          await page.getByRole('button', { name: 'Sign in', exact: true }).click()
          await expect(page.locator('.approval-number b')).toHaveText('47')
          await capture(page, '2-5a', theme)
          await page.getByRole('button', { name: 'Use another way' }).click()
          await expect(page.locator('.approval-method')).toHaveCount(4)
          await capture(page, '2-5d', theme)
          await page.getByRole('button', { name: 'Back', exact: true }).click()
          await expect(page.locator('.approval-number b')).toHaveText('47')

          const phone = await context.newPage()
          try {
            await phone.setViewportSize(page.viewportSize()!)
            await setTheme(phone, theme)
            await phone.clock.setFixedTime(now)
            await serveAccounts(phone, state)
            await phone.goto('/__approval')
            const approve = phone.getByRole('button', { name: 'Approve', exact: true })
            await expect(approve).toBeDisabled()
            await phone.getByRole('button', { name: '47' }).click()
            await expect(approve).toBeEnabled()
            await capture(phone, '2-5b', theme)
            await approve.click()
            await expect(phone.getByRole('heading', { name: 'Sign-in approved' })).toBeVisible()
          } finally {
            await phone.close()
          }

          await expect(page.getByRole('heading', { name: 'Approved on your phone' })).toBeVisible()
          await capture(page, '2-5c', theme)
          expect(state.handoffs).toHaveLength(0)
          await page.getByRole('button', { name: 'Continue to Muon3D Print' }).click()
          await expect.poll(() => state.handoffs.length).toBe(1)
          await page.goto('/account/sessions')
          const current = page.locator('[data-tid="session-row"]')
          await expect(current).toHaveCount(1)
          await expect(current).toContainText('This device')
          await expect(current).toContainText('Chrome')
          await expect(current).toContainText('Local area')
        })
      }

      test('2.6 · Offer a passkey', async ({ page }) => {
        const { state } = passwordFixture()
        state.passkeyPrompt = 'show'
        await serveAccounts(page, state)
        const authenticator = await addVirtualAuthenticator(page)
        try {
          await page.goto('/signin?client=fluidd')
          await enterPassword(page, state)
          await page.getByRole('button', { name: 'Sign in', exact: true }).click()
          await expect(page.getByRole('heading', { name: 'Sign in faster next time' })).toBeVisible()
          await expect(page.locator('.fingerprint path')).toHaveCount(16)
          await capture(page, '2-6', theme)
          await page.getByRole('button', { name: 'Add a passkey' }).click()
          await expect.poll(() => state.handoffs.length).toBe(1)
          expect(state.accounts[0].passkeys).toHaveLength(1)
        } finally {
          await authenticator.remove()
        }
      })

      test('3.1 · Choose an account', async ({ page }) => {
        const state = returning()
        state.known[1].handle = 'choice/+?#%'
        await serveReturning(page, state)
        await page.goto('/signin?client=fluidd')
        await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
        await page.getByRole('button', { name: /Options for/ }).last().click()
        await expect(page.getByRole('menuitem', { name: 'Remove from this device' })).toBeVisible()
        await capture(page, '3-1', theme)
        await page.getByRole('menuitem', { name: 'Remove from this device' }).click()
        await expect(page.locator('.known-choice')).toHaveCount(1)
        expect(state.seen).toContain('DELETE /v1/auth/known/choice%2F%2B%3F%23%25')
      })

      test('3.2 · Waiting for a passkey', async ({ page }) => {
        await serveReturning(page, returning())
        await waitForPasskey(page)
        await page.goto('/signin?client=fluidd')
        await page.locator('.known-choice').first().click()
        await expect(page.getByRole('heading', { name: 'Waiting for your passkey…' })).toBeVisible()
        await expect(page.getByRole('button', { name: 'Use password instead' })).toBeVisible()
        await capture(page, '3-2', theme)
      })

      test('3.2 · A different passkey account requires a choice', async ({ page }) => {
        const state = returning()
        const other = state.known[1]
        state.accounts.push({
          ...state.accounts[0],
          name: other.name,
          email: other.email,
          passkeys: [{ name: 'Browser', id: 'AQI', created_at: stamp(1440) }]
        })
        await serveReturning(page, state)
        await page.addInitScript(() => {
          const data = new Uint8Array([1, 2]).buffer
          Object.defineProperty(navigator.credentials, 'get', {
            value: async () => ({
              type: 'public-key',
              id: 'AQI',
              rawId: data,
              response: { signature: data, authenticatorData: data, clientDataJSON: data }
            })
          })
        })
        await page.goto('/signin?client=fluidd')
        await page.locator('.known-choice').first().click()
        await expect(page.getByRole('heading', { name: 'You signed in to a different account' })).toBeVisible()
        await expect(page.getByRole('status')).toContainText("You're signed in as " + other.email)
        const identities = page.getByRole('status').locator('bdi')
        await expect(identities).toHaveText([state.known[0].email, other.email])
        await expect(identities.last()).toHaveCSS('overflow-wrap', 'anywhere')
        await capture(page, '3-2-different', theme)
        await page.getByRole('button', { name: 'Switch account' }).click()
        await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
        expect(state.signOutOrder).toEqual(['sign-out'])
        expect(state.seen).not.toContain('POST /v1/handoff')
      })

      test('3.5 · Passkey cancelled', async ({ page }) => {
        await serveReturning(page, returning())
        await page.addInitScript(() => {
          Object.defineProperty(navigator.credentials, 'get', { value: () => Promise.reject(new DOMException('', 'NotAllowedError')) })
        })
        await page.goto('/signin?client=fluidd')
        await page.locator('.known-choice').first().click()
        await expect(page.getByRole('heading', { name: 'Passkey cancelled' })).toBeVisible()
        await capture(page, '3-5', theme)
      })

      test('4.1 and 4.5b · Check the email or sign in here too', async ({ page }, info) => {
        const { state, account } = passwordFixture()
        account.email = '•••@gmail.com'
        await serveAccounts(page, state)
        await page.goto('/signin?client=fluidd')
        await enterPassword(page, state)
        await page.getByRole('button', { name: 'Email me a sign-in link instead' }).click()
        await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
        const mail = page.getByRole('link', { name: /Open Gmail/ })
        await expect(mail).toHaveCount(info.project.name === 'host-phone' ? 0 : 1)
        if (info.project.name === 'host-desktop') await expect(mail).toHaveCSS('height', '44px')
        await expect(page.getByRole('group', { name: '6-digit code' })).toBeVisible()
        await capture(page, '4-1', theme)
        state.linkState = 'used'
        await expect(page.getByRole('heading', { name: 'Signed in on another device' })).toBeVisible()
        await expect(page.getByRole('group', { name: '6-digit code' })).toBeVisible()
        await capture(page, '4-5b', theme)
      })

      test('4.2 and 4.5 · Open and confirm a sign-in link', async ({ page }) => {
        const { state } = passwordFixture()
        state.linkRequestedAt = ago(2)
        await serveAccounts(page, state)
        await page.goto('/link#token=good')
        await expect(page.getByText('Requested from')).toBeVisible()
        expect(state.seen).not.toContain('POST /v1/auth/magic-link/redeem')
        await expect(page).toHaveURL(/\/link$/)
        await capture(page, '4-2', theme)
        await page.getByRole('button', { name: 'Continue', exact: true }).click()
        await expect(page.getByText('You can close this tab.')).toBeVisible()
        await capture(page, '4-5', theme)
      })

      test('4.2b · Cancel the link', async ({ page }) => {
        const { state } = passwordFixture()
        await serveAccounts(page, state)
        await page.goto('/link#token=good')
        await page.getByRole('button', { name: "This wasn't me" }).click()
        await expect(page.getByRole('heading', { name: "We've cancelled this link" })).toBeVisible()
        await capture(page, '4-2b', theme)
      })

      test('4.3 · Already used link', async ({ page }) => {
        await serveAccounts(page, passwordFixture().state)
        await page.goto('/link#token=used')
        await expect(page.getByRole('heading', { name: 'This link has already been used' })).toBeVisible()
        await expect(page.locator('.link-lights')).toBeVisible()
        await capture(page, '4-3-used', theme)
      })

      test('4.3 and 4.4 · Expired and waiting for a new link', async ({ page }) => {
        const { state } = passwordFixture()
        state.limits['POST /v1/auth/magic-link/resend'] = { remaining: 0, retry_after_s: 299 }
        await serveAccounts(page, state)
        await page.goto('/link#token=expired')
        await expect(page.getByRole('heading', { name: 'This link has expired' })).toBeVisible()
        await expect(page.locator('.link-lights')).toBeVisible()
        await capture(page, '4-3', theme)
        await page.getByRole('button', { name: 'Send a new link' }).click()
        await expect(page.locator('.link-wait-art text')).toHaveText('4:59')
        await capture(page, '4-4', theme)
        await page.getByRole('button', { name: 'Use your password' }).click()
        await expect(page.getByRole('heading', { name: 'Enter your email' })).toBeVisible()
      })

      test('5.1–5.3 · Create and verify an account', async ({ page }, info) => {
        const state = new AccountsFake()
        await serveAccounts(page, state)
        if (info.project.name === 'host-desktop') await page.setViewportSize({ width: 1280, height: 950 })
        await page.goto('/signup?client=fluidd')
        await expect(page.getByRole('heading', { name: 'Create an account' })).toBeVisible()
        await page.getByLabel('Name', { exact: true }).fill('Account A')
        await page.getByLabel('Email', { exact: true }).fill('•••@gmail.com')
        await page.getByLabel('Password', { exact: true }).fill('•'.repeat(16))
        await page.getByRole('checkbox').check()
        await expect(page.locator('.signup-form')).toHaveCSS('row-gap', '16px')
        await expect(page.getByText('Good. A longer phrase is stronger.')).toBeVisible()
        await capture(page, '5-1', theme)
        if (info.project.name === 'host-desktop') await page.setViewportSize({ width: 1280, height: 800 })
        await page.getByRole('button', { name: 'Create account' }).click()
        await expect(page.getByRole('heading', { name: 'Verify your email' })).toBeVisible()
        const mail = page.getByRole('link', { name: /Open Gmail/ })
        await expect(mail).toHaveCount(info.project.name === 'host-phone' ? 0 : 1)
        if (info.project.name === 'host-desktop') await expect(mail).toHaveCSS('height', '44px')
        await page.getByLabel('Digit 1 of 6').focus()
        await page.keyboard.type('12')
        await expect(page.getByLabel('Digit 3 of 6')).toBeFocused()
        await capture(page, '5-2', theme)
        await page.keyboard.type('3456')
        await expect(page.getByRole('heading', { name: "You're signed in" })).toBeVisible()
        await expect(page.locator('.welcome-tile')).toHaveCount(3)
        await expect(page.locator('.welcome-qr svg')).toBeVisible()
        await expect(page.getByRole('button', { name: 'Continue to Muon3D Print' })).toBeEnabled()
        await capture(page, '5-3', theme)
      })

      for (const count of [5, 12]) {
        test(`6.1 · Overview with ${count} printers`, async ({ page }) => {
          await openAccount(page, member(count))
          const rows = page.locator('[data-tid="overview-printer-row"]')
          await expect(rows).toHaveCount(5)
          await expect(rows.first()).toContainText('Cable clips · 64%')
          await expect(rows.first().locator('[data-tid="printer-timer"]')).toContainText('0:14:32')
          await expect(page.locator('[data-tid="spool-announce"]')).not.toBeEmpty()
          await expect(page.locator('[data-tid="activity-row"]')).toHaveCount(5)
          const month = await page.evaluate(() => new Date().getMonth())
          const labels = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ')
          await expect(page.locator('.sp-month')).toHaveText([1, 4, 7, 10, 12].map(offset => labels[(month + offset) % 12]))
          await expect(page.locator('.sp-stat')).toHaveCount(count === 12 ? 3 : 4)
          const toggle = page.locator('.ov-activity header [data-tid="activity-toggle"]')
          await expect(toggle).toHaveText('See all')
          const phone = page.viewportSize()!.width === 390
          await capture(page, count === 12 ? '6-1-prime' : phone ? '6-1b' : '6-1', theme)
          await toggle.click()
          await expect(page.locator('[data-tid="activity-row"]')).toHaveCount(6)
          await expect(toggle).toHaveText('Show less')
        })
      }

      test('6.2 · Sign-in & security', async ({ page }) => {
        await openAccount(page, member(), '/security')
        await expect(page.locator('[data-tid="passkey-card"]')).toHaveCount(2)
        await expect(page.getByRole('switch', { name: 'Emailed sign-in links' })).toBeChecked()
        await expect(page.locator('[data-tid="security-providers"]')).toContainText('1 linked')
        await capture(page, page.viewportSize()!.width === 390 ? '6-2b' : '6-2', theme)
      })

      if (process.env.VITE_ACCOUNTS_PHONE_APPROVAL === 'true') {
        test('6.2a · Phones that approve sign-ins', async ({ page }) => {
          const state = member()
          state.phoneApproval = {
            now: () => now,
            enabled: true,
            authenticator: true,
            approvers: ['Phone A', 'Phone B'].map((name, i) => ({
              id: 'phone-' + i, name, app: 'Muon app', created_at: stamp(1440 * (30 + i)), last_used_at: stamp(2 + 1440 * i)
            }))
          }
          await openAccount(page, state, '/security')
          await page.locator('[data-tid="approvers-open"]').click()
          await expect(page.locator('[data-tid="approver-card"]')).toHaveCount(2)
          await page.locator('[data-tid="approver-menu"]').first().click()
          await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeVisible()
          await capture(page, '6-2a', theme)
        })
      }

      test('6.3 · Sessions without the optional browser list', async ({ page }) => {
        const state = member()
        state.sessions = [{ id: 'current', current: true, device_label: 'Browser', kind: 'browser', created_at: stamp(1440) }]
        const read = page.waitForResponse('/v1/me/remembered-browsers')
        await openAccount(page, state, '/sessions')
        expect((await read).status()).toBe(404)
        await expect(page.locator('[data-tid="session-row"]')).toHaveCount(1)
        await expect(page.locator('[data-tid="remembered-browsers-card"]')).toHaveCount(0)
        await expect(page.getByRole('alert')).toHaveCount(0)
        await capture(page, '6-3-sessions', theme)
      })

      test('6.3 · Devices & sessions', async ({ page }) => {
        const state = member()
        state.sessions = ['Chrome on Windows', 'Muon app on phone', 'Safari on Mac', 'Edge on Windows'].map((label, i) => ({
          id: 'session-' + i,
          current: !i,
          device_label: label,
          kind: i === 1 ? 'app' : 'browser',
          created_at: stamp(90 * 1440),
          last_used_at: stamp([1, 60, 4320, 17280][i])
        }))
        const browsers = [
          { id: 'a', device_label: 'Chrome on Windows', current: true },
          { id: 'b', device_label: 'Safari on Mac', current: false }
        ]
        await serveAccounts(page, state)
        await page.route('/v1/me/remembered-browsers', route => route.fulfill({ json: { browsers } }))
        await page.route('/v1/me/remembered-browsers/b', route => route.request().method() === 'DELETE'
          ? route.fulfill({ status: 204 })
          : route.fallback())
        await page.goto('/account/sessions')
        await expect(page.locator('[data-tid="account-band"]')).toBeVisible()
        await expect(page.locator('[data-tid="session-row"]')).toHaveCount(4)
        await expect(page.locator('[data-tid="remembered-browser"]')).toHaveCount(2)
        await expect(page.getByText('This browser', { exact: true })).toBeVisible()
        await capture(page, '6-3', theme)
        await page.getByRole('button', { name: 'Forget on Safari on Mac' }).click()
        await expect(page.locator('[data-tid="remembered-browser"]')).toHaveCount(1)
        await expect(page.locator('[data-tid="session-row"]')).toHaveCount(4)
      })

      test('6.4a and 6.4b · Connected apps', async ({ page }) => {
        const state = member()
        state.connectedApps = [{ client_id: 'fluidd', name: 'Muon3D Print', first_party: true, scopes: ['printers:read'] }]
        await openAccount(page, state, '/apps')
        await expect(page.locator('[data-tid="apps-coming-soon"]')).toBeVisible()
        await expect(page.locator('[data-tid="own-apps-note"]')).toBeVisible()
        await capture(page, '6-4a', theme)
        state.connectedApps.push(...['Print planner', 'Print archive'].map((name, i) => ({
          client_id: 'external-' + i,
          name,
          publisher: 'Publisher ' + (i + 1),
          scopes: i ? ['files:read'] : ['printers:read', 'printers:camera'],
          approved_at: stamp(30 * 1440),
          last_used_at: stamp(15 + i * 1440)
        })))
        await page.reload()
        await expect(page.locator('[data-tid="external-app-card"]')).toHaveCount(2)
        await capture(page, '6-4b', theme)
      })

      test('6.1″ · View all printers as a list', async ({ page }) => {
        await openAccount(page, member(12))
        await page.locator('[data-tid="overview-printers-more"]').click()
        const rows = page.locator('[data-tid="printers-list-row"]')
        await expect(rows).toHaveCount(12)
        await expect(rows.first().getByRole('progressbar')).toHaveAttribute('aria-valuenow', '64')
        await expect(rows.first().locator('[data-tid="printer-row-link"]')).toContainText('Wi-Fi')
        await expect(rows.first().locator('[data-tid="printer-row-link"]')).toHaveAttribute('href', /^https:\/\/control\.muon3d\.com\//)
        await capture(page, '6-1-double-prime', theme)
        await page.getByLabel('Filter by connection').selectOption('cloud')
        await page.getByLabel('Search printers and jobs').fill('bracket')
        await expect(rows).toHaveCount(1)
        await rows.first().getByRole('button', { name: /More for/ }).click()
        await expect(page.getByRole('menu')).toContainText('Manage sharing')
      })

      test('6.5 · Printer cards', async ({ page }) => {
        const state = member(3)
        state.printers[1] = { ...state.printers[1], shared: false, shared_by: null }
        await openAccount(page, state, '/printers')
        const cards = page.locator('[data-tid="printer-card"]')
        await expect(cards).toHaveCount(3)
        await expect(cards.first()).toContainText('Printing')
        await expect(cards.last()).toContainText('Offline')
        await expect(cards.first().getByRole('progressbar')).toHaveAttribute('aria-valuenow', '64')
        await expect(cards.first().locator('.printer-state__timer--card')).toContainText('0:14:32 left · done')
        await expect(cards.first().locator('.pc-remove.a-btn--danger')).toHaveText('Remove')
        await expect(cards.last().getByRole('progressbar')).toHaveCount(0)
        await capture(page, '6-5', theme)
      })

      test('6.6 · Privacy & data', async ({ page }) => {
        await openAccount(page, member(), '/privacy')
        await expect(page.locator('[data-tid="privacy-auto-reports"]')).toBeChecked()
        await expect(page.locator('[data-tid="privacy-email-news"]')).toBeEnabled()
        await expect(page.locator('[data-tid="privacy-download-card"]')).toBeVisible()
        await expect(page.locator('[data-tid="privacy-delete-card"]')).toBeVisible()
        await capture(page, '6-6', theme)
      })

      test('6.7 · API & tokens', async ({ page }) => {
        await openAccount(page, tokensFixture(), '/tokens')
        const rows = page.locator('[data-tid="token-row"]')
        await expect(rows).toHaveCount(4)
        await expect(rows.first()).toContainText('Region 1 · Script')
        await expect(rows.last()).toContainText('No expiry')
        await expect(page.locator('.tok-info > svg')).toBeVisible()
        await expect(page.locator('.tok-info [data-tid="tokens-count"]')).toContainText('4 of 20')
        await expect(rows.first().getByRole('button', { name: 'Rotate' }).locator('svg')).toBeVisible()
        expect(await rows.first().locator('.tok-act button').evaluateAll(buttons =>
          new Set(buttons.map(button => button.getBoundingClientRect().top)).size)).toBe(1)
        await capture(page, '6-7', theme)
      })

      test('6.7′ · Current token choices and session renewal', async ({ page }) => {
        const state = member()
        await openAccount(page, state, '/tokens')
        await page.locator('[data-tid="tokens-make"]').click()
        await page.locator('[data-tid="tokens-name"]').fill('Script')
        await expect(page.locator('[data-tid^="tokens-perm-"]')).toHaveCount(3)
        await expect(page.getByText('No expiry', { exact: true })).toHaveCount(0)
        await capture(page, '6-7-prime-current', theme)
        await page.route('/v1/tokens', route => route.request().method() === 'GET'
          ? route.fulfill({ status: 401, json: { code: 'login_required' } })
          : route.fallback())
        // The first 401 renews once. The page only sees the result of the retry.
        let refusals = 0
        const refresh = page.waitForResponse(response =>
          response.url().endsWith('/v1/tokens') && response.status() === 401 && ++refusals === 2)
        await page.locator('[data-tid="tokens-create"]').click()
        await refresh
        await expect(page.locator('[data-tid="tokens-done"]')).toBeVisible()
        await expect(page.locator('[data-tid="tokens-secret"]')).toBeVisible()
        await capture(page, '6-7-double-prime-renew', theme)
        await page.locator('[data-tid="tokens-done"]').click()
        await expect(page).toHaveURL(/[/]signin[?]/)
      })

      test('6.7′ and 6.7″ · Create a token and show it once', async ({ page }) => {
        const state = tokensFixture()
        state.printers = []
        const phone = page.viewportSize()!.width === 390
        if (!phone) await page.setViewportSize({ width: 1280, height: 950 })
        await openAccount(page, state, '/tokens')
        await page.locator('[data-tid="tokens-make"]').click()
        await page.locator('[data-tid="tokens-name"]').fill('Print queue')
        await page.locator('[data-tid="tokens-app-slicer"]').check()
        await expect(page.locator('[data-tid="tokens-from"]')).toHaveCount(2)
        await expect(page.locator('[data-tid="tokens-perm-printers:read"]')).toBeChecked()
        await expect(page.locator('[data-tid="tokens-perm-files:write"]')).toBeChecked()
        await capture(page, '6-7-prime', theme)
        if (phone) {
          await page.locator('[data-tid="tokens-summary"]').scrollIntoViewIfNeeded()
          await capture(page, '6-7-prime-permissions', theme)
        }
        await page.locator('[data-tid="tokens-create"]').click()
        await expect(page.locator('[data-tid="tokens-copy"]')).toBeVisible()
        await expect(page.locator('[data-tid="tokens-fresh"]')).toContainText('Print queue')
        await capture(page, '6-7-double-prime', theme)
        await page.locator('[data-tid="tokens-done"]').click()
        await expect(page.locator('[data-tid="tokens-secret"]')).toHaveCount(0)
        await expect(page.locator('[data-tid="token-row"]')).toHaveCount(5)
      })

      test('6.7‴ · Rotate a token', async ({ page }) => {
        const state = tokensFixture()
        await openAccount(page, state, '/tokens')
        await page.locator('[data-tid="token-rotate-record-0"]').click()
        await expect(page.locator('[data-tid="tokens-grace-day"]')).toBeChecked()
        await expect(page.locator('[data-tid="tokens-grace-now"]')).not.toBeChecked()
        await capture(page, '6-7-triple-prime', theme)
        await page.locator('[data-tid="tokens-rotate-confirm"]').click()
        await expect(page.locator('[data-tid="tokens-old-secret"]')).toContainText('tomorrow')
        await capture(page, '6-7-rotated', theme)
        await page.locator('[data-tid="tokens-done"]').click()
        await expect(page.locator('[data-tid="tokens-secret"]')).toHaveCount(0)
        expect(state.events[0].kind).toBe('token_rotated')
      })

      test('8.8 · Staff session ended', async ({ page }) => {
        const { account, state } = fixture()
        state.signedIn = account
        state.signedInAt = ago(60)
        await serveAccounts(page, state)
        await page.goto('/confirm?client=admin&ended=limit')
        await expect(page.getByText('ended · 60 min limit')).toBeVisible()
        await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
        await capture(page, '8-8', theme)
      })

      test('7.5 · Staff only', async ({ page }) => {
        const { account, state } = fixture()
        account.staff = false
        state.signedIn = account
        state.signedInWith = 'passkey'
        state.signedInAt = state.lastPasskeyAt = ago(1)
        await serveAccounts(page, state)
        await page.goto('/confirm?client=fleet')
        await expect(page.getByText('not on this account')).toBeVisible()
        await capture(page, '7-5', theme)
      })

      for (const [client, label] of [['fleet', 'Fleet'], ['admin', 'Admin'], ['observe', 'Observability']]) {
        test(`7.2 and 7.3 · ${label}`, async ({ page }) => {
          const { account, state } = fixture()
          await serveAccounts(page, state)
          await waitForPasskey(page)
          const path = '/confirm?client=' + client
          const heading = page.getByRole('heading', { name: "Confirm it's you to open " + label })
          await page.goto(path)
          await expect(heading).toBeVisible()
          await expect(heading).toHaveCSS('font-weight', '700')
          await expect(page.locator('li[aria-current=step]')).toContainText('Signed in with MUON3D')
          await expect(page.locator('.auth-foot a')).toHaveCount(3)
          await expect(page.locator('.auth-art')).toHaveCount(page.viewportSize()!.width === 390 ? 0 : 1)
          await capture(page, '7-2-' + client + '-signed-out', theme)

          state.signedIn = account
          state.signedInWith = 'google'
          state.signedInAt = ago(40)
          await page.goto(path)
          await expect(page.getByText('with Google · 40 min ago')).toBeVisible()
          await expect(page.locator('li[aria-current=step]')).toContainText('Passkey in the last 5 minutes')
          await capture(page, '7-2-' + client, theme)

          state.signedInWith = 'passkey'
          state.lastPasskeyAt = state.signedInAt = ago(120)
          await page.goto(path)
          await expect(page.getByText(/Your last one was 2 hours ago/)).toBeVisible()
          await page.getByRole('button', { name: 'Use your passkey' }).click()
          await expect(page.getByText('waiting for the tap')).toBeVisible()
          await capture(page, '7-3-' + client, theme)
        })
      }
    })
  }
}
