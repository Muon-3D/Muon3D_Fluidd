import { expect, test, type Page } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'
import { addVirtualAuthenticator } from './webauthn'

const local = '[data-tid="reauth-passkey"]'
const phone = '[data-tid="reauth-phone"]'
const password = '#acct-reauth-password'
const add = '[data-tid="passkey-add"]'
const saved = '[data-tid="passkey-added"]'

async function security (page: Page, mode: 'local' | 'phone' | 'code' | 'password' | 'strict') {
  const state = new AccountsFake()
  const hasKey = mode !== 'password' && mode !== 'code'
  state.signedIn = {
    name: '•',
    email: '•••',
    password: mode === 'code' ? '' : '•'.repeat(12),
    verified: true,
    staff: mode === 'strict' || mode === 'code',
    twoStep: mode !== 'password',
    passkeys: hasKey ? [{ id: 'AQ', name: '•', created_at: 1 }] : []
  }
  state.accounts = [state.signedIn]
  await serveAccounts(page, state)
  await page.route('**/vendor/muon3d-scenes/element.js', route => route.abort())
  await page.goto('/account/security')
  await expect(page.locator(add)).toBeVisible()
  if (hasKey) {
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
  // Observe the native call without substituting a credential or a capability.
  await page.evaluate(() => {
    const get = navigator.credentials.get.bind(navigator.credentials)
    navigator.credentials.get = options => {
      const key = options?.publicKey as (PublicKeyCredentialRequestOptions & { hints?: string[] }) | undefined
      document.documentElement.dataset.keyHints = key?.hints?.join(' ') ?? ''
      return get(options)
    }
    document.querySelector('[data-tid="passkey-add"]')!.addEventListener('click', () => performance.mark('add-key'), { once: true })
  })
  await page.locator(add).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(state.seen).not.toContain('POST /v1/me/reauth/passkey/options')
  expect(state.seen).not.toContain('POST /v1/me/passkeys/options')
  await expect(page.getByText('A code by email')).toHaveCount(0)
  return state
}

for (const mode of ['local', 'phone', 'strict'] as const) {
  test('passkey confirmation with ' + mode, async ({ page }, info) => {
    // In the phone case the only authenticator is hybrid. No internal key exists.
    const device = await addVirtualAuthenticator(page, mode === 'phone' ? 'hybrid' : 'internal')
    try {
      const state = await security(page, mode)
      await expect(page.locator(local)).toBeVisible()
      await expect(page.locator(phone)).toBeVisible()
      if (mode === 'strict') {
        await expect(page.getByText(/new passkey needs one you already have/)).toBeVisible()
        await expect(page.getByRole('dialog').getByText(/administrator/)).toBeVisible()
        await expect(page.locator(password)).toHaveCount(0)
        await expect(page.locator('.code-boxes')).toHaveCount(0)
      } else {
        await expect(page.locator(password)).toBeVisible()
        await expect(page.getByRole('dialog').getByRole('link', { name: /help/i })).toBeVisible()
      }
      const probe = await page.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
        return {
          elapsedMs: performance.measure('choices-visible', 'add-key').duration,
          overflow: dialog.scrollWidth - dialog.clientWidth,
          prompted: document.documentElement.dataset.keyHints !== undefined
        }
      })
      await info.attach('confirmation probe', { body: JSON.stringify(probe), contentType: 'application/json' })
      expect(probe.prompted).toBe(false)
      expect(probe.overflow).toBeLessThanOrEqual(1)
      await page.locator(mode === 'phone' ? phone : local).click()
      await expect(page.locator(saved)).toBeVisible()
      if (mode === 'phone') await expect(page.locator('html')).toHaveAttribute('data-key-hints', 'hybrid security-key')
      expect(state.seen.filter(call => call === 'POST /v1/me/reauth/passkey')).toHaveLength(1)
      expect(state.signedIn!.passkeys).toHaveLength(2)
    } finally { await device.remove() }
  })
}

for (const mode of ['code', 'password'] as const) {
  test('first passkey with ' + mode + ' only', async ({ page }) => {
    const device = await addVirtualAuthenticator(page)
    try {
      const state = await security(page, mode)
      await expect(page.locator(local + ', ' + phone)).toHaveCount(0)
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
