import { afterEach, expect, it, vi } from 'vitest'
import { AccountsFake } from '../../../e2e/fakes/accounts'
import { clearPendingSession, getPendingSession } from '../services/session'
import { answer, remembered, settle, signInPage } from './sign-in-fixture'

afterEach(() => {
  Reflect.deleteProperty(navigator, 'credentials')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  clearPendingSession()
})

async function passwordPage (options: {
  query?: Record<string, string>
  available?: boolean
  twoStep?: boolean
  reply?: (path: string, init: RequestInit | undefined, state: AccountsFake) => Promise<Response>
} = {}) {
  const state = new AccountsFake()
  const account = {
    ...remembered(1), password: '•'.repeat(12), verified: true, twoStep: !!options.twoStep, passkeys: []
  }
  state.accounts.push(account)
  state.passkeyPrompt = 'show'
  const result = await signInPage(state, options.query, async (path, init) =>
    options.reply ? options.reply(path, init, state) : answer(state, path, init))
  const { page } = result
  vi.stubGlobal('PublicKeyCredential', { isUserVerifyingPlatformAuthenticatorAvailable: async () => options.available ?? true })
  Object.defineProperty(page.element, 'getAnimations', { value: () => [] })
  await page.get('#accounts-signin-email').setValue(account.email)
  await page.get('form').trigger('submit')
  await page.get('#accounts-signin-password').setValue(account.password)
  await page.get('form').trigger('submit')
  await settle()
  return { ...result, state }
}

it('waits on the fingerprint screen and hands off once after Not now with the suggested round', async () => {
  const target = '/authorize?client_id=fluidd&state=fixture'
  const { page, state, fetch, button, go } = await passwordPage({ query: { return: target } })
  try {
    expect(page.get('h1').text()).toBe('Sign in faster next time')
    expect(page.get('artpanel-stub').attributes('step')).toBe('passkey')
    const glyph = page.get('svg.fingerprint')
    expect(glyph.attributes('width')).toBe('92')
    expect(glyph.attributes('height')).toBe('103.04')
    expect(glyph.attributes('viewBox')).toBe('0 0 100 112')
    expect(glyph.get('path').attributes('d')).toBe('M8 1h84')
    expect(glyph.findAll('path')).toHaveLength(16)
    expect(glyph.attributes('stroke-width')).toBe('1.1')
    expect(page.text()).toContain('Use your fingerprint, face or screen lock instead of a password.')
    expect(page.find('form').exists()).toBe(false)
    expect(state.seen).not.toContain('POST /v1/handoff')
    const pending = getPendingSession()!
    expect(JSON.stringify(history.state)).not.toContain(pending.token)
    const skip = button('Not now')
    await skip.trigger('click')
    await skip.trigger('click')
    await vi.waitFor(() => expect(go).toHaveBeenCalledTimes(1))
    expect(fetch).toHaveBeenCalledWith('/v1/me/passkey-prompt', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer ' + pending.token, 'X-Muon-Account': expect.stringMatching(/^fixture-account-/) }),
      body: JSON.stringify({ action: 'not_now', round: 1 })
    }))
    expect(new URL(go.mock.calls[0][0], window.location.origin).searchParams.get('next')).toBe(target)
    expect(state.seen.filter(call => call === 'POST /v1/me/passkey-prompt')).toHaveLength(1)
    expect(state.passkeyPrompt).toBe('hidden')
  } finally { page.destroy() }
})

it('also offers after the password and authenticator code, never before the second factor', async () => {
  const { page, state } = await passwordPage({ twoStep: true })
  try {
    expect(page.get('h1').text()).toBe('Enter your authenticator code')
    expect(state.seen).not.toContain('GET /v1/me/passkey-prompt')
    page.findComponent({ name: 'CodeBoxes' }).vm.$emit('complete', '123456')
    await settle()
    expect(page.get('h1').text()).toBe('Sign in faster next time')
    expect(state.seen.indexOf('POST /v1/auth/mfa')).toBeLessThan(state.seen.indexOf('GET /v1/me/passkey-prompt'))
  } finally { page.destroy() }
})

it.each([true, false])('adds the passkey using the pending session and honours a returned handoff continuation (%s)', async continuation => {
  const { page, state, fetch, button, go } = await passwordPage({
    reply: async (path, init, state) => {
      if (path === '/v1/me/passkeys') return Response.json(continuation ? { handoff_continuation: 'next' } : { id: 'added' })
      return answer(state, path, init)
    }
  })
  const data = new Uint8Array([1, 2]).buffer
  const create = vi.fn().mockResolvedValue({ id: 'added', type: 'public-key', rawId: data, response: { attestationObject: data, clientDataJSON: data } })
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: { create } })
  try {
    const id = getPendingSession()!.account.id
    const bearer = getPendingSession()!.token
    await button('Add a passkey').trigger('click')
    await vi.waitFor(() => expect(go).toHaveBeenCalledTimes(1))
    expect(localStorage.getItem('muon.accounts.passkey.' + id)).toBe('yes')
    expect(create).toHaveBeenCalledOnce()
    const save = fetch.mock.calls.find(([path]) => path === '/v1/me/passkeys')![1]!
    const options = fetch.mock.calls.find(([path]) => path === '/v1/me/passkeys/options')![1]!
    expect(options.headers).toMatchObject({ Authorization: 'Bearer ' + bearer, 'X-Muon-Account': expect.stringMatching(/^fixture-account-/) })
    expect(save.headers).toMatchObject({ Authorization: 'Bearer ' + bearer, 'X-Muon-Account': new Headers(options.headers).get('X-Muon-Account') })
    expect(JSON.parse(String(save.body))).toMatchObject({ credential: { id: 'added' }, name: expect.any(String) })
    expect(fetch).toHaveBeenCalledWith('/v1/handoff', expect.objectContaining({
      headers: expect.objectContaining({ Authorization: 'Bearer ' + (continuation ? 'next' : bearer) })
    }))
    expect(state.seen).not.toContain('POST /v1/me/passkey-prompt')
    expect(getPendingSession()).toBeNull()
  } finally { page.destroy() }
})

it('offers retry or Not now if the browser closes without creating a passkey', async () => {
  const { page, state, button, go } = await passwordPage()
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: { create: async () => null } })
  try {
    await button('Add a passkey').trigger('click')
    await settle()
    expect(page.text()).toContain('No passkey was added.')
    expect(state.seen).not.toContain('POST /v1/me/passkeys')
    expect(go).not.toHaveBeenCalled()
    await button('Not now').trigger('click')
    await vi.waitFor(() => expect(go).toHaveBeenCalledOnce())
  } finally { page.destroy() }
})

it('a retry after a failed handoff only repeats the handoff', async () => {
  let count = 0
  const { page, button, state, go } = await passwordPage({
    reply: async (path, init, state) => path === '/v1/handoff' && count++ === 0
      ? new Response(null, { status: 503 })
      : answer(state, path, init)
  })
  try {
    await button('Not now').trigger('click')
    await vi.waitFor(() => expect(page.find('[role=alert]').exists()).toBe(true))
    await button('Try again').trigger('click')
    await vi.waitFor(() => expect(go).toHaveBeenCalledOnce())
    expect(state.seen.filter(call => call === 'POST /v1/auth/sign-in')).toHaveLength(1)
    expect(count).toBe(2)
  } finally { page.destroy() }
})

it('leaving during setup ignores the result, clears the pending session and does not hand off', async () => {
  const { page, button, state, go } = await passwordPage()
  let release!: () => void
  const create = vi.fn(() => new Promise(resolve => { release = () => resolve(null) }))
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: { create } })
  await button('Add a passkey').trigger('click')
  await settle()
  expect(create).toHaveBeenCalledOnce()
  page.destroy()
  release()
  await settle()
  expect(state.seen).not.toContain('POST /v1/me/passkeys')
  expect(getPendingSession()).toBeNull()
  expect(go).not.toHaveBeenCalled()
})

const skipCases: Array<{ query?: Record<string, string>, available?: boolean }> = [
  { query: { flow: 'step' } },
  { query: { return: '/authorize?client_id=fluidd&max_age=0' } },
  { query: { return: '/authorize?client_id=fluidd&prompt=consent+login' } },
  { query: { client: 'admin', other: '1' } },
  { available: false }
]

it.each(skipCases)('continues without the optional offer for %j', async options => {
  const { page, go } = await passwordPage(options)
  try {
    await vi.waitFor(() => expect(go).toHaveBeenCalledOnce())
    expect(page.find('.fingerprint').exists()).toBe(false)
  } finally { page.destroy() }
})

it.each(['password', 'staff code', 'cancel', 'changed account', 'declined'])('resumes the offer only after requested proof, %s', async mode => {
  const saves: Record<string, unknown>[] = []
  const { page, button, go } = await passwordPage({
    reply: async (path, init, state) => {
      if (path === '/v1/me/passkeys') {
        saves.push(JSON.parse(String(init?.body)))
        if (saves.length === 1 || mode === 'declined') return Response.json({ reauth_required: true }, { status: 403 })
        return Response.json({ id: 'added' })
      }
      if (path === '/v1/me' && saves.length) {
        if (mode === 'changed account') return Response.json({ account: { id: 'other' }, sign_in: { password: true } })
        if (mode === 'staff code') Object.assign(state.signedIn!, { staff: true, twoStep: true })
      }
      return answer(state, path, init)
    }
  })
  const data = new Uint8Array([1, 2]).buffer
  const create = vi.fn().mockResolvedValue({ id: 'added', type: 'public-key', rawId: data, response: { attestationObject: data, clientDataJSON: data } })
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: { create } })
  try {
    await button('Add a passkey').trigger('click')
    if (mode === 'changed account') {
      await settle()
      expect(page.text()).toContain('No passkey was added.')
      expect(page.find('form').exists()).toBe(false)
      expect(saves).toHaveLength(1)
      return
    }
    await vi.waitFor(() => expect(page.find('#acct-reauth-form').exists()).toBe(true))
    expect(go).not.toHaveBeenCalled()
    if (mode === 'cancel') {
      await button('Cancel').trigger('click')
      await settle()
      expect(saves).toHaveLength(1)
      expect(page.find('form').exists()).toBe(false)
      return
    }
    const codeOnly = mode === 'staff code'
    await page.get(codeOnly ? '.code-boxes input' : '#acct-reauth-password').setValue(codeOnly ? '012345' : '•'.repeat(12))
    await page.get('#acct-reauth-form').trigger('submit')
    await settle()
    expect(create).toHaveBeenCalledOnce()
    expect(saves).toHaveLength(2)
    expect(saves[1]).toEqual({ ...saves[0], ...(codeOnly ? { code: '012345' } : { password: '•'.repeat(12) }) })
    if (mode === 'declined') {
      expect(page.text()).toContain('No passkey was added.')
      expect(go).not.toHaveBeenCalled()
    } else await vi.waitFor(() => expect(go).toHaveBeenCalledOnce())
  } finally { page.destroy() }
})

it('asks for the listed proof before the offer creates a passkey, then writes once', async () => {
  const saves: Record<string, unknown>[] = []
  const { page, button, go } = await passwordPage({
    reply: async (path, init, state) => {
      if (path === '/v1/me/passkeys/options') {
        return Response.json({ ceremony_id: 'one', options: { publicKey: { challenge: 'AQ' } }, possible_proofs: ['password'] })
      }
      if (path === '/v1/me/passkeys') {
        saves.push(JSON.parse(String(init?.body)))
        return Response.json({ id: 'added' })
      }
      return answer(state, path, init)
    }
  })
  const data = new Uint8Array([1, 2]).buffer
  const create = vi.fn().mockResolvedValue({ id: 'added', type: 'public-key', rawId: data, response: { attestationObject: data, clientDataJSON: data } })
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: { create } })
  try {
    await button('Add a passkey').trigger('click')
    await vi.waitFor(() => expect(page.find('#acct-reauth-password').exists()).toBe(true))
    expect(create).not.toHaveBeenCalled()
    expect(saves).toEqual([])
    await page.get('#acct-reauth-password').setValue('•'.repeat(12))
    await page.get('#acct-reauth-form').trigger('submit')
    await vi.waitFor(() => expect(go).toHaveBeenCalledOnce())
    expect(create).toHaveBeenCalledOnce()
    expect(saves).toEqual([expect.objectContaining({ ceremony_id: 'one', password: '•'.repeat(12) })])
  } finally { page.destroy() }
})

it('returns to sign-in when an offer handoff has expired', async () => {
  const { page, button, go } = await passwordPage({
    reply: async (path, init, state) => path === '/v1/handoff' ? Response.json({}, { status: 401 }) : answer(state, path, init)
  })
  try {
    await button('Not now').trigger('click')
    await vi.waitFor(() => expect(page.find('#accounts-signin-email').exists()).toBe(true))
    expect(page.text()).toContain('Sign in again to continue.')
    expect(getPendingSession()).toBeNull()
    expect(go).not.toHaveBeenCalled()
  } finally { page.destroy() }
})

it.each([true, false])('uses the pending bearer for an existing passkey after the offer, staff %s', async staff => {
  let saves = 0
  const { page, button, fetch, go } = await passwordPage({
    reply: async (path, init, state) => {
      if (path === '/v1/me/passkeys') {
        if (saves++) return Response.json({ id: 'added' })
        Object.assign(state.signedIn!, { staff, passkeys: [{ id: 'AQ' }] })
        return Response.json({ reauth_required: true }, { status: 403 })
      }
      if (path.endsWith('/reauth/passkey/options')) {
        return Response.json({
          ceremony_id: 'one',
          expires_at: Date.now() / 1000 + 60,
          options: { publicKey: { challenge: 'AQ', allowCredentials: [{ id: 'AQ', type: 'public-key' }] } }
        })
      }
      if (path.endsWith('/reauth/passkey')) return Response.json({ ok: true })
      return answer(state, path, init)
    }
  })
  vi.stubGlobal('PublicKeyCredential', class {})
  const rawId = new Uint8Array([1]).buffer
  const create = vi.fn().mockResolvedValue({ rawId, response: { clientDataJSON: rawId, attestationObject: rawId } })
  const get = vi.fn().mockResolvedValue({ id: 'AQ', rawId, response: { clientDataJSON: rawId, signature: rawId } })
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: { create, get } })
  try {
    const { token, account } = getPendingSession()!
    await button('Add a passkey').trigger('click')
    await vi.waitFor(() => expect(page.find('[data-tid="reauth-phone"]').exists()).toBe(true))
    expect(page.find('[data-tid="reauth-password"]').exists()).toBe(!staff)
    await page.get('[data-tid="reauth-phone"]').trigger('click')
    await vi.waitFor(() => expect(go).toHaveBeenCalledOnce())
    const proof = fetch.mock.calls.filter(([path]) => path.includes('/reauth/'))
    expect(proof).toHaveLength(2)
    for (const [, init] of proof) {
      expect(init!.headers).toMatchObject({
        Authorization: 'Bearer ' + token, 'X-Muon-Account': account.id
      })
    }
    expect(create).toHaveBeenCalledOnce()
    expect(saves).toBe(2)
  } finally { page.destroy() }
})

it('points to the administrator when the server refuses staff enrollment without any available proof', async () => {
  const { page, button, go } = await passwordPage({
    reply: async (path, init, state) => {
      if (path === '/v1/me/passkeys') {
        state.signedIn!.staff = true
        return Response.json({ error: 'HTTP 403' }, { status: 403 })
      }
      return answer(state, path, init)
    }
  })
  const rawId = new Uint8Array([1]).buffer
  const create = vi.fn().mockResolvedValue({ rawId, response: { clientDataJSON: rawId, attestationObject: rawId } })
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: { create } })
  try {
    await button('Add a passkey').trigger('click')
    await vi.waitFor(() => expect(page.text()).toContain('No passkey was added.'))
    expect(page.text()).toContain('administrator')
    expect(page.text()).toContain('That didn\'t work, and the server gave no reason. Try again in a few minutes.')
    expect(page.text()).not.toContain('403')
    expect(page.find('form').exists()).toBe(false)
    expect(go).not.toHaveBeenCalled()
  } finally { page.destroy() }
})

function browserKey () {
  const data = new Uint8Array([1, 2]).buffer
  const create = vi.fn().mockResolvedValue({ id: 'added', type: 'public-key', rawId: data, response: { attestationObject: data, clientDataJSON: data } })
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: { create } })
}

it('names the shown account on the write, and says so where another is signed in', async () => {
  const saves: Record<string, unknown>[] = []
  const { page, button, go } = await passwordPage({
    reply: async (path, init, state) => {
      if (path === '/v1/me/passkeys') {
        saves.push(JSON.parse(String(init?.body)))
        return Response.json({ code: 'account_changed', error: 'another account' }, { status: 409 })
      }
      return answer(state, path, init)
    }
  })
  browserKey()
  try {
    const { id } = getPendingSession()!.account
    await button('Add a passkey').trigger('click')
    await vi.waitFor(() => expect(page.text()).toContain('signed in with another account now'))
    expect(saves).toEqual([expect.objectContaining({ account_id: id })])
    expect(page.text()).not.toContain('No passkey was added.')
    expect(localStorage.getItem('muon.accounts.passkey.' + id)).toBeNull()
    expect(go).not.toHaveBeenCalled()
  } finally { page.destroy() }
})

it.each([true, false])('keeps the page for staff until they have read when the passkey counts, app %s', async app => {
  const { page, button, go } = await passwordPage({
    reply: async (path, init, state) => {
      if (path === '/v1/me/passkeys') {
        Object.assign(state.signedIn!, { staff: true, twoStep: app })
        return Response.json({ id: 'added' })
      }
      if (path === '/v1/me') Object.assign(state.signedIn!, { staff: true, twoStep: app })
      return answer(state, path, init)
    }
  })
  browserKey()
  try {
    await button('Add a passkey').trigger('click')
    await vi.waitFor(() => expect(page.text()).toContain('The new passkey counts from your next sign-in.'))
    expect(go).not.toHaveBeenCalled()
    const link = page.find('a[href="/account/security"]')
    expect(link.exists()).toBe(!app)
    if (!app) expect(link.text()).toContain('Set up an authenticator app too')
    await button('Continue').trigger('click')
    await vi.waitFor(() => expect(go).toHaveBeenCalledOnce())
  } finally { page.destroy() }
})

it('shows the server’s words for the first refusal and for every later one', async () => {
  let saves = 0
  const { page, button } = await passwordPage({
    reply: async (path, init, state) => {
      if (path === '/v1/me/passkeys') {
        return Response.json({ error: saves++ ? 'that password was not right' : 'confirm it is you', reauth_required: true }, { status: 403 })
      }
      return answer(state, path, init)
    }
  })
  browserKey()
  try {
    await button('Add a passkey').trigger('click')
    await vi.waitFor(() => expect(page.find('#acct-reauth-password').exists()).toBe(true))
    expect(page.text()).toContain('confirm it is you')
    await page.get('#acct-reauth-password').setValue('•'.repeat(12))
    await page.get('#acct-reauth-form').trigger('submit')
    await vi.waitFor(() => expect(page.text()).toContain('that password was not right'))
    expect(saves).toBe(2)
  } finally { page.destroy() }
})

it('opens the dialog from the server’s list alone, without the account’s sign-in methods', async () => {
  const { page, button } = await passwordPage({
    reply: async (path, init, state) => {
      if (path === '/v1/me/passkeys/options') {
        return Response.json({ ceremony_id: 'one', options: { publicKey: { challenge: 'AQ' } }, possible_proofs: ['password'] })
      }
      if (path === '/v1/me') {
        const body = await (await answer(state, path, init)).json()
        delete body.sign_in
        return Response.json(body)
      }
      return answer(state, path, init)
    }
  })
  browserKey()
  try {
    await button('Add a passkey').trigger('click')
    await vi.waitFor(() => expect(page.find('#acct-reauth-password').exists()).toBe(true))
  } finally { page.destroy() }
})

it('shows no title or status as a reason where the refusal has no detail', async () => {
  const { page, button } = await passwordPage({
    reply: async (path, init, state) => path === '/v1/me/passkeys'
      ? new Response(JSON.stringify({ status: 403, code: 'refused', title: 'Forbidden' }), { status: 403, headers: { 'Content-Type': 'application/problem+json' } })
      : answer(state, path, init)
  })
  browserKey()
  try {
    await button('Add a passkey').trigger('click')
    await vi.waitFor(() => expect(page.text()).toContain('the server gave no reason'))
    expect(page.text()).not.toContain('Forbidden')
  } finally { page.destroy() }
})

it('goes on signing in where the look at the account never answers after the save', async () => {
  let saved = false
  let pressed = false
  const { page, button, go } = await passwordPage({
    reply: async (path, init, state) => {
      if (path === '/v1/me/passkeys') {
        saved = true
        return Response.json({ id: 'added' })
      }
      // The sign-in itself looks too; only the offer's look hangs.
      if (path === '/v1/me' && pressed) return new Promise<Response>(() => {})
      return answer(state, path, init)
    }
  })
  browserKey()
  try {
    pressed = true
    await button('Add a passkey').trigger('click')
    await vi.waitFor(() => expect(go).toHaveBeenCalledOnce(), { timeout: 8000 })
    expect(saved).toBe(true)
    expect(page.text()).not.toContain('next sign-in')
  } finally { page.destroy() }
}, 20000)
