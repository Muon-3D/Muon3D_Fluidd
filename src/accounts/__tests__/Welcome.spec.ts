import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { clearPendingSession, keepPendingSession } from '../services/session'
import Welcome from '../views/Welcome.vue'
import { FIND_PRINTER_URL } from '../services/links'
import { APP_LANDING_URL } from '@/services/suite/app-links'

beforeEach(() => {
  keepPendingSession({ token: 'tok', account: { name: 'Nova Person', email: 'n@example.com' } }, 'password')
})

afterEach(() => {
  vi.unstubAllGlobals()
  clearPendingSession()
})

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

function mountWelcome (query: Record<string, string>) {
  return mount(Welcome as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query }, $router: { push: vi.fn() } },
    stubs: ['ArtPanel']
  })
}

const continueButton = (wrapper: ReturnType<typeof mountWelcome>) =>
  wrapper.findAll('button').wrappers.find(button => /Continue to|Go to your account/.test(button.text()))!

it('enables Continue at once when there is no client', async () => {
  const wrapper = mountWelcome({})
  await flush()
  expect(continueButton(wrapper).attributes('disabled')).toBeUndefined()
  expect(wrapper.text()).toContain('Welcome, Nova')
  wrapper.destroy()
})

it('keeps Continue disabled until the client lookup answers, then names the client', async () => {
  let release!: (response: Response) => void
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { release = resolve })))
  const wrapper = mountWelcome({ client: 'fluidd' })
  await flush()
  expect(continueButton(wrapper).attributes('disabled')).toBeDefined()
  release(new Response(JSON.stringify({ id: 'fluidd', name: 'Muon3D Control', first_party: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
  await flush()
  await flush()
  expect(continueButton(wrapper).attributes('disabled')).toBeUndefined()
  expect(continueButton(wrapper).text()).toContain('Continue to Muon3D Control')
  wrapper.destroy()
})

it('enables Continue after the lookup fails and falls back to the account page', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
  const wrapper = mountWelcome({ client: 'fluidd' })
  await flush()
  await flush()
  expect(continueButton(wrapper).attributes('disabled')).toBeUndefined()
  expect(continueButton(wrapper).text()).toContain('Go to your account')
  wrapper.destroy()
})

it('gives up on a hung lookup after about 8 s and falls back to the account page', async () => {
  vi.useFakeTimers()
  try {
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })))
    const wrapper = mountWelcome({ client: 'fluidd' })
    await vi.advanceTimersByTimeAsync(7000)
    expect(continueButton(wrapper).attributes('disabled')).toBeDefined()
    await vi.advanceTimersByTimeAsync(1500)
    expect(continueButton(wrapper).attributes('disabled')).toBeUndefined()
    expect(continueButton(wrapper).text()).toContain('Go to your account')
    wrapper.destroy()
  } finally {
    vi.useRealTimers()
  }
})

it('treats an unregistered client as no client', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ type: 'x', title: 'Not found', status: 404, code: 'not_found' }), { status: 404, headers: { 'Content-Type': 'application/problem+json' } })))
  const wrapper = mountWelcome({ client: 'nobody', return: 'https://evil.example/steal' })
  await flush()
  await flush()
  expect(continueButton(wrapper).attributes('disabled')).toBeUndefined()
  expect(continueButton(wrapper).text()).toContain('Go to your account')
  wrapper.destroy()
})

it('confirms sign-in and keeps all three next steps separate from the original handoff', async () => {
  const wrapper = mountWelcome({})
  try {
    await vi.dynamicImportSettled()
    expect(wrapper.get('h1').text()).toBe("You're signed in")
    expect(document.title).toBe("You're signed in · MUON3D")
    expect(wrapper.find('.auth-form--dense').exists()).toBe(false)
    const tiles = wrapper.findAll('.welcome-tiles a').wrappers
    expect(tiles.map(link => link.get('b').text().split(' (opens')[0].replace(' ↗', ''))).toEqual([
      'Add a printer', 'Discover models', 'Get the app'
    ])
    expect(tiles[0].text()).toContain('Find one on this network')
    expect(tiles[2].text()).toContain('Scan with your phone')
    expect(tiles.map(link => link.attributes('href'))).toEqual([FIND_PRINTER_URL, 'https://library.muon3d.com/discover', APP_LANDING_URL])
    for (const tile of tiles) {
      expect(tile.attributes('rel')).toBe('noopener')
      expect(tile.attributes('target')).toBe('_blank')
    }
    expect(wrapper.get('.welcome-qr svg').exists()).toBe(true)
    expect(wrapper.get('.welcome-qr').attributes('value')).toBe(APP_LANDING_URL)
    expect(continueButton(wrapper).text()).toBe('Go to your account')
  } finally { wrapper.destroy() }
})

it('keeps the sign-in confirmation when no display name was supplied', async () => {
  clearPendingSession()
  const wrapper = mountWelcome({})
  try {
    expect(wrapper.get('h1').text()).toBe("You're signed in")
    expect(wrapper.text()).toContain('Your MUON3D account is ready.')
    expect(wrapper.text()).not.toContain('Welcome,')
  } finally { wrapper.destroy() }
})

it('leaves an expired signup session and lets the person sign in again', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 401 })))
  const page = mountWelcome({ return: '/account/security' })
  await continueButton(page).trigger('click')
  await vi.waitFor(() => expect(page.vm.$router.push).toHaveBeenCalledWith({
    name: 'SignIn', params: { continueTo: '/account/security' }, query: { error: 'handoff_expired' }
  }))
  page.destroy()
})
