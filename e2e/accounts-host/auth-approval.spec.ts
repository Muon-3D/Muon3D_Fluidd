import { expect, test } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'

for (const outcome of ['fallback', 'approved', 'denied', 'expired']) {
  test('App approval after password — ' + outcome, async ({ page }) => {
    const state = new AccountsFake()
    state.accounts.push({ email: 'tester@example.test', name: 'Test Person', password: 'fixture-password', twoStep: true, passkeys: [], verified: true })
    await serveAccounts(page, state)
    await page.route('**/v1/auth/sign-in', route => route.fulfill({ status: 403, json: {
      mfa_required: true, mfa_token: 'fixture-mfa', app_approval: { number: '07', expires_at: Math.floor(Date.now() / 1000) + 120 }
    } }))
    await page.route('**/v1/auth/mfa/approval', route => {
      expect(route.request().postDataJSON()).toEqual({ mfa_token: 'fixture-mfa' })
      return route.fulfill({ json: outcome === 'approved'
        ? { state: 'approved', session: { token: 'fixture-session', account: { name: 'Test Person', email: 'tester@example.test' } } }
        : { state: outcome === 'fallback' ? 'pending' : outcome } })
    })
    await page.goto('/signin')
    await page.getByLabel('Email', { exact: true }).fill('tester@example.test')
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.getByLabel('Password', { exact: true }).fill('fixture-password')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Check your Muon3D app' })).toBeVisible()
    await expect(page.getByText('07', { exact: true })).toBeVisible()
    if (outcome === 'fallback') {
      await page.getByRole('button', { name: 'Use another way' }).click()
      await expect(page.getByLabel('Digit 1 of 6')).toBeVisible()
      await page.getByRole('button', { name: 'Sign in with a passkey or email instead' }).click()
      await expect(page.getByRole('button', { name: 'Sign in with a passkey', exact: true })).toBeVisible()
    } else if (outcome === 'expired') {
      await expect(page.getByRole('alert')).toContainText('expired')
      await page.getByRole('button', { name: 'Use another way' }).click()
      await expect(page.getByLabel('Digit 1 of 6')).toBeVisible()
      expect(state.handoffs).toHaveLength(0)
    } else if (outcome === 'denied') {
      await expect(page.getByRole('alert')).toContainText('denied')
      await expect(page.getByText('Use another way')).toHaveCount(0)
    } else {
      await expect.poll(() => state.handoffs.length).toBe(1)
    }
  })
}

for (const round of [1, 2]) {
  test('Passkey offer round ' + round, async ({ page }) => {
    const state = new AccountsFake()
    state.accounts.push({ email: 'tester@example.test', name: 'Test Person', password: 'fixture-password', twoStep: false, passkeys: [], verified: true })
    await serveAccounts(page, state)
    const client = await page.context().newCDPSession(page)
    await client.send('WebAuthn.enable')
    await client.send('WebAuthn.addVirtualAuthenticator', { options: {
      protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true
    } })
    await page.route('**/v1/me/passkey-prompt', route => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { show: true, round } })
      expect(route.request().postDataJSON()).toEqual({ action: 'not_now', round })
      return route.fulfill({ json: { ok: true } })
    })
    await page.route('**/v1/me/passkeys/options', route => route.fulfill({ json: {
      ceremony_id: 'test', options: { publicKey: {
        challenge: 'Zm9v', rp: { name: 'Test', id: 'localhost' },
        user: { id: 'YmFy', name: 'tester', displayName: 'Tester' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }]
      } }
    } }))
    await page.route('**/v1/me/passkeys', route => {
      expect(route.request().postDataJSON().credential.response.attestationObject).toBeTruthy()
      return route.fulfill({ json: { signed_out: true, handoff_continuation: 'fixture-continuation' } })
    })
    await page.goto('/signin')
    await page.getByLabel('Email', { exact: true }).fill('tester@example.test')
    await page.getByRole('button', { name: 'Continue', exact: true }).click()
    await page.getByLabel('Password', { exact: true }).fill('fixture-password')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('heading', { name: round === 1 ? 'Sign in faster next time' : 'Set up a passkey' })).toBeVisible()
    const handoff = page.waitForRequest('**/v1/handoff')
    await page.getByRole('button', { name: round === 1 ? 'Add a passkey' : 'Not now' }).click()
    expect((await handoff).headers().authorization).toBe(round === 1 ? 'Bearer fixture-continuation' : 'Bearer fixture-session')
    await expect.poll(() => state.handoffs.length).toBe(1)
  })
}
