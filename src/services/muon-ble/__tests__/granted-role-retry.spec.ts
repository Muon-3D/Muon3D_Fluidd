import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkingRightsFor, FOLLOW_DELAYS_MS, followGrantedRole, GRANT_READ_TIMEOUT_MS, grantedRoleFor, type FollowedRights } from '../granted-role'

// 17.1 review: one failed read of the Operator grant left the phone read-only for the whole open. KAN-12957: so did one
// failed read of the printer's level, and a printer that did not know its level yet when it was asked.
const ID = 'a1b2c3d4'.repeat(8)
const POLICY = 'muon-link policy refused this request: not on the remote allowlist; unlisted endpoints are Owner-only by default'
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
const pairingRefused = () => new Response(JSON.stringify({ error: POLICY }), { status: 403 })
const level = (n: number) => ok({ result: { level: n, name: n ? 'protected' : 'open' } })

/** An Open printer's guest is refused the pairing read, so the level decides: one answer per ask. */
const printer = (...answers: Array<() => Response | Promise<Response>>) => {
  const levels = vi.fn(async () => (answers.length > 1 ? answers.shift()! : answers[0])())
  return { levels, fetchPath: async (path: string) => path === '/server/muon/protection' ? levels() : pairingRefused() }
}
const admitted = () => true
let rights: FollowedRights
const now = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  rights.stop()
  expect(grantedRoleFor(ID)).toBeNull()
  expect(checkingRightsFor(ID)).toBe(false)
  vi.useRealTimers()
})

describe('following what the printer lets this browser do', () => {
  it.each([
    ['the read fails', () => { throw new Error('link dropped') }],
    ['Moonraker is not up', () => new Response('', { status: 503 })],
    ['the printer names no level yet', () => ok({ result: {} })]
  ] as Array<[string, () => Response]>)('goes on checking while %s, and has the rights when the printer says so, with no reconnect', async (_, first) => {
    const p = printer(first, first, first, first, first, first, () => level(0))
    rights = followGrantedRole(ID, p.fetchPath, { admitted })
    await now()
    expect(checkingRightsFor(ID)).toBe(true)
    // Longer than the three tries it once had.
    await vi.advanceTimersByTimeAsync(FOLLOW_DELAYS_MS[0] + FOLLOW_DELAYS_MS[1] + FOLLOW_DELAYS_MS[2] + 100)
    expect(checkingRightsFor(ID)).toBe(true)
    expect(grantedRoleFor(ID)).toBeNull()
    await vi.advanceTimersByTimeAsync(FOLLOW_DELAYS_MS.reduce((sum, ms) => sum + ms, 0))
    expect(grantedRoleFor(ID)).toBe('operator')
    expect(checkingRightsFor(ID)).toBe(false)
  })

  it('asks less and less often, and not at all while the page is hidden', async () => {
    const p = printer(() => new Response('', { status: 503 }))
    rights = followGrantedRole(ID, p.fetchPath, { admitted })
    await vi.advanceTimersByTimeAsync(600_000)
    const seen = p.levels.mock.calls.length
    expect(seen).toBeGreaterThan(15)
    expect(seen).toBeLessThan(30)

    const page = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    try {
      await vi.advanceTimersByTimeAsync(600_000)
      expect(p.levels.mock.calls.length).toBe(seen)
      // The printer's own notice asks at once, hidden or not.
      rights.ask()
      await now()
      expect(p.levels.mock.calls.length).toBe(seen + 1)
      await vi.advanceTimersByTimeAsync(600_000)
      expect(p.levels.mock.calls.length).toBe(seen + 1)
      page.mockReturnValue('visible')
      document.dispatchEvent(new Event('visibilitychange'))
      await now()
      expect(p.levels.mock.calls.length).toBe(seen + 2)
    } finally {
      page.mockRestore()
    }
  })

  it('does not wait for ever on an answer that is lost', async () => {
    const p = printer(() => new Promise<Response>(() => {}), () => level(0))
    rights = followGrantedRole(ID, p.fetchPath, { admitted })
    await vi.advanceTimersByTimeAsync(GRANT_READ_TIMEOUT_MS + FOLLOW_DELAYS_MS[0] + 10)
    expect(grantedRoleFor(ID)).toBe('operator')
  })

  // Negative controls: the printer's own no is a no, and is not asked again hoping for more.
  it.each([
    ['a protected printer', async (path: string) => path === '/server/muon/protection' ? level(1) : pairingRefused()],
    ['a pairing answer that says protected', async () => ok({ entry: 'protected' })],
    ['a refusal that is not the policy', async () => new Response('{"entry":"open"}', { status: 403 })]
  ])('takes the word of %s, once', async (_, answer) => {
    const asked = vi.fn(answer)
    rights = followGrantedRole(ID, asked, { admitted })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(grantedRoleFor(ID)).toBeNull()
    expect(checkingRightsFor(ID)).toBe(false)
    expect(asked.mock.calls.length).toBeLessThanOrEqual(2)
  })

  it('follows a level that changes, both ways, in the same session', async () => {
    let n = 1
    const p = printer(() => level(n))
    rights = followGrantedRole(ID, p.fetchPath, { admitted })
    await now()
    expect(grantedRoleFor(ID)).toBeNull()
    n = 0
    rights.ask()
    await now()
    expect(grantedRoleFor(ID)).toBe('operator')
    n = 1
    rights.ask(true)
    // Gone at once, before the printer has answered again.
    expect(grantedRoleFor(ID)).toBeNull()
    await now()
    expect(grantedRoleFor(ID)).toBeNull()
    expect(checkingRightsFor(ID)).toBe(false)
  })

  it('keeps a yes that stands while it is asked again and the read fails', async () => {
    const p = printer(() => level(0), () => { throw new Error('gone') }, () => level(0))
    rights = followGrantedRole(ID, p.fetchPath, { admitted })
    await now()
    rights.ask()
    await now()
    expect(grantedRoleFor(ID)).toBe('operator')
    expect(checkingRightsFor(ID)).toBe(false)
  })

  it('an answer that comes after the session is over grants nothing', async () => {
    let late!: (r: Response) => void
    const p = printer(() => new Promise<Response>(resolve => { late = resolve }))
    rights = followGrantedRole(ID, p.fetchPath, { admitted })
    await now()
    rights.stop()
    late(level(0))
    await now()
    expect(grantedRoleFor(ID)).toBeNull()
  })
})
