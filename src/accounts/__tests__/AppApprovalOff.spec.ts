import { afterEach, expect, it, vi } from 'vitest'
import { passwordChallenge } from './sign-in-fixture'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('defaults to the existing six boxes even when the fake offers an app request', async () => {
  const { page, state } = await passwordChallenge()
  try {
    expect(state.approval?.number).toBe('47')
    expect(page.get('h1').text()).toBe('Enter your authenticator code')
    expect(page.findAll('input').length).toBe(6)
    await vi.advanceTimersByTimeAsync(3000)
    expect(state.seen.join(' ')).not.toContain('/approval')
  } finally { page.destroy() }
})

it('leaves the simulated phone route out by default', async () => {
  const { default: router } = await import('../router')
  expect(router.resolve('/__approval').route.name).toBe('NotFound')
})
