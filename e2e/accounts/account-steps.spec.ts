import { expect, test, type Page } from '@playwright/test'
import { AccountsFake, serveAccounts } from '../fakes/accounts'
import { addVirtualAuthenticator } from '../accounts-host/webauthn'

test.use({ baseURL: `http://localhost:${process.env.E2E_ACCOUNTS_HOST_PORT || 8093}`, trace: 'off', screenshot: 'off' })

async function signIn (page: Page, twoStep: boolean) {
  const state = new AccountsFake()
  const member = { email: ['fixture', 'example.test'].join('@'), name: '•', password: '•'.repeat(12), twoStep, passkeys: [], verified: true }
  state.accounts.push(member)
  state.passkeyPrompt = twoStep ? 'hidden' : 'show'
  await serveAccounts(page, state)
  await page.goto('/signin')
  await page.getByLabel('Email', { exact: true }).fill(member.email)
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByLabel('Password', { exact: true }).fill(member.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  return state
}

test('authenticator entry, recovery and a paste after an autofill refusal', async ({ page }, info) => {
  const state = await signIn(page, true)
  await expect(page.getByRole('heading', { name: 'Enter your authenticator code' })).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0)
  const group = page.getByRole('group', { name: 'Authenticator code, 6-digit code' })
  await expect(group.getByRole('textbox')).toHaveCount(6)
  const first = group.getByLabel('Digit 1 of 6')
  await expect(first).toHaveAttribute('autocomplete', 'one-time-code')
  await first.fill('000000')
  await expect(page.getByRole('alert')).toContainText("That code didn't work")
  await expect(first).toBeFocused()
  await page.getByRole('button', { name: 'Use a recovery code' }).click()
  await expect(page.getByRole('heading', { name: 'Enter a recovery code' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Lost your codes/ })).toBeVisible()
  await page.getByRole('button', { name: 'Use your authenticator app instead' }).click()
  await expect(first).toBeVisible()
  const probe = await group.evaluate(async el => {
    const start = performance.now()
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const rects = Array.from(el.querySelectorAll('input'), input => input.getBoundingClientRect())
    return { twoFramesMs: performance.now() - start, widths: rects.map(r => r.width), fits: rects.every(r => r.left >= 0 && r.right <= innerWidth) }
  })
  await info.attach('code layout', { contentType: 'application/json', body: JSON.stringify(probe) })
  expect(probe.fits).toBe(true)
  expect(Math.min(...probe.widths)).toBeGreaterThan(0)
  await first.evaluate(input => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', '123 456')
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await expect.poll(() => state.handoffs.length).toBe(1)
  expect(state.seen.filter(s => s === 'POST /v1/auth/mfa')).toHaveLength(2)
})

test('passkey offer continues after confirmation with one device creation', async ({ page }) => {
  const device = await addVirtualAuthenticator(page)
  try {
    const state = await signIn(page, false)
    let attempts = 0
    await page.route('/v1/me/passkeys', route => {
      if (++attempts === 1) return route.fulfill({ status: 403, json: { reauth_required: true } })
      return route.fallback()
    })
    await page.getByRole('button', { name: 'Add a passkey' }).click()
    const dialog = page.getByRole('dialog', { name: 'Verify your identity' })
    await dialog.getByLabel('Password', { exact: true }).fill(state.accounts[0].password)
    expect(state.handoffs).toHaveLength(0)
    await dialog.getByRole('button', { name: 'Continue' }).click()
    await expect.poll(() => state.handoffs.length).toBe(1)
    expect(attempts).toBe(2)
    expect(state.accounts[0].passkeys).toHaveLength(1)
    expect(state.seen.filter(s => s === 'POST /v1/me/passkeys/options')).toHaveLength(1)
  } finally { await device.remove() }
})
