import { afterEach, expect, it, vi } from 'vitest'
import { AccountsFake } from '../../../e2e/fakes/accounts'
import { answer, remembered, settle, signInPage } from './sign-in-fixture'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('offers at most four different remembered accounts, with the last one marked and no handles in the page', async () => {
  const state = new AccountsFake()
  state.known = [remembered(1), remembered(1), remembered(2), remembered(3), remembered(4), remembered(5)]
  const { page, button } = await signInPage(state)
  try {
    expect(page.get('h1').text()).toBe('Welcome back')
    expect(page.text()).toContain('Choose an account to continue to Muon3D Control')
    const rows = page.findAll('.known-choice')
    expect(rows.length).toBe(4)
    expect(rows.at(0).text()).toContain('Account 1')
    expect(rows.at(0).text()).toContain(state.known[0].email)
    expect(rows.at(0).text()).toContain('Password')
    expect(page.findAll('.last-used-badge').length).toBe(1)
    expect(page.find('form').exists()).toBe(false)
    expect(page.html()).not.toContain(state.known[0].handle)
    expect(JSON.stringify(history.state)).not.toContain(state.known[0].email)
    expect(page.text()).not.toContain('Account 5')
    expect(button('Sign in with a passkey').exists()).toBe(true)
    await button('Use another account').trigger('click')
    expect(page.get('h1').text()).toBe('Sign in')
    expect(page.get<HTMLInputElement>('#accounts-signin-email').element.value).toBe('')
    expect(page.get('.auth-small').text().replace(/\s+/g, ' ')).toBe('New here? Create account')
    const link = page.get('.auth-small a')
    expect(link.text()).toBe('Create account')
    expect(link.element.compareDocumentPosition(button('Continue').element)).toBe(Node.DOCUMENT_POSITION_PRECEDING)
  } finally { page.destroy() }
})

it('selecting a remembered password goes straight to that account without signing it in', async () => {
  const state = new AccountsFake()
  state.known = [remembered(1), remembered(2)]
  const { page } = await signInPage(state)
  try {
    await page.findAll('.known-choice').at(1).trigger('click')
    expect(page.get('h1').text()).toBe('Enter your password')
    expect(page.get('.account-chip__email').text()).toBe(state.known[1].email)
    expect(page.get<HTMLInputElement>('input[autocomplete=current-password]').element.value).toBe('')
    expect(state.seen.some(item => item.startsWith('POST'))).toBe(false)
    expect(JSON.stringify(history.state)).not.toContain(state.known[1].email)
  } finally { page.destroy() }
})

it('starts only an enabled provider with the checked return and no email hint', async () => {
  const state = new AccountsFake()
  state.known = [remembered(1, { last_method: 'google', has_password: false })]
  const target = '/authorize?client_id=fluidd&state=fixture'
  const { page, go } = await signInPage(state, { return: target })
  try {
    expect(page.get('.known-choice').text()).toContain('Google')
    await page.get('.known-choice').trigger('click')
    expect(go).toHaveBeenCalledTimes(1)
    const url = new URL(go.mock.calls[0][0], window.location.origin)
    expect(url.pathname).toBe('/oauth/google/start')
    expect(url.searchParams.get('return')).toBe(target)
    expect(url.searchParams.has('login_hint')).toBe(false)
    expect(decodeURIComponent(url.search)).not.toContain(state.known[0].email)
  } finally { page.destroy() }
})

it('leaves disabled provider choices on the regular sign-in page', async () => {
  const state = new AccountsFake()
  state.known = [remembered(1, { last_method: 'github', has_password: false })]
  const { page, go } = await signInPage(state)
  try {
    await page.get('.known-choice').trigger('click')
    expect(go).not.toHaveBeenCalled()
    expect(page.get<HTMLInputElement>('#accounts-signin-email').element.value).toBe(state.known[0].email)
  } finally { page.destroy() }
})

it('removes only the selected account after acknowledgement and returns to sign-in after the last one', async () => {
  const state = new AccountsFake()
  state.known = [remembered(1, { handle: 'choice/+?#%' }), remembered(2)]
  const { page, button, fetch } = await signInPage(state)
  try {
    const open = () => page.get('[aria-haspopup=menu]').trigger('click')
    await open()
    await page.get('[role=menu]').trigger('keydown.esc')
    expect(page.find('[role=menu]').exists()).toBe(false)
    await open()
    await button('Remove from this device').trigger('click')
    await settle()
    expect(fetch).toHaveBeenCalledWith('/v1/auth/known/choice%2F%2B%3F%23%25', expect.objectContaining({
      method: 'DELETE', body: undefined
    }))
    expect(page.findAll('.known-choice').length).toBe(1)
    expect(page.text()).not.toContain(remembered(1).email)
    expect(state.known).toEqual([remembered(2)])
    await open()
    await button('Remove from this device').trigger('click')
    await settle()
    expect(page.get('h1').text()).toBe('Sign in')
    expect(state.known).toEqual([])
  } finally { page.destroy() }
})

it('keeps the row and explains a refused removal', async () => {
  const state = new AccountsFake()
  state.known = [remembered(1)]
  const { page, button } = await signInPage(state, {}, async (path, init) => init?.method === 'DELETE'
    ? new Response(null, { status: 403 })
    : answer(state, path, init))
  try {
    await page.get('[aria-haspopup=menu]').trigger('click')
    await button('Remove from this device').trigger('click')
    await settle()
    expect(page.get('[role=alert]').text()).toContain("We couldn't remove this account")
    expect(page.get('.known-choice').text()).toContain(state.known[0].email)
  } finally { page.destroy() }
})

it.each([
  [{ client: 'admin', other: '1', switch: '1' }, 'Welcome back'],
  [{ client: 'admin', other: '1' }, 'Sign in to Admin'],
  [{ reset: '1' }, 'Reset your password'],
  [{ error: 'handoff_expired' }, 'Sign in']
] as const)('keeps the right entry point for %j', async (query, title) => {
  const state = new AccountsFake()
  state.known = [remembered(1)]
  const { page } = await signInPage(state, query)
  try { expect(page.get('h1').text()).toBe(title) } finally { page.destroy() }
})

it('the fake describes the account from the current request even when the browser session has changed', () => {
  const state = new AccountsFake()
  state.consoleAuth = true
  state.bearerAccount = {
    ...remembered(1), verified: true, twoStep: true, password: '', passkeys: []
  }
  return expect(answer(state, '/v1/me').json()).resolves.toMatchObject({ sign_in: { password: false, two_step: true, passkeys: 0 } })
})

it('forgets a handle idempotently and never interprets a collection body as a removal', () => {
  const state = new AccountsFake()
  state.known = [remembered(1)]
  const handle = state.known[0].handle
  expect(answer(state, '/v1/auth/known', { method: 'DELETE', body: JSON.stringify({ handle }) }).ok).toBe(false)
  expect(state.known).toHaveLength(1)
  const remove = () => answer(state, '/v1/auth/known/' + handle, { method: 'DELETE' }).status
  expect(remove()).toBe(204)
  expect(remove()).toBe(204)
  expect(state.known).toHaveLength(0)
})

it('ignores path segments that do not identify a remembered account', async () => {
  const state = new AccountsFake()
  state.known = [remembered(1, { handle: '.' }), remembered(2, { handle: '..' }), remembered(3)]
  const { page } = await signInPage(state)
  try {
    expect(page.findAll('.known-choice')).toHaveLength(1)
    expect(page.get('.known-choice').text()).toContain(state.known[2].email)
  } finally { page.destroy() }
})
