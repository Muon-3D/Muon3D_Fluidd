import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetThisDevice } from '../sign-out'

const h = vi.hoisted(() => ({
  sessions: vi.fn(),
  endSession: vi.fn(),
  signOut: vi.fn(async () => true)
}))
vi.mock('../api', () => ({ accountApi: { sessions: h.sessions, endSession: h.endSession } }))
vi.mock('../client', () => ({ isMissing: () => false }))
vi.mock('../signed-out-note', () => ({ noteSignedOut: vi.fn() }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { account: { email: 'a@example.test' }, activePrinterId: null }, signOut: h.signOut }))
vi.mock('@/services/muon-cloud/activate', () => ({ activationState: { switching: null } }))

describe('Sign out and forget this device', () => {
  beforeEach(() => { vi.useFakeTimers(); Object.values(h).forEach(f => f.mockClear()) })
  afterEach(() => { vi.useRealTimers() })

  it('ends this browser session, then signs out', async () => {
    h.sessions.mockResolvedValue({ sessions: [{ id: 'a', current: false }, { id: 'b', current: true }] })
    h.endSession.mockResolvedValue(undefined)
    await forgetThisDevice()
    expect(h.endSession).toHaveBeenCalledWith('b')
    expect(h.signOut).toHaveBeenCalledTimes(1)
  })

  it('signs out anyway when the console refuses', async () => {
    h.sessions.mockRejectedValue(new Error('down'))
    await forgetThisDevice()
    expect(h.signOut).toHaveBeenCalledTimes(1)
  })

  it('signs out after the timeout when the console never answers', async () => {
    h.sessions.mockReturnValue(new Promise(() => {}))
    const done = forgetThisDevice()
    await vi.advanceTimersByTimeAsync(3900)
    expect(h.signOut).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(200)
    await done
    expect(h.endSession).not.toHaveBeenCalled()
    expect(h.signOut).toHaveBeenCalledTimes(1)
  })
})
