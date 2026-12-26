import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { afterPrintWait, createAfterPrintRunner, DEFAULT_WAIT_MS, FALLBACK_CHECK_MS, FALLBACK_CHECKS, installRunning, MAX_WAIT_MS, POLL_MS } from '../after-print-run'
import type { AuxUpdateStatus } from '../model'
import { noteKlipperShutdown } from '@/services/control/emergency-stop'

const Q = { from: '0.9.3', to: '0.9.4', file: 'a.gcode', at: 1 }
const knob = (id = 'c1', expires?: number) => ({ status: 200, data: { result: { consent_required: true, challenge_id: id, ...(expires ? { expires_at: expires } : {}) } } })
const notYet = { status: 409, data: { error: { message: 'Confirmation c1 has not been accepted at the printer yet.' } } }

function setup (answers: Array<{ status: number, data?: unknown } | Error>) {
  const post = vi.fn(async () => {
    const a = answers.shift() ?? { status: 200, data: { result: {} } }
    if (a instanceof Error) throw a
    return a
  })
  // What /update/status answers: idle (not installing) until a test says the printer is running it.
  const state = { status: { state: 'idle', current_version: '0.9.3' } as AuxUpdateStatus | null }
  const status = vi.fn(async () => state.status)
  const deps = { post, status, fallback: vi.fn(), started: vi.fn(), notify: vi.fn() }
  return { ...deps, state, runner: createAfterPrintRunner(deps) }
}

describe('after-print install (KAN-9342)', () => {
  beforeEach(() => { vi.useFakeTimers(); afterPrintWait.text = '' })
  afterEach(() => { vi.useRealTimers() })

  it('posts to the printer install route and records the install only after a real start', async () => {
    const t = setup([{ status: 200, data: { result: { ok: true } } }])
    await t.runner.run(Q)
    expect(t.post).toHaveBeenCalledWith('/server/aux/update/install', {}, expect.anything())
    expect(t.started).toHaveBeenCalledWith('0.9.3', '0.9.4')
    expect(t.fallback).not.toHaveBeenCalled()
  })

  it('falls back to the socket call on 404 and records it', async () => {
    const t = setup([{ status: 404 }])
    t.state.status = { state: 'installing', current_version: '0.9.3', target_version: '0.9.4' }
    await t.runner.run(Q)
    expect(t.fallback).toHaveBeenCalledTimes(1)
    expect(t.started).not.toHaveBeenCalled() // not before the printer says it is installing
    await vi.advanceTimersByTimeAsync(FALLBACK_CHECK_MS)
    expect(t.started).toHaveBeenCalledTimes(1)
  })

  it('does not record the socket fallback when the printer never starts installing', async () => {
    const t = setup([{ status: 404 }])
    await t.runner.run(Q)
    await vi.advanceTimersByTimeAsync(FALLBACK_CHECK_MS * (FALLBACK_CHECKS + 2))
    expect(t.fallback).toHaveBeenCalledTimes(1)
    expect(t.status).toHaveBeenCalledTimes(FALLBACK_CHECKS)
    expect(t.started).not.toHaveBeenCalled()
    expect(t.notify).toHaveBeenLastCalledWith(expect.stringContaining('did not begin installing'), 'error')
    expect(t.runner.active).toBe(false)
  })

  it('records nothing and says so when the printer refuses', async () => {
    const t = setup([{ status: 403, data: { error: { message: 'No.' } } }])
    await t.runner.run(Q)
    await vi.advanceTimersByTimeAsync(0)
    expect(t.started).not.toHaveBeenCalled()
    expect(t.fallback).not.toHaveBeenCalled()
    expect(t.notify).toHaveBeenCalledWith(expect.stringContaining('No.'), 'error')
  })

  it('records nothing when the request throws', async () => {
    const t = setup([new Error('offline')])
    await t.runner.run(Q)
    await vi.advanceTimersByTimeAsync(0)
    expect(t.started).not.toHaveBeenCalled()
    expect(t.notify).toHaveBeenCalledWith(expect.any(String), 'error')
  })

  it('asks for the knob, then re-sends the same challenge paced, and starts after the press', async () => {
    const t = setup([knob('c1'), notYet, { status: 200, data: { result: {} } }])
    await t.runner.run(Q)
    expect(afterPrintWait.text).toContain('press the knob')
    expect(t.started).not.toHaveBeenCalled()
    expect(t.post).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(t.post).toHaveBeenLastCalledWith('/server/aux/update/install', { challenge_id: 'c1' }, expect.anything())
    expect(t.started).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(t.post).toHaveBeenCalledTimes(3)
    expect(t.started).toHaveBeenCalledWith('0.9.3', '0.9.4')
    expect(afterPrintWait.text).toBe('')
    await vi.advanceTimersByTimeAsync(POLL_MS * 5)
    expect(t.post).toHaveBeenCalledTimes(3)
  })

  it('gives up when nobody presses by the expiry, without hammering', async () => {
    const t = setup([knob('c1', Date.now() + 35 * 1000), notYet, notYet, notYet, notYet, notYet])
    await t.runner.run(Q)
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
    // first ask at 0 s, re-sends at 10, 20 and 30 s; at 40 s the 35 s expiry has passed and it gives up.
    expect(t.post).toHaveBeenCalledTimes(4)
    expect(t.started).not.toHaveBeenCalled()
    expect(t.notify).toHaveBeenLastCalledWith(expect.stringContaining('nobody pressed'), 'warning')
  })

  it('uses a short default wait when the printer clock is far off, and caps a huge expiry', async () => {
    for (const expires of [Date.now() - 3600 * 1000, Date.now() + 3600 * 1000]) {
      const t = setup(Array.from({ length: 200 }, () => notYet) as never)
      t.post.mockImplementationOnce(async () => knob('c1', expires))
      await t.runner.run(Q)
      await vi.advanceTimersByTimeAsync(MAX_WAIT_MS + POLL_MS)
      expect(t.post.mock.calls.length).toBeLessThanOrEqual(Math.floor(MAX_WAIT_MS / POLL_MS) + 1)
      expect(t.notify).toHaveBeenLastCalledWith(expect.stringContaining('nobody pressed'), 'warning')
    }
  })

  it.each([
    ['404', { status: 404 }],
    ['405', { status: 405 }],
    ['403', { status: 403, data: { error: { message: 'Not allowed.' } } }],
    ['409 unknown or expired', { status: 409, data: { error: { message: 'Confirmation c1 is unknown or has expired.' } } }]
  ])('a %s during the wait ends it with an error, never the socket fallback or a start', async (_n, answer) => {
    const t = setup([knob('c1'), answer])
    await t.runner.run(Q)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(t.fallback).not.toHaveBeenCalled()
    expect(t.started).not.toHaveBeenCalled()
    expect(t.notify).toHaveBeenLastCalledWith(expect.any(String), 'error')
    expect(t.runner.active).toBe(false)
    await vi.advanceTimersByTimeAsync(POLL_MS * 5)
    expect(t.post).toHaveBeenCalledTimes(2)
  })

  it('says so when stop() cancels a waiting install, and stays quiet when nothing waits', async () => {
    const t = setup([knob('c1')])
    t.runner.stop()
    expect(t.notify).not.toHaveBeenCalled()
    await t.runner.run(Q)
    t.notify.mockClear()
    t.runner.stop()
    await vi.advanceTimersByTimeAsync(0)
    expect(t.notify).toHaveBeenCalledWith(expect.stringContaining('cancelled'), 'warning')
    expect(afterPrintWait.text).toBe('')
  })

  it('tells the user when a second run is ignored while one waits', async () => {
    const t = setup([knob('c1')])
    await t.runner.run(Q)
    t.notify.mockClear()
    await t.runner.run(Q)
    expect(t.notify).toHaveBeenCalledWith(expect.stringContaining('already waiting'), 'warning')
    expect(t.post).toHaveBeenCalledTimes(1)
  })

  it('stops on a refusal that is not "not yet"', async () => {
    const t = setup([knob('c1'), { status: 429, data: { error: { message: 'Slow down.' } } }])
    await t.runner.run(Q)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(t.notify).toHaveBeenLastCalledWith(expect.stringContaining('Slow down.'), 'error')
    await vi.advanceTimersByTimeAsync(POLL_MS * 5)
    expect(t.post).toHaveBeenCalledTimes(2)
    expect(t.started).not.toHaveBeenCalled()
  })

  it('does not poll when the printer gave no challenge to send back', async () => {
    const t = setup([{ status: 202, data: {} }])
    await t.runner.run(Q)
    await vi.advanceTimersByTimeAsync(POLL_MS * 5)
    expect(t.post).toHaveBeenCalledTimes(1)
    expect(t.notify).toHaveBeenCalledWith(expect.stringContaining('start it again'), 'warning')
  })

  it('stop() ends the wait, and a second run while one is waiting is ignored', async () => {
    const t = setup([knob('c1'), knob('c2')])
    await t.runner.run(Q)
    await t.runner.run(Q)
    expect(t.post).toHaveBeenCalledTimes(1)
    t.runner.stop()
    await vi.advanceTimersByTimeAsync(POLL_MS * 5)
    expect(t.post).toHaveBeenCalledTimes(1)
    expect(t.runner.active).toBe(false)
  })

  it('keeps the knob notice up for the whole wait, not a timed flash', async () => {
    const t = setup([knob('c1'), ...Array.from({ length: 30 }, () => notYet)] as never)
    await t.runner.run(Q)
    const text = afterPrintWait.text
    expect(text).toContain('knob')
    await vi.advanceTimersByTimeAsync(POLL_MS * 6)
    expect(afterPrintWait.text).toBe(text)
    expect(t.notify).not.toHaveBeenCalled()
  })

  it('with no usable expiry the wait is the 2 minute default: 13 posts, then it gives up', async () => {
    const t = setup([knob('c1'), ...Array.from({ length: 60 }, () => notYet)] as never)
    await t.runner.run(Q)
    await vi.advanceTimersByTimeAsync(DEFAULT_WAIT_MS * 2)
    // the first ask at 0 s, then re-sends at 10 s ... 110 s; at 120 s the wait is over
    expect(t.post).toHaveBeenCalledTimes(1 + DEFAULT_WAIT_MS / POLL_MS - 1)
    expect(t.post).toHaveBeenCalledTimes(12)
    expect(t.notify).toHaveBeenLastCalledWith(expect.stringContaining('nobody pressed'), 'warning')
  })

  it('stop() during an in-flight post: the printer started anyway, so it is recorded and no cancel is claimed', async () => {
    let release: (v: { status: number, data?: unknown }) => void = () => undefined
    const t = setup([])
    t.post.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
    t.state.status = { state: 'installing', current_version: '0.9.3', target_version: '0.9.4' }
    const running = t.runner.run(Q)
    t.runner.stop()
    release({ status: 200, data: { result: {} } })
    await running
    await vi.advanceTimersByTimeAsync(0)
    expect(t.started).toHaveBeenCalledTimes(1)
    expect(t.notify).not.toHaveBeenCalled()
  })

  it('a re-send whose reply was lost, then "no such confirmation": the printer is installing, so it is recorded, not failed', async () => {
    const t = setup([])
    t.post.mockImplementationOnce(async () => knob('c1'))
    t.post.mockImplementationOnce(async () => { throw new Error('reply lost') })
    t.post.mockImplementationOnce(async () => ({ status: 409, data: { error: { message: 'No such confirmation.' } } }))
    await t.runner.run(Q)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    t.state.status = { state: 'installing', current_version: '0.9.3', target_version: '0.9.4' }
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(t.started).toHaveBeenCalledTimes(1)
    expect(t.notify).not.toHaveBeenCalled()
  })

  it('says it failed when the printer is not installing, and when it does not answer at all', async () => {
    for (const status of [{ state: 'idle', current_version: '0.9.3' }, null]) {
      const t = setup([{ status: 403, data: { error: { message: 'No.' } } }])
      t.state.status = status
      await t.runner.run(Q)
      await vi.advanceTimersByTimeAsync(0)
      expect(t.started).not.toHaveBeenCalled()
      expect(t.notify).toHaveBeenCalledWith(expect.stringContaining('No.'), 'error')
    }
  })

  it('the deadline passing records the install if the printer is running it', async () => {
    const t = setup([knob('c1', Date.now() + 15 * 1000), notYet])
    await t.runner.run(Q)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    t.state.status = { state: 'idle', current_version: '0.9.4' } // already on the new version
    await vi.advanceTimersByTimeAsync(POLL_MS * 2)
    expect(t.started).toHaveBeenCalledTimes(1)
    expect(t.notify).not.toHaveBeenCalled()
  })

  it('installRunning: installing phases and the target version count, idle and null do not', () => {
    expect(installRunning({ state: 'installing' }, Q)).toBe(true)
    expect(installRunning({ state: 'rebooting' }, Q)).toBe(true)
    expect(installRunning({ state: 'idle', current_version: '0.9.4' }, Q)).toBe(true)
    expect(installRunning({ state: 'idle', current_version: '0.9.3' }, Q)).toBe(false)
    expect(installRunning(null, Q)).toBe(false)
  })
})

describe('an install waiting for the knob, when Klipper stops', () => {
  beforeEach(() => { vi.useFakeTimers(); afterPrintWait.text = '' })
  afterEach(() => { vi.useRealTimers() })

  it('is not sent again: a later press on the knob installs nothing', async () => {
    const t = setup([knob()])
    await t.runner.run(Q)
    noteKlipperShutdown()
    await vi.advanceTimersByTimeAsync(MAX_WAIT_MS)
    expect(t.post).toHaveBeenCalledTimes(1)
    expect(t.runner.active).toBe(false)
    expect(afterPrintWait.text).toBe('')
    expect(t.notify).toHaveBeenCalledWith(expect.stringContaining('will not install'), 'warning')
  })

  it('does not begin to wait when Klipper stopped while the first ask was on its way', async () => {
    const t = setup([])
    t.post.mockImplementationOnce(async () => { noteKlipperShutdown(); return knob() })
    await t.runner.run(Q)
    await vi.advanceTimersByTimeAsync(MAX_WAIT_MS)
    expect(t.post).toHaveBeenCalledTimes(1)
    expect(t.runner.active).toBe(false)
  })

  it('an earlier stop does not end the next install', async () => {
    noteKlipperShutdown()
    const t = setup([knob(), { status: 200, data: { result: { ok: true } } }])
    await t.runner.run(Q)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(t.started).toHaveBeenCalledTimes(1)
  })
})
