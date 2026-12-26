import { RouterLinkStub, shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Confirm from '../views/Confirm.vue'
import StaffOnly from '../views/StaffOnly.vue'
import { getClient } from '../services/clients'
import { confirmReturn, safeReturn } from '../services/return'
import AButton from '../ui/AButton.vue'

const continuation = '/authorize?client_id=admin&state=test'
const context = {
  client: { id: 'admin', label: 'Admin', home_uri: 'https://admin.muon3d.com/' },
  account: { display_name: 'Test Person', email: 'person@example.test', initial: 'T' },
  signed_in: { method: 'passkey', at: '2026-12-11T12:00:00Z' },
  last_passkey_at: '2026-12-11T12:00:00Z',
  staff: true,
  passkey_fresh: true,
  has_passkey: true
}

function problem (status: number, code: string) {
  return new Response(JSON.stringify({ status, code }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' }
  })
}

async function open (
  response: Response | Response[],
  query: Record<string, string> = { client: 'admin', return: continuation },
  component: typeof Confirm | typeof StaffOnly = Confirm
) {
  const fetch = vi.fn()
  for (const one of [response].flat()) fetch.mockResolvedValueOnce(one)
  const replace = vi.fn().mockResolvedValue(undefined)
  const push = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('fetch', fetch)
  const wrapper = shallowMount(component, {
    mocks: { $route: { query }, $router: { replace, push } },
    stubs: { AuthLayout: { template: '<div><slot /></div>' }, RouterLink: RouterLinkStub }
  })
  await new Promise(resolve => setTimeout(resolve, 0))
  return { wrapper, replace, push, fetch }
}

afterEach(() => { vi.unstubAllGlobals() })

describe('staff confirmation', () => {
  it.each([['admin', 'Admin'], ['fleet', 'Fleet'], ['observe', 'Observability']])('signs staff in to %s on this very page, passkey first', async (client, label) => {
    const target = `/authorize?client_id=${client}&state=test`
    const { wrapper, replace, fetch } = await open(problem(401, 'no_session'), { client, return: target })
    expect(wrapper.find('h1').text()).toBe(`Sign in to ${label}`)
    expect(wrapper.find('authbutton-stub').text()).toBe('Use your passkey')
    expect(wrapper.findComponent(RouterLinkStub).text()).toBe('Other ways to sign in')
    expect(wrapper.findComponent(RouterLinkStub).props('to')).toEqual({ path: '/signin', query: { client, return: target, other: '1' } })
    expect(wrapper.text()).not.toMatch(/Create an account|Google/)
    expect(replace).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledWith(`/v1/auth/confirm-context?client=${client}`, expect.objectContaining({
      credentials: 'same-origin',
      headers: { Accept: 'application/json, application/problem+json' }
    }))
    wrapper.destroy()
  })

  it('sends everybody else who is signed out to the ordinary sign-in', async () => {
    const target = '/authorize?client_id=slicer&state=test'
    const { wrapper, replace } = await open(problem(401, 'no_session'), { client: 'slicer', return: target })
    expect(replace).toHaveBeenCalledWith({ path: '/signin', query: { client: 'slicer', return: target } })
    wrapper.destroy()
  })

  it('a passkey that this page calls fresh can be too old for the site: a waiting sign-in always gets a new one', async () => {
    const { wrapper } = await open(Response.json(context))
    expect(wrapper.find('h1').text()).toBe("Confirm it's you to open Admin")
    expect(wrapper.find('authbutton-stub').text()).toBe('Use your passkey')
    wrapper.destroy()
  })

  it('without a waiting sign-in a fresh session goes on to the site', async () => {
    const { wrapper } = await open(Response.json(context), { client: 'admin' })
    expect(wrapper.find('h1').text()).toBe('Continue to Admin')
    expect(wrapper.text()).toContain('Test Person (person@example.test)')
    expect(wrapper.findComponent(AButton).props('href')).toBe('https://admin.muon3d.com/')
    wrapper.destroy()
  })

  it('asks a password session for the passkey, with the name and the address below', async () => {
    const { wrapper } = await open(Response.json({ ...context, passkey_fresh: false }))
    expect(wrapper.find('h1').text()).toBe("Confirm it's you to open Admin")
    expect(wrapper.find('h1 + p').text()).toBe('Test Person (person@example.test)')
    expect(wrapper.find('authbutton-stub').text()).toBe('Use your passkey')
    wrapper.destroy()
  })

  it('"Not you?" turns this page into the sign-in for somebody else', async () => {
    const { wrapper } = await open(Response.json({ ...context, passkey_fresh: false }))
    const buttons = wrapper.findAll('authbutton-stub')
    expect(buttons.at(1).text()).toBe('Not you? Use another account')
    buttons.at(1).vm.$emit('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('h1').text()).toBe('Sign in to Admin')
    expect(wrapper.text()).not.toContain('Test Person')
    wrapper.destroy()
  })

  it('"Not you?" for a staff site that this page has no name for leads to the ordinary sign-in', async () => {
    const client = { id: 'newsite', label: 'New site', home_uri: 'https://new.muon3d.com/' }
    const query = { client: 'newsite', return: '/authorize?client_id=newsite&state=test' }
    const { wrapper, push } = await open(Response.json({ ...context, client, passkey_fresh: false }), query)
    expect(wrapper.find('h1').text()).toBe("Confirm it's you to open New site")
    wrapper.findAll('authbutton-stub').at(1).vm.$emit('click')
    expect(push).toHaveBeenCalledWith({ path: '/signin', query })
    wrapper.destroy()
  })

  describe('a staff session that ended', () => {
    it.each([
      ['idle', 'You were away for 15 minutes.'],
      ['limit', 'A staff session lasts 60 minutes.'],
      ['signed_out', 'You were signed out.']
    ])('says why (%s), signed in or not', async (ended, why) => {
      for (const answer of [Response.json({ ...context, passkey_fresh: true }), problem(401, 'no_session')]) {
        const { wrapper } = await open(answer, { client: 'admin', ended })
        expect(wrapper.find('h1').text()).toBe('Your staff session ended')
        expect(wrapper.text()).toContain(why)
        expect(wrapper.find('authbutton-stub').text()).toBe('Confirm with passkey')
        wrapper.destroy()
      }
    })

    it('takes no words from the address', async () => {
      const { wrapper } = await open(Response.json({ ...context, passkey_fresh: false }), { client: 'admin', ended: 'Call this number' })
      expect(wrapper.find('h1').text()).toBe("Confirm it's you to open Admin")
      expect(wrapper.text()).not.toContain('Call')
      wrapper.destroy()
    })

    it.each([
      ['https://admin.muon3d.com/', true],
      ['javascript:alert(1)', false]
    ])('after the passkey the page opens the site that the console names (%s)', async (home, opens) => {
      const goTo = vi.fn()
      vi.stubGlobal('location', { ...window.location, hostname: 'localhost', origin: 'http://localhost', replace: goTo })
      const { wrapper } = await open(Response.json({ ...context, client: { ...context.client, home_uri: home } }), { client: 'admin', confirmed: '1' })
      expect(goTo.mock.calls).toEqual(opens ? [[home]] : [])
      wrapper.destroy()
    })
  })

  describe('sent here by a press in the app (KAN-13150)', () => {
    /** A browser that knows passkeys, and a staff page that is open in it. */
    const asked = (seen: { focused?: boolean, answer?: () => Promise<never>, query?: Record<string, string>, over?: object } = {}) => {
      const get = vi.fn(seen.answer ?? (() => new Promise<never>(() => undefined)))
      vi.stubGlobal('PublicKeyCredential', function () { /* the browser knows passkeys */ })
      Object.defineProperty(navigator, 'credentials', { configurable: true, value: { get } })
      vi.spyOn(document, 'hasFocus').mockReturnValue(seen.focused ?? true)
      const answers = [
        Response.json({ ...context, passkey_fresh: false, ...seen.over }),
        Response.json({ ceremony_id: 'cer_1', options: { publicKey: { challenge: 'Y2g' } } })
      ]
      return { get, page: open(answers, seen.query) }
    }
    const settle = () => new Promise(resolve => setTimeout(resolve, 0))

    afterEach(() => {
      vi.restoreAllMocks()
      sessionStorage.clear()
      Reflect.deleteProperty(navigator, 'credentials')
    })

    it('opens the passkey sheet at once, with no second press', async () => {
      const { get, page } = asked()
      const { wrapper, fetch } = await page
      await settle()
      expect(get).toHaveBeenCalledTimes(1)
      expect(fetch).toHaveBeenLastCalledWith('/v1/auth/passkey/options', expect.objectContaining({ body: '{"purpose":"staff_session"}' }))
      wrapper.destroy()
      // Leaving the page closes the sheet, so the next page can open its own.
      expect((get.mock.calls as unknown as [CredentialRequestOptions][])[0][0].signal?.aborted).toBe(true)
    })

    it.each([
      ['signed out', problem(401, 'no_session'), { client: 'fleet', return: '/authorize?client_id=fleet&state=test' }],
      ['signed in', Response.json({ ...context, passkey_fresh: false }), { client: 'admin' }],
      ['after a session that ended', Response.json({ ...context, passkey_fresh: false }), { client: 'observe', ended: 'idle' }]
    ])('the request for the passkey says that it is for a staff session (%s)', async (_when, session, query) => {
      asked()
      const options = Response.json({ ceremony_id: 'cer_1', options: { publicKey: { challenge: 'Y2g' } } })
      const { wrapper, fetch } = await open([session, options], query)
      wrapper.find('authbutton-stub').vm.$emit('click')
      await settle()
      expect(fetch).toHaveBeenLastCalledWith('/v1/auth/passkey/options', expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
        body: '{"purpose":"staff_session"}'
      }))
      wrapper.destroy()
    })

    it('leaves the button, and no error, when the browser wants a press on this page or the person closes the sheet', async () => {
      const { page } = asked({ answer: () => Promise.reject(new DOMException('no', 'NotAllowedError')) })
      const { wrapper } = await page
      await settle()
      const button = wrapper.find('authbutton-stub')
      expect(button.exists()).toBe(true)
      expect(button.attributes('disabled')).toBeUndefined()
      expect(wrapper.find('inlinealert-stub').exists()).toBe(false)
      wrapper.destroy()
    })

    it('opens by itself once a minute in a tab: sent back at once, the person gets the button', async () => {
      const refused = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
      const first = asked({ answer: refused })
      const before = await first.page
      await settle()
      before.wrapper.destroy()
      expect(first.get).toHaveBeenCalledTimes(1)
      const second = asked({ answer: refused })
      const { wrapper } = await second.page
      await settle()
      expect(second.get).not.toHaveBeenCalled()
      expect(wrapper.find('authbutton-stub').attributes('disabled')).toBeUndefined()
      wrapper.destroy()
      const now = Date.now()
      vi.spyOn(Date, 'now').mockReturnValue(now + 61_000)
      const later = asked({ answer: refused })
      const after = await later.page
      await settle()
      after.wrapper.destroy()
      expect(later.get).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['in a tab nobody is looking at', { focused: false }],
      ['without a request to go back to', { query: { client: 'admin' } }],
      ['when a staff session ended', { query: { client: 'admin', ended: 'idle' } }],
      ['when a link adds a sign-in to an ended session', { query: { client: 'admin', return: continuation, ended: 'idle' } }],
      ['when a link adds a sign-in to a finished one', { query: { client: 'admin', return: continuation, confirmed: '1' } }],
      ['after a refused passkey', { query: { client: 'admin', return: continuation, error: 'stale_passkey' } }],
      ['for an account that is not staff', { over: { staff: false } }],
      ['for an account without a passkey', { over: { has_passkey: false } }],
      ['when the passkey is fresh', { over: { passkey_fresh: true } }]
    ])('opens nothing %s', async (_when, seen) => {
      const { get, page } = asked(seen)
      const { wrapper } = await page
      await settle()
      expect(get).not.toHaveBeenCalled()
      wrapper.destroy()
    })
  })

  it('links to Security when there is no passkey', async () => {
    const { wrapper } = await open(Response.json({ ...context, passkey_fresh: false, has_passkey: false }))
    expect(wrapper.text()).toContain('Add a passkey to your account first')
    expect(wrapper.findComponent(RouterLinkStub).props('to')).toBe('/account/security')
    expect(wrapper.text()).not.toContain('Use your passkey')
    wrapper.destroy()
  })

  it('sends a non-staff account to the staff-only page', async () => {
    const { wrapper, replace } = await open(Response.json({ ...context, staff: false }))
    expect(replace).toHaveBeenCalledWith({ path: '/staff-only', query: { from: 'admin' } })
    wrapper.destroy()
  })

  it('requires a new passkey sign-in on a stale-passkey callback', async () => {
    const { wrapper } = await open(Response.json(context), { client: 'admin', error: 'stale_passkey' })
    expect(wrapper.find('h1').text()).toBe("Confirm it's you to open Admin")
    expect(wrapper.text()).toContain('Your last passkey sign-in was too long ago.')
    expect(wrapper.find('authbutton-stub').text()).toBe('Use your passkey')
    wrapper.destroy()
  })

  it('links a state-mismatch callback to the app home supplied by the console', async () => {
    const home = 'https://admin.muon3d.com/start'
    const { wrapper } = await open(Response.json({ ...context, client: { ...context.client, home_uri: home } }), {
      client: 'admin', error: 'login_state_mismatch'
    })
    expect(wrapper.find('h1').text()).toBe("Sign-in didn't finish")
    expect(wrapper.findComponent(AButton).props('href')).toBe(home)
    wrapper.destroy()
  })

  it('uses the Admin home if a state-mismatch callback has no session', async () => {
    const { wrapper, replace } = await open(problem(401, 'no_session'), { client: 'admin', error: 'login_state_mismatch' })
    expect(wrapper.findComponent(AButton).props('href')).toBe('https://admin.muon3d.com/')
    expect(replace).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('explains an unknown client', async () => {
    const { wrapper } = await open(problem(400, 'unknown_client'))
    expect(wrapper.find('h1').text()).toBe("That link isn't complete")
    wrapper.destroy()
  })

  it('asks the person to wait when rate limited', async () => {
    const { wrapper } = await open(problem(429, 'rate_limited'))
    expect(wrapper.text()).toContain('Wait a moment')
    wrapper.destroy()
  })

  it('greets the signed-in person on the staff-only page', async () => {
    const { wrapper } = await open(Response.json({ ...context, staff: false }), { from: 'admin' }, StaffOnly)
    expect(wrapper.find('h1').text()).toBe('This area is for Muon3D staff')
    expect(wrapper.text()).toContain('Test Person')
    expect(wrapper.findAllComponents(RouterLinkStub).wrappers.map(link => link.props('to'))).toEqual(['/account', '/signin'])
    wrapper.destroy()
  })
})

describe('confirmation return', () => {
  it('keeps the authorize path for the matching client', () => {
    expect(confirmReturn({ client: 'admin', return: continuation })).toBe(continuation)
  })

  it('keeps the Admin continuation when the public client lookup omits staff clients', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() => Promise.resolve(problem(404, 'not_found'))))
    expect(safeReturn(continuation, (await getClient('admin'))?.id ?? null)).toBe(continuation)
    expect(await getClient('unknown')).toBeNull()
  })

  it.each([
    '/authorize?client_id=other',
    'https://accounts.muon3d.com/authorize?client_id=admin',
    '//accounts.muon3d.com/authorize?client_id=admin',
    '/authorize?client_id=admin&state=\\',
    '/account/security'
  ])('rejects %s', target => {
    expect(confirmReturn({ client: 'admin', return: target })).toBeNull()
  })
})
