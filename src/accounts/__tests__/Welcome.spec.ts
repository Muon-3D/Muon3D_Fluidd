import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { clearPendingSession, keepPendingSession } from '../services/session'
import Welcome from '../views/Welcome.vue'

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
