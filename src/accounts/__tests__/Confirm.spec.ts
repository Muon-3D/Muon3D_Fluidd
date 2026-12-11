import { RouterLinkStub, shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { VueConstructor } from 'vue'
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
  response: Response,
  query: Record<string, string> = { client: 'admin', return: continuation },
  component: VueConstructor = Confirm
) {
  const fetch = vi.fn().mockResolvedValue(response)
  const replace = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('fetch', fetch)
  const wrapper = shallowMount(component, {
    mocks: { $route: { query }, $router: { replace } },
    stubs: { AuthLayout: { template: '<div><slot /></div>' }, RouterLink: RouterLinkStub }
  })
  await new Promise(resolve => setTimeout(resolve, 0))
  return { wrapper, replace, fetch }
}

afterEach(() => vi.unstubAllGlobals())

describe('staff confirmation', () => {
  it('preserves the client and continuation for sign-in when there is no session', async () => {
    const { wrapper, replace, fetch } = await open(problem(401, 'no_session'))
    expect(replace).toHaveBeenCalledWith({
      path: '/signin',
      query: { client: 'admin', return: continuation }
    })
    expect(fetch).toHaveBeenCalledWith('/v1/auth/confirm-context?client=admin', expect.objectContaining({
      credentials: 'same-origin',
      headers: { Accept: 'application/json, application/problem+json' }
    }))
    wrapper.destroy()
  })

  it('offers a fresh staff session a named continuation', async () => {
    const { wrapper } = await open(Response.json(context))
    expect(wrapper.find('h1').text()).toBe('Continue to Admin')
    expect(wrapper.text()).toContain('Test Person (person@example.test)')
    expect(wrapper.text()).toContain('Use another account')
    wrapper.destroy()
  })

  it('prompts a password session to confirm with a passkey', async () => {
    const { wrapper } = await open(Response.json({ ...context, passkey_fresh: false }))
    expect(wrapper.find('h1').text()).toBe('Confirm with your passkey')
    expect(wrapper.find('authbutton-stub').exists()).toBe(true)
    wrapper.destroy()
  })

  it('links to Security when there is no passkey', async () => {
    const { wrapper } = await open(Response.json({ ...context, passkey_fresh: false, has_passkey: false }))
    expect(wrapper.text()).toContain('Add a passkey to your account first')
    expect(wrapper.findComponent(RouterLinkStub).props('to')).toBe('/account/security')
    expect(wrapper.find('authbutton-stub').exists()).toBe(false)
    wrapper.destroy()
  })

  it('sends a non-staff account to the staff-only page', async () => {
    const { wrapper, replace } = await open(Response.json({ ...context, staff: false }))
    expect(replace).toHaveBeenCalledWith({ path: '/staff-only', query: { from: 'admin' } })
    wrapper.destroy()
  })

  it('requires a new passkey sign-in on a stale-passkey callback', async () => {
    const { wrapper } = await open(Response.json(context), { client: 'admin', error: 'stale_passkey' })
    expect(wrapper.find('h1').text()).toBe('Your passkey sign-in is too old')
    expect(wrapper.find('authbutton-stub').exists()).toBe(true)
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
