import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSetupClient, type SetupClient } from '../client'
import { screenFor } from '../screen'
import { applyState, resetSetupState, setupState } from '../state'
import { SETTLE_INTERVAL_MS, SETTLE_TIMEOUT_MS, type SetupState } from '../types'
import newState from './fixtures/state.01-new.json'
import completeState from './fixtures/state.08-complete-with-skips.json'

const ORIGIN = 'http://muon-walnut-8987.local'
const copy = (fixture: unknown): SetupState => JSON.parse(JSON.stringify(fixture))
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

class QuietSocket {
  onopen = null; onclose = null; onerror = null; onmessage = null
  send () {}
  close () {}
}

describe('setup state that is not decided yet (KAN-1504)', () => {
  let answers: unknown[]
  let client: SetupClient

  const make = () => {
    client = createSetupClient({
      origin: ORIGIN,
      href: `${ORIGIN}/setup`,
      WebSocketImpl: QuietSocket as unknown as typeof WebSocket,
      fetchImpl: (async () => json({ result: answers.length > 1 ? answers.shift() : answers[0] })) as unknown as typeof fetch,
      doc: { visibilityState: 'visible', addEventListener () {}, removeEventListener () {} } as unknown as Document,
      version: '1.0.0'
    })
    return client
  }

  beforeEach(() => {
    vi.useFakeTimers()
    resetSetupState()
  })

  afterEach(() => {
    client?.stop()
    vi.useRealTimers()
  })

  it('accepts complete with a pending language at 15 seconds', async () => {
    const state = copy(completeState)
    state.steps.language.status = 'pending'
    answers = [state]
    make().start()
    await vi.advanceTimersByTimeAsync(14999)
    expect(setupState.state).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(setupState.state?.state).toBe('complete')
    expect(screenFor(setupState.state, setupState.local)).not.toBe('S0')
  })

  it('pending, then complete: retries and never holds or shows pending', async () => {
    answers = [{ state: 'pending' }, { ...copy(newState), state: 'pending' }, copy(completeState)]
    make().start()
    await vi.advanceTimersByTimeAsync(0)
    expect(setupState.state).toBeNull()
    expect(setupState.unavailable).toBe(false)
    expect(screenFor(setupState.state, setupState.local)).toBe('S0')
    // The poll and the retry both ask, so allow for either order.
    await vi.advanceTimersByTimeAsync(SETTLE_INTERVAL_MS * 3)
    expect(setupState.state?.state).toBe('complete')
    expect(setupState.undecidedSince).toBeNull()
  })

  it('pending, then unknown, then complete', async () => {
    answers = [{ state: 'pending', rev: 3 }, { state: 'unknown' }, copy(completeState)]
    make().start()
    await vi.advanceTimersByTimeAsync(0)
    expect(setupState.state).toBeNull()
    await vi.advanceTimersByTimeAsync(SETTLE_INTERVAL_MS * 3)
    expect(setupState.state?.state).toBe('complete')
  })

  it('an unrecognised future value is retried too, then new is taken as today', async () => {
    answers = [{ ...copy(newState), state: 'migrating' }, copy(newState)]
    make().start()
    await vi.advanceTimersByTimeAsync(0)
    expect(setupState.state).toBeNull()
    await vi.advanceTimersByTimeAsync(SETTLE_INTERVAL_MS)
    expect(setupState.state?.state).toBe('new')
  })

  it('a state that never settles ends in the existing unavailable path, not a wrong screen', async () => {
    answers = [{ state: 'unknown' }]
    make().start()
    await vi.advanceTimersByTimeAsync(SETTLE_TIMEOUT_MS + SETTLE_INTERVAL_MS * 2)
    expect(setupState.unavailable).toBe(true)
    expect(setupState.state).toBeNull()
    expect(screenFor(setupState.state, setupState.local)).toBe('S0')
  })

  it('applyState refuses an undecided state, and screenFor draws Connecting for one', () => {
    for (const value of ['pending', 'unknown', 'something-new']) {
      expect(applyState({ ...copy(newState), state: value } as unknown as SetupState)).toBe(false)
      expect(screenFor({ ...copy(newState), state: value } as unknown as SetupState, setupState.local)).toBe('S0')
    }
    expect(setupState.state).toBeNull()
    expect(applyState(copy(newState))).toBe(true)
    expect(setupState.undecidedSince).toBeNull()
  })

  it('pending for 11 minutes is "preparing", never an error, then complete', async () => {
    answers = [{ state: 'pending' }]
    make().start()
    await vi.advanceTimersByTimeAsync(11 * 60 * 1000)
    expect(setupState.unavailable).toBe(false)
    expect(setupState.pendingSince).not.toBeNull()
    expect(setupState.state).toBeNull()
    answers = [copy(completeState)]
    await vi.advanceTimersByTimeAsync(10000)
    expect(setupState.state?.state).toBe('complete')
    expect(setupState.unavailable).toBe(false)
    expect(setupState.pendingSince).toBeNull()
  })

  it('pending for over 12 minutes ends in the existing unavailable path', async () => {
    answers = [{ state: 'pending' }]
    make().start()
    await vi.advanceTimersByTimeAsync(12 * 60 * 1000 + 10000)
    expect(setupState.unavailable).toBe(true)
  })

  it('unknown for 31 s ends in the error path; pending arriving in the window switches to the long cap', async () => {
    answers = [{ state: 'unknown' }]
    make().start()
    await vi.advanceTimersByTimeAsync(SETTLE_TIMEOUT_MS + 1000)
    expect(setupState.unavailable).toBe(true)
    client.stop()
    resetSetupState()
    answers = [{ state: 'unknown' }]
    make().start()
    await vi.advanceTimersByTimeAsync(20000)
    answers = [{ state: 'pending' }]
    await vi.advanceTimersByTimeAsync(60000)
    expect(setupState.unavailable).toBe(false)
  })

  it('unknown while a settled state is held keeps it and never goes unavailable; writes refuse after the cap', async () => {
    answers = [copy(newState)]
    make().start()
    await vi.advanceTimersByTimeAsync(0)
    expect(setupState.state?.state).toBe('new')
    answers = [{ state: 'unknown' }]
    await vi.advanceTimersByTimeAsync(SETTLE_TIMEOUT_MS * 3)
    expect(setupState.state?.state).toBe('new')
    expect(setupState.unavailable).toBe(false)
    await expect(client.post('driver', {})).rejects.toMatchObject({ status: 503 })
    answers = [copy(completeState)]
    await vi.advanceTimersByTimeAsync(10000)
    expect(setupState.state?.state).toBe('complete')
  })

  // Moonraker without dceccd9 (MuonOS a4fd5b11) never sends pending: while
  // deciding it says complete, and nearby is filled for any non-new state.
  it('an old Moonraker answer (complete, nearby filled, no pending) completes at once, no wait', async () => {
    answers = [{ ...copy(completeState), nearby: { networks: [], scannedAt: 0 } }]
    make().start()
    await vi.advanceTimersByTimeAsync(0)
    expect(setupState.state?.state).toBe('complete')
    expect(setupState.undecidedSince).toBeNull()
    expect(setupState.pendingSince).toBeNull()
    expect(setupState.unavailable).toBe(false)
    expect(screenFor(setupState.state, setupState.local)).not.toBe('S0')
    await vi.advanceTimersByTimeAsync(SETTLE_TIMEOUT_MS * 2)
    expect(setupState.state?.state).toBe('complete')
    expect(setupState.unavailable).toBe(false)
  })

  it('a document with no state field is not treated as pending: no pending wait starts', async () => {
    const doc = copy(completeState) as unknown as Record<string, unknown>
    delete doc.state
    answers = [doc]
    make().start()
    await vi.advanceTimersByTimeAsync(0)
    expect(setupState.pendingSince).toBeNull()
    expect(setupState.undecidedSince).toBeNull()
    expect(setupState.unavailable).toBe(false)
  })

  it('stop() cancels the retry timer', async () => {
    answers = [{ state: 'pending' }]
    const c = make()
    c.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    c.stop()
    expect(vi.getTimerCount()).toBe(0)
  })
})
