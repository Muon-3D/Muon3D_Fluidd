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
    answers = [{ state: 'pending' }]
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
})
