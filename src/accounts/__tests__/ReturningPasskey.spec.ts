import { afterEach, expect, it, vi } from 'vitest'
import { AccountsFake } from '../../../e2e/fakes/accounts'
import { clearPendingSession } from '../services/session'
import { answer, remembered, settle, signInPage } from './sign-in-fixture'

const pending = () => new Promise<Credential | null>(() => {})
const row = remembered(1, { last_method: 'passkey', has_passkey: true })

function setup (get = vi.fn<[], Promise<Credential | null>>(pending)) {
  const state = new AccountsFake()
  state.known = [row, remembered(2)]
  state.accounts = [{
    ...row,
    password: '',
    verified: true,
    twoStep: false,
    passkeys: [{ name: 'Browser', id: 'AQI', created_at: 0 }]
  }]
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: { get } })
  return { state, get }
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'credentials')
  vi.unstubAllGlobals()
  clearPendingSession()
})

it('starts ordinary passkey sign-in on selection and renders the waiting page during the browser prompt', async () => {
  const { state, get } = setup()
  const { page, fetch, button } = await signInPage(state)
  try {
    expect(get).not.toHaveBeenCalled()
    await page.get('.known-choice').trigger('click')
    await settle()
    expect(page.get('h1').text()).toBe('Waiting for your passkey…')
    expect(page.get('artpanel-stub').attributes('step')).toBe('passkey')
    expect(page.get('.account-chip__email').text()).toBe(row.email)
    expect(page.find('input').exists()).toBe(false)
    expect(button('Cancel').exists()).toBe(true)
    expect(button('Use password instead').exists()).toBe(true)
    expect(fetch).toHaveBeenCalledWith('/v1/auth/passkey/options', expect.objectContaining({
      method: 'POST', body: undefined
    }))
    expect(get).toHaveBeenCalledTimes(1)
    const request = (get.mock.calls as unknown as [CredentialRequestOptions][])[0][0]
    expect(request.publicKey?.allowCredentials).toEqual([])
    page.destroy()
    expect(request.signal?.aborted).toBe(true)
  } finally { if (page.exists()) page.destroy() }
})

it.each([
  ['Cancel', 'Welcome back'],
  ['Use password instead', 'Enter your password']
])('%s closes the prompt and ignores a late answer', async (action, heading) => {
  let finish!: (value: Credential | null) => void
  const get = vi.fn(() => new Promise<Credential | null>(resolve => { finish = resolve }))
  const { state } = setup(get)
  const { page, button } = await signInPage(state)
  try {
    await page.get('.known-choice').trigger('click')
    await settle()
    await button(action).trigger('click')
    await settle()
    const request = (get.mock.calls as unknown as [CredentialRequestOptions][])[0][0]
    expect(request.signal?.aborted).toBe(true)
    finish(null)
    await settle()
    expect(page.get('h1').text()).toBe(heading)
    if (action !== 'Cancel') expect(page.get('.account-chip__email').text()).toBe(row.email)
    expect(state.seen).not.toContain('POST /v1/auth/passkey')
    expect(state.seen).not.toContain('POST /v1/handoff')
  } finally { page.destroy() }
})

it('starts a discoverable request even if the credential list is omitted', async () => {
  const { state, get } = setup()
  const { page, button } = await signInPage(state, {}, async (path, init) => path === '/v1/auth/passkey/options'
    ? Response.json({ ceremony_id: 'test', options: { publicKey: { challenge: 'Y2g' } } })
    : answer(state, path, init))
  try {
    await page.get('.known-choice').trigger('click')
    await settle()
    expect(get).toHaveBeenCalledTimes(1)
    expect(page.find('[role=alert]').exists()).toBe(false)
    await button('Use password instead').trigger('click')
    expect(page.get('h1').text()).toBe('Enter your password')
  } finally { page.destroy() }
})

it('the console options do not distinguish selected handles', async () => {
  const { state } = setup()
  for (const handle of [row.handle, 'unknown']) {
    const reply = answer(state, '/v1/auth/passkey/options', { method: 'POST', body: JSON.stringify({ handle }) })
    expect(await reply.json()).toMatchObject({ options: { publicKey: { allowCredentials: [] } } })
  }
})

it('uses ordinary options when switching staff accounts, and never starts on arrival', async () => {
  const { state, get } = setup()
  const { page, fetch } = await signInPage(state, { client: 'admin', other: '1', switch: '1' })
  try {
    expect(get).not.toHaveBeenCalled()
    await page.get('.known-choice').trigger('click')
    await settle()
    const init = fetch.mock.calls.find(([path]) => path.endsWith('/passkey/options'))![1]!
    expect(init.body).toBeUndefined()
    expect(get).toHaveBeenCalledTimes(1)
  } finally { page.destroy() }
})

function assertion () {
  const data = new Uint8Array([1, 2]).buffer
  return {
    type: 'public-key',
    id: 'AQI',
    rawId: data,
    response: { signature: data, clientDataJSON: data, authenticatorData: data }
  }
}

it.each(['Switch account', 'Continue'])('a different passkey account waits for %s before any handoff', async action => {
  const { state, get } = setup(vi.fn().mockResolvedValue(assertion()))
  state.accounts[0] = { ...state.accounts[0], ...remembered(2) }
  const { page, button, go } = await signInPage(state)
  try {
    Object.defineProperty(page.element, 'getAnimations', { value: () => [] })
    await page.get('.known-choice').trigger('click')
    await settle()
    expect(page.get('h1').text()).toBe('You signed in to a different account')
    expect(page.get('[role=status]').text()).toContain("You're signed in as " + state.known[1].email)
    expect(page.text()).toContain(state.known[0].email)
    expect(state.seen).not.toContain('POST /v1/handoff')
    expect(go).not.toHaveBeenCalled()
    expect(JSON.stringify(history.state)).not.toContain(state.known[1].email)
    await button(action).trigger('click')
    if (action === 'Switch account') {
      await settle()
      expect(state.seen.filter(call => call === 'POST /v1/auth/sign-out')).toHaveLength(1)
      expect(page.get('h1').text()).toBe('Welcome back')
      expect(state.seen).not.toContain('POST /v1/handoff')
      expect(go).not.toHaveBeenCalled()
    } else {
      await vi.waitFor(() => expect(go).toHaveBeenCalledTimes(1))
      expect(state.seen).not.toContain('POST /v1/auth/sign-out')
      expect(state.seen.filter(c => c === 'POST /v1/handoff')).toHaveLength(1)
    }
    expect(get).toHaveBeenCalledTimes(1)
  } finally { page.destroy() }
})

it('finishes through the existing passkey and handoff requests with the checked destination', async () => {
  const { state } = setup(vi.fn().mockResolvedValue(assertion()))
  const target = '/authorize?client_id=fluidd&state=fixture'
  const { page, go } = await signInPage(state, { return: target })
  try {
    Object.defineProperty(page.element, 'getAnimations', { value: () => [] })
    await page.get('.known-choice').trigger('click')
    await vi.waitFor(() => expect(go).toHaveBeenCalledTimes(1))
    expect(new URL(go.mock.calls[0][0], window.location.origin).searchParams.get('next')).toBe(target)
    expect(state.signedInWith).toBe('passkey')
    expect(state.seen).not.toContain('GET /v1/me/passkey-prompt')
    expect(state.seen.filter(call => call.startsWith('POST'))).toEqual([
      'POST /v1/auth/passkey/options', 'POST /v1/auth/passkey', 'POST /v1/handoff'
    ])
  } finally { page.destroy() }
})

it('closing the browser sheet returns the scene to choose and retry keeps the choice without sending a handle', async () => {
  const get = vi.fn(pending).mockRejectedValueOnce(new DOMException('', 'NotAllowedError'))
  const { state } = setup(get)
  const { page, button, fetch } = await signInPage(state)
  try {
    await page.get('.known-choice').trigger('click')
    await settle()
    expect(page.get('h1').text()).toBe('Passkey cancelled')
    expect(page.get('artpanel-stub').attributes('step')).toBe('choose')
    expect(page.get('.account-chip__email').text()).toBe(row.email)
    expect(page.text()).toContain('Nothing was signed in. Try again, or use another way.')
    expect(page.find('[role=alert]').exists()).toBe(false)
    await button('Try again').trigger('click')
    await settle()
    expect(page.get('h1').text()).toBe('Waiting for your passkey…')
    const options = fetch.mock.calls.filter(([path]) => path.endsWith('passkey/options'))
    expect(options.map(([, init]) => init?.body)).toEqual([undefined, undefined])
    expect(get).toHaveBeenCalledTimes(2)
    expect(state.seen).not.toContain('POST /v1/handoff')
  } finally { page.destroy() }
})

it.each(['Use password instead', 'Email me a link', 'Change'])('after cancelling the sheet offers %s without a second credential request', async action => {
  const { state, get } = setup(vi.fn().mockResolvedValue(null))
  const { page, button } = await signInPage(state)
  try {
    await page.get('.known-choice').trigger('click')
    await settle()
    await button(action).trigger('click')
    await settle()
    if (action === 'Use password instead') {
      expect(page.get('h1').text()).toBe('Enter your password')
      expect(page.get('.account-chip__email').text()).toBe(row.email)
    } else if (action === 'Change') {
      expect(page.get('h1').text()).toBe('Welcome back')
    } else {
      expect(page.get('h1').text()).toBe('Check your email')
      expect(state.linkEmail).toBe(row.email)
    }
    expect(get).toHaveBeenCalledTimes(1)
    expect(state.seen).not.toContain('POST /v1/handoff')
  } finally { page.destroy() }
})

it('offers another way after an unscoped cancellation without guessing an account', async () => {
  const { state } = setup(vi.fn().mockRejectedValue(new DOMException('', 'NotAllowedError')))
  state.known = []
  const { page, button } = await signInPage(state)
  try {
    await button('Sign in with a passkey').trigger('click')
    await settle()
    expect(page.get('h1').text()).toBe('Passkey cancelled')
    expect(page.find('.account-chip').exists()).toBe(false)
    expect(page.text()).not.toMatch(/Email me a link|Use password instead/)
    await button('Use another way').trigger('click')
    expect(page.get('h1').text()).toBe('Sign in')
  } finally { page.destroy() }
})

it('uses only the new bearer to switch, and can retry an unfinished sign-out', async () => {
  const { state } = setup(vi.fn().mockResolvedValue(assertion()))
  state.accounts[0] = { ...state.accounts[0], ...remembered(2) }
  let attempts = 0
  const { page, button, fetch } = await signInPage(state, {}, async (path, init) => {
    if (path === '/v1/auth/sign-out') return new Response(null, { status: ++attempts === 1 ? 503 : 401 })
    return answer(state, path, init)
  })
  try {
    await page.get('.known-choice').trigger('click')
    await settle()
    await button('Switch account').trigger('click')
    await settle()
    expect(attempts).toBe(1)
    expect(button('Continue').exists()).toBe(true)
    expect(fetch).toHaveBeenCalledWith('/v1/auth/sign-out', expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer fixture-session', 'X-Muon-Account': expect.stringMatching(/^fixture-account-/) })
    }))
    expect(page.get('h1').text()).toBe('You signed in to a different account')
    await button('Switch account').trigger('click')
    await settle()
    expect(page.get('h1').text()).toBe('Welcome back')
    expect(state.seen).not.toContain('POST /v1/handoff')
  } finally { page.destroy() }
})
