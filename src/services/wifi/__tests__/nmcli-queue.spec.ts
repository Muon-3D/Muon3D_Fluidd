import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NMCLI_MAX_HOLD_MS, NmcliOwner, isDropped, nmcli, nmcliPrinterKey, resetNmcliQueue } from '../nmcli-queue'

// KAN-7498: Control sends one nmcli-backed Aux call at a time, and waits out a 409.

const busy = () => ({ response: { status: 409, data: { detail: 'at most 4 Wi-Fi operations may be in flight at once' } } })

function deferred<T> () {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((_resolve, _reject) => { resolve = _resolve; reject = _reject })
  return { promise, resolve, reject }
}

beforeEach(() => {
  vi.useFakeTimers()
  resetNmcliQueue()
})
afterEach(() => { vi.useRealTimers() })

describe('nmcli', () => {
  it('starts a call only once the one before it has settled', async () => {
    const scan = deferred<string>()
    const order: string[] = []
    const first = nmcli(() => { order.push('scan'); return scan.promise })
    const second = nmcli(async () => { order.push('join'); return 'joined' })
    await vi.advanceTimersByTimeAsync(0)
    expect(order).toEqual(['scan'])

    scan.resolve('listed')
    expect(await first).toBe('listed')
    expect(await second).toBe('joined')
    expect(order).toEqual(['scan', 'join'])
  })

  it('a failed call does not stop the queue', async () => {
    const first = nmcli(async () => { throw new Error('boom') })
    const second = nmcli(async () => 'ok')
    await expect(first).rejects.toThrow('boom')
    expect(await second).toBe('ok')
  })

  it('waits out a 409 and asks again, holding its place', async () => {
    let calls = 0
    const order: string[] = []
    const join = nmcli(async () => { order.push(`join ${++calls}`); if (calls < 3) throw busy(); return 'joined' })
    const scan = nmcli(async () => { order.push('scan'); return 'listed' })
    await vi.advanceTimersByTimeAsync(1000 + 2000)
    expect(await join).toBe('joined')
    expect(await scan).toBe('listed')
    expect(order).toEqual(['join 1', 'join 2', 'join 3', 'scan'])
  })

  it('gives up with the 409 once the waits run out', async () => {
    const join = nmcli(async () => { throw busy() }, { delays: [1000] })
    const settled = join.catch(e => e)
    await vi.advanceTimersByTimeAsync(1000)
    expect((await settled).response.status).toBe(409)
  })

  it('a call that never settles holds the queue no longer than its limit', async () => {
    nmcli(() => new Promise(() => {}))
    const next = vi.fn(async () => 'ok')
    const done = nmcli(next)
    await vi.advanceTimersByTimeAsync(NMCLI_MAX_HOLD_MS - 1)
    expect(next).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(await done).toBe('ok')
  })

  it("one printer's held call never holds another printer's", async () => {
    const a = deferred<string>()
    nmcli(() => a.promise, { printer: 'aux:http://a/server/aux' })
    const aNext = vi.fn(async () => 'a2')
    const aDone = nmcli(aNext, { printer: 'aux:http://a/server/aux' })
    const b = vi.fn(async () => 'b')
    expect(await nmcli(b, { printer: 'aux:http://b/server/aux' })).toBe('b')
    expect(aNext).not.toHaveBeenCalled()

    a.resolve('a1')
    expect(await aDone).toBe('a2')
  })

  it('keys a printer by its Aux base URL, or the cloud printer over a remote route', () => {
    expect(nmcliPrinterKey(false, 'http://a/server/aux', 'p1')).toBe('aux:http://a/server/aux')
    expect(nmcliPrinterKey(false, 'http://a/server/aux', 'p1')).not.toBe(nmcliPrinterKey(false, 'http://b/server/aux', 'p1'))
    expect(nmcliPrinterKey(true, 'http://a/server/aux', 'p1')).toBe('remote:p1')
  })
})

describe('NmcliOwner', () => {
  it("a dropped owner's queued calls leave the line at once, never run, and keep the order behind them", async () => {
    const scan = deferred<string>()
    const card = new NmcliOwner()
    const other = new NmcliOwner()
    const order: string[] = []
    const first = nmcli(() => { order.push('scan'); return scan.promise }, { owner: other })
    const join = vi.fn(async () => 'joined')
    const queued = nmcli(join, { owner: card }).catch(e => e)
    const after = nmcli(async () => { order.push('after'); return 'ok' }, { owner: other })

    card.drop()
    expect(isDropped(await queued)).toBe(true)
    expect(join).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(0)
    expect(order).toEqual(['scan']) // "after" still waits for the scan ahead of it

    scan.resolve('listed')
    await first
    expect(await after).toBe('ok')
    expect(order).toEqual(['scan', 'after'])
  })

  it('stops the retries of its call in flight, and refuses its later calls', async () => {
    const card = new NmcliOwner()
    let calls = 0
    const join = nmcli(async () => { calls++; throw busy() }, { owner: card }).catch(e => e)
    await vi.advanceTimersByTimeAsync(0)
    card.drop()
    await vi.advanceTimersByTimeAsync(20000)
    expect((await join).response.status).toBe(409)
    expect(calls).toBe(1)

    const later = vi.fn(async () => 'x')
    expect(isDropped(await nmcli(later, { owner: card }).catch(e => e))).toBe(true)
    expect(later).not.toHaveBeenCalled()
  })
})
