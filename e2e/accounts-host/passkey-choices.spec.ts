import { expect, test, type Page } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'
import { expectNoA11yViolations } from '../a11y'
import { addVirtualAuthenticator } from './webauthn'

const local = '[data-tid="reauth-passkey"]'
const phone = '[data-tid="reauth-phone"]'
const security = '[data-tid="reauth-security"]'
const passwordRow = '[data-tid="reauth-password"]'
const password = '#acct-reauth-password'
const add = '[data-tid="passkey-add"]'
const saved = '[data-tid="passkey-added"]'

interface Account {
  staff?: boolean
  // A passkey of this account on the virtual authenticator.
  key?: boolean
  password?: boolean
  twoStep?: boolean
  proofs?: string[]
  later?: Array<{ proof: string, from: string }>
}

async function openSecurity (page: Page, account: Account) {
  const state = new AccountsFake()
  state.signedIn = {
    name: '•',
    email: '•••',
    password: account.password === false ? '' : '•'.repeat(12),
    verified: true,
    staff: account.staff,
    twoStep: account.twoStep !== false,
    passkeys: account.key ? [{ id: 'AQ', name: '•', created_at: Math.floor(Date.now() / 1000) - 86400 }] : []
  }
  state.accounts = [state.signedIn]
  state.possibleProofs = account.proofs
  state.proofsLater = account.later
  await serveAccounts(page, state)
  await page.route('**/vendor/muon3d-scenes/element.js', route => route.abort())
  await page.goto('/account/security')
  await expect(page.locator(add)).toBeVisible()
  if (account.key) {
    state.signedIn.passkeys[0].id = await page.evaluate(async () => {
      const credential = await navigator.credentials.create({
        publicKey: {
          challenge: new Uint8Array(32),
          rp: { name: 'MUON3D' },
          user: { id: new Uint8Array([1]), name: '•', displayName: '•' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
        }
      })
      if (!credential) throw new Error('Expected a virtual credential')
      return credential.id
    })
  }
  // Watch the browser's own call: nothing is substituted.
  await page.evaluate(() => {
    const get = navigator.credentials.get.bind(navigator.credentials)
    navigator.credentials.get = options => {
      const key = options?.publicKey as (PublicKeyCredentialRequestOptions & { hints?: string[] }) | undefined
      document.documentElement.dataset.keyHints = key?.hints?.join(' ') ?? ''
      document.documentElement.dataset.keyRequest = [options?.mediation ?? 'plain', key?.allowCredentials?.length ?? 0].join(' ')
      return get(options)
    }
  })
  // The page redraws while its lists arrive: a press during that is lost.
  await page.waitForLoadState('networkidle')
  await page.locator(add).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(state.seen).not.toContain('POST /v1/me/reauth/passkey/options')
  expect(state.seen).not.toContain('POST /v1/me/passkeys')
  await expect(page.locator('html')).not.toHaveAttribute('data-key-hints', /.*/)
  await expect(page.getByText(/by email/i)).toHaveCount(0)
  return state
}

const rows = (page: Page) => page.locator('.reauth__row').evaluateAll(list => list.map(row => row.getAttribute('data-tid')))
const overflow = (page: Page) => page.getByRole('dialog').evaluate(dialog => Math.max(
  dialog.scrollWidth - dialog.clientWidth,
  ...Array.from(dialog.querySelectorAll('.reauth__row'), row => row.scrollWidth - row.clientWidth)
))

for (const [name, row, transport, hint] of [
  ['local', local, 'internal', 'client-device'],
  ['phone', phone, 'hybrid', 'hybrid'],
  ['security key', security, 'usb', 'security-key']
] as const) {
  test('passkey confirmation with ' + name, async ({ page }) => {
    // One authenticator, of the kind the row names.
    const device = await addVirtualAuthenticator(page, transport)
    try {
      const state = await openSecurity(page, { key: true })
      expect(await rows(page)).toEqual(['reauth-phone', 'reauth-passkey', 'reauth-security', 'reauth-password'])
      await expect(page.locator(password)).toHaveCount(0)
      await expect(page.getByRole('dialog').getByRole('link', { name: /help/i })).toBeVisible()
      expect(await overflow(page)).toBeLessThanOrEqual(1)
      await page.locator(row).click()
      await expect(page.locator(saved)).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('data-key-hints', hint)
      // The ordinary request, for this account's one key.
      await expect(page.locator('html')).toHaveAttribute('data-key-request', 'plain 1')
      expect(state.seen.filter(call => call === 'POST /v1/me/reauth/passkey')).toHaveLength(1)
      expect(state.signedIn!.passkeys).toHaveLength(2)
    } finally { await device.remove() }
  })
}

test('staff without a server list are asked for a passkey only', async ({ page }) => {
  const device = await addVirtualAuthenticator(page)
  try {
    const state = await openSecurity(page, { staff: true, key: true })
    await expect(page.getByText(/new passkey needs one you already have/)).toBeVisible()
    await expect(page.getByRole('dialog').getByText(/administrator/)).toBeVisible()
    expect(await rows(page)).toEqual(['reauth-phone', 'reauth-passkey', 'reauth-security'])
    await expect(page.locator('.code-boxes')).toHaveCount(0)
    await page.locator(local).click()
    await expect(page.locator(saved)).toBeVisible()
    expect(state.signedIn!.passkeys).toHaveLength(2)
  } finally { await device.remove() }
})

test('staff whose only way is a passkey are told what to do, then to set up an app', async ({ page }) => {
  const device = await addVirtualAuthenticator(page)
  try {
    const state = await openSecurity(page, { staff: true, key: true, twoStep: false, proofs: ['passkey'] })
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByText('Use the passkey you already have. If it\'s on your phone, choose another device and scan the code.')).toBeVisible()
    await expect(dialog.getByText('Don\'t have it any more? Ask another admin.')).toBeVisible()
    await expect(dialog.getByText(/authenticator app/i)).toHaveCount(0)
    expect(await rows(page)).toEqual(['reauth-phone', 'reauth-passkey', 'reauth-security'])
    await page.locator(local).click()
    const after = page.locator('[data-tid="passkey-next-sign-in"]')
    await expect(after).toContainText('The new passkey counts from your next sign-in.')
    await expect(after.getByRole('link', { name: /Set up an authenticator app too/ })).toHaveAttribute('href', '/account/security')
    expect(state.signedIn!.passkeys).toHaveLength(2)
  } finally { await device.remove() }
})

test('staff use a password and authenticator code where the server names them', async ({ page }) => {
  const device = await addVirtualAuthenticator(page)
  try {
    const state = await openSecurity(page, { staff: true, key: true, proofs: ['passkey', 'password_app_code', 'email_code'] })
    expect(await rows(page)).toEqual(['reauth-phone', 'reauth-passkey', 'reauth-security', 'reauth-password'])
    await expect(page.getByText(/extra permissions/)).toHaveCount(0)
    // The ways came with the ceremony: nothing was written to learn them.
    expect(state.seen.filter(call => call === 'POST /v1/me/passkeys/options')).toHaveLength(1)
    expect(state.seen).not.toContain('POST /v1/me/passkeys')
    await page.locator(passwordRow).click()
    await expect(page.locator(password)).toBeFocused()
    await expect(page.getByRole('dialog')).not.toContainText(/recovery/i)
    await page.locator(password).fill(state.signedIn!.password)
    await page.locator(password).press('Enter')
    await expect(page.locator('[data-tid="use-recovery"]')).toHaveCount(0)
    await page.getByLabel('Digit 1 of 6').pressSequentially('123456')
    const dialog = page.getByRole('dialog')
    // A full set of boxes may send itself.
    if (await dialog.count()) await dialog.getByRole('button', { name: 'Continue' }).click().catch(() => undefined)
    await expect(page.locator(saved)).toBeVisible()
    expect(state.seen).not.toContain('POST /v1/auth/sign-in')
    expect(state.seen).not.toContain('POST /v1/me/reauth/passkey/options')
    expect(state.seen.filter(call => call === 'POST /v1/me/passkeys/options')).toHaveLength(1)
    expect(state.seen.filter(call => call === 'POST /v1/me/passkeys')).toHaveLength(1)
  } finally { await device.remove() }
})

test('a later way shows its date and cannot be pressed', async ({ page }) => {
  const device = await addVirtualAuthenticator(page)
  try {
    const from = `${new Date().getFullYear() + 1}-01-03T12:00:00Z`
    await openSecurity(page, { staff: true, key: true, proofs: ['passkey'], later: [{ proof: 'password_app_code', from }] })
    const later = page.locator('[data-tid="reauth-later"]')
    await expect(later).toContainText(/Works from (3 January|January 3)/)
    await expect(later).toHaveAttribute('aria-disabled', 'true')
    await later.click({ force: true })
    await expect(page.locator(password)).toHaveCount(0)
  } finally { await device.remove() }
})

test('an empty list says whom to ask', async ({ page }) => {
  const device = await addVirtualAuthenticator(page)
  try {
    await openSecurity(page, { staff: true, key: true, proofs: [] })
    await expect(page.locator('[data-tid="reauth-no-way"]')).toContainText('Ask another administrator')
    await expect(page.locator('.reauth__row')).toHaveCount(0)
  } finally { await device.remove() }
})

for (const mode of ['code', 'password'] as const) {
  test('first passkey with ' + mode + ' only', async ({ page }) => {
    const device = await addVirtualAuthenticator(page)
    try {
      const state = await openSecurity(page, mode === 'code'
        ? { staff: true, password: false }
        : { twoStep: false })
      await expect(page.locator(local + ', ' + phone + ', ' + security)).toHaveCount(0)
      if (mode === 'code') {
        await expect(page.locator(password)).toHaveCount(0)
        await page.getByLabel('Digit 1 of 6').pressSequentially('123456')
      } else {
        await expect(page.locator('.code-boxes')).toHaveCount(0)
        await page.locator(password).fill(state.signedIn!.password)
      }
      await page.getByRole('dialog').getByRole('button', { name: 'Continue' }).click()
      await expect(page.locator(saved)).toBeVisible()
      expect(state.seen).not.toContain('POST /v1/me/reauth/passkey/options')
      expect(state.seen).not.toContain('POST /v1/auth/mfa')
      expect(state.signedIn!.passkeys).toHaveLength(1)
    } finally { await device.remove() }
  })
}

test('the list fits a narrow screen with large text and works by keyboard', async ({ page }) => {
  const device = await addVirtualAuthenticator(page)
  try {
    await openSecurity(page, { key: true })
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await page.addStyleTag({ content: 'html{font-size:200%}.a-dialog *{font-size:26px !important}' })
      expect(await overflow(page)).toBeLessThanOrEqual(1)
    }
    await expect(page.locator(phone)).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.locator(local)).toBeFocused()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await expect(page.locator(passwordRow)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator(password)).toBeFocused()
    await expect(page.locator(passwordRow)).toHaveAttribute('aria-expanded', 'true')
  } finally { await device.remove() }
})

for (const theme of ['dark', 'light'] as const) {
  test('the list and its open password fields pass the page audit, ' + theme, async ({ page }) => {
    await page.addInitScript(mode => localStorage.setItem('muon3d.theme', mode), theme)
    const device = await addVirtualAuthenticator(page)
    try {
      await openSecurity(page, { key: true, proofs: ['passkey', 'password_app_code'], later: [{ proof: 'recent_sign_in', from: '2999-01-03' }] })
      await page.locator(passwordRow).click()
      await expect(page.locator(password)).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expectNoA11yViolations(page)
    } finally { await device.remove() }
  })
}
