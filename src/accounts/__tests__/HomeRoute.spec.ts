/** KAN-12597: `/` sends a signed-in person to /account and everyone else to /signin, without ever hanging. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import router from '../router'
// Loaded up front: the route's own import of it must not count against the fake clock.
import '../services/session'

const oauth = vi.hoisted(() => ({ withAccountToken: vi.fn() }))
vi.mock('../services/oauth', () => oauth)

async function open (location: string) {
  // A redirecting guard rejects the push; where it ended up is what counts.
  router.push(location).catch(() => {})
  await vi.advanceTimersByTimeAsync(0)
}

describe('accounts home route', () => {
  beforeEach(async () => {
    vi.useFakeTimers()
    oauth.withAccountToken.mockReset()
    await router.push('/legal/terms').catch(() => {})
  })

  afterEach(() => { vi.useRealTimers() })

  const at = (path: string) => vi.waitFor(() => expect(router.currentRoute.fullPath).toBe(path))

  it('opens the account for a signed-in person', async () => {
    oauth.withAccountToken.mockResolvedValue({})
    await open('/')
    await at('/account')
  })

  it.each([
    ['signed in', () => oauth.withAccountToken.mockResolvedValue({})],
    ['signed out', () => oauth.withAccountToken.mockRejectedValue(new Error('login_required'))]
  ])('replaces / in the history when %s, so Back does not bounce', async (_, session) => {
    session()
    const added = vi.spyOn(window.history, 'pushState')
    await open('/')
    await vi.waitFor(() => expect(router.currentRoute.path).not.toBe('/legal/terms'))
    expect(added).not.toHaveBeenCalled()
    added.mockRestore()
  })

  it('opens sign-in for a signed-out person', async () => {
    oauth.withAccountToken.mockRejectedValue(new Error('login_required'))
    await open('/')
    await at('/signin')
  })

  it('opens sign-in when the check does not answer within a couple of seconds', async () => {
    oauth.withAccountToken.mockReturnValue(new Promise(() => {}))
    await open('/')
    await vi.advanceTimersByTimeAsync(1900)
    expect(router.currentRoute.path).toBe('/legal/terms')
    await vi.advanceTimersByTimeAsync(200)
    await at('/signin')
  })

  it.each(['return=%2Faccount%2Fsecurity', 'client=fluidd'])('keeps /?%s going to sign-in, unchecked', async query => {
    oauth.withAccountToken.mockResolvedValue({})
    await open(`/?${query}`)
    await at(`/signin?${query}`)
    expect(oauth.withAccountToken).not.toHaveBeenCalled()
  })
})
