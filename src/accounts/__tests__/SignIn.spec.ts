import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import SignIn, { signInHooks, type KnownAccount } from '../views/SignIn.vue'

const remembered: KnownAccount[] = [{
  handle: 'fixture-handle',
  name: 'Test Person',
  email: 'tester@example.test',
  avatar_url: null,
  initial: 'T',
  last_method: 'password',
  has_passkey: false,
  has_password: true,
  last_used: true
}]

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it.each([100, 801])('offers remembered accounts only within the cutoff (%i ms)', async delay => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  let releaseKnown!: (response: Response) => void
  const pending = new Promise<Response>(resolve => { releaseKnown = resolve })
  vi.stubGlobal('fetch', vi.fn((path: string) => path === '/v1/auth/known'
    ? pending
    : Promise.resolve(new Response(JSON.stringify({ providers: [] })))
  ))
  const known = vi.fn()
  const wrapper = mount(SignIn as unknown as ComponentOptions<Vue>, {
    mocks: { $route: { query: {} }, $router: { getRoutes: () => [] } },
    provide: { [signInHooks as symbol]: { known } },
    stubs: ['ArtPanel', 'router-link']
  })
  const email = () => wrapper.find<HTMLInputElement>('input[type="email"]')
  try {
    expect(email().exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(delay)
    if (delay > 800) {
      expect(email().exists()).toBe(true)
      await email().setValue('typed@example.test')
      expect(wrapper.find('button[type="submit"]').attributes('disabled')).toBeUndefined()
    }

    releaseKnown(new Response(JSON.stringify({ accounts: remembered })))
    await vi.advanceTimersByTimeAsync(0)
    if (delay > 800) {
      expect(known).not.toHaveBeenCalled()
      expect(email().element.value).toBe('typed@example.test')
    } else {
      expect(known).toHaveBeenCalledTimes(1)
      expect(known).toHaveBeenCalledWith(remembered)
    }
  } finally {
    wrapper.destroy()
  }
})
