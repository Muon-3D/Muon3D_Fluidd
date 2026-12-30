import { describe, expect, it, vi } from 'vitest'
import { abortableSleep, connectForSetup, groupedCode, plainCode } from '../setup'
import type { NearbyPrinter } from '../nearby'
import newState from '@/services/muon-setup/__tests__/fixtures/state.01-new.json'
import completeState from '@/services/muon-setup/__tests__/fixtures/state.08-complete-with-skips.json'
import { TAKEN_RETRY_MS } from '../link'
import { EID, fakeEndpoint, fakePrinter } from './fakes'

function nearby (device: unknown, fields: Partial<NearbyPrinter> = {}): NearbyPrinter {
  return {
    deviceId: 'dev-walnut',
    device: device as NearbyPrinter['device'],
    localName: 'walnut-8987',
    display: 'Walnut · 8987',
    endpointId: EID,
    advert: null,
    heardAt: 1,
    ...fields
  }
}

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

/** A gateway session whose setup GET answers `status` and `body`. */
function session (status: number, body: unknown, extra: Record<string, unknown> = {}) {
  const requests: Array<{ method: string, path: string, headers: string[] }> = []
  return {
    requests,
    printer: {
      printerId: () => EID,
      comparison: () => 'F6Q TDH',
      fetch: vi.fn(async (method: string, path: string, headers: string[]) => {
        requests.push({ method, path, headers })
        return { status, headers: ['content-type', 'application/json'], body: bytes(body) }
      }),
      openWebSocket: async () => { throw new Error('no websocket for a setup session') },
      close: vi.fn(),
      ...extra
    }
  }
}

function endpointWith (connect: () => Promise<unknown>) {
  const ble = fakeEndpoint()
  const endpoint = { ...ble.endpoint, connect: vi.fn(connect) }
  return { endpoint, options: { endpoint: async () => endpoint } }
}

describe('connectForSetup', () => {
  it('links the radio, dials the gateway over it, and reads the setup state once: nothing but a read', async () => {
    const printer = fakePrinter()
    const gateway = session(200, { result: newState })
    const { endpoint, options } = endpointWith(async () => gateway.printer)
    const result = await connectForSetup(nearby(printer.device), options)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(endpoint.addLink).toHaveBeenCalledTimes(1)
    expect(endpoint.connect).toHaveBeenCalledWith(EID, 'bluetooth')
    expect(result.session.code).toBe('F6QTDH')
    expect(result.session.state.rev).toBe(newState.rev)
    expect(gateway.requests.map(r => `${r.method} ${r.path}`)).toEqual(['GET /server/muon/setup'])
    await result.session.close()
    expect(gateway.printer.close).toHaveBeenCalled()
    expect(printer.calls[printer.calls.length - 1]).toBe('disconnect')
  })

  it("says the console's connection cannot use Bluetooth yet, and touches no radio", async () => {
    const printer = fakePrinter()
    const result = await connectForSetup(nearby(printer.device), { endpoint: async () => ({ connect () {} }) })
    expect(result).toMatchObject({ ok: false, reason: 'unsupported' })
    expect(printer.calls).toEqual([])
  })

  it('hangs up on a connection with no comparison value to check (before muon-link#33)', async () => {
    const printer = fakePrinter()
    const gateway = session(200, { result: newState }, { comparison: undefined })
    const { options } = endpointWith(async () => gateway.printer)
    expect(await connectForSetup(nearby(printer.device), options)).toMatchObject({ ok: false, reason: 'unsupported' })
    expect(gateway.requests).toEqual([])
    expect(printer.calls[printer.calls.length - 1]).toBe('disconnect')
  })

  it('knows a set-up printer: muon-link refuses a stranger once setup is complete', async () => {
    const printer = fakePrinter()
    const refused = Object.assign(new Error('the printer refused this key: no live authorisation'), { kind: 'refused', code: 0x040a })
    const gateway = session(200, {}, { fetch: vi.fn(async () => { throw refused }) })
    const { options } = endpointWith(async () => gateway.printer)
    expect(await connectForSetup(nearby(printer.device), options)).toEqual({ ok: false, reason: 'set-up', message: 'Walnut · 8987 is set up already.' })
    expect(gateway.printer.close).toHaveBeenCalledOnce()
    expect(printer.calls[printer.calls.length - 1]).toBe('disconnect')
  })

  it('knows a set-up printer from its state too', async () => {
    const { options } = endpointWith(async () => session(200, { result: completeState }).printer)
    expect(await connectForSetup(nearby(fakePrinter().device), options)).toEqual({ ok: false, reason: 'set-up', message: 'Walnut · 8987 is set up already.' })
  })

  it.each([401, 403])('treats HTTP %i as the specific set-up refusal and hangs up', async status => {
    const printer = fakePrinter()
    const gateway = session(status, { error: 'refused' })
    const { options } = endpointWith(async () => gateway.printer)
    expect(await connectForSetup(nearby(printer.device), options)).toEqual({ ok: false, reason: 'set-up', message: 'Walnut · 8987 is set up already.' })
    expect(gateway.printer.close).toHaveBeenCalledOnce()
    expect(printer.calls[printer.calls.length - 1]).toBe('disconnect')
  })

  it.each([
    ['a failed status', 500, { result: newState }],
    ['an empty body', 200, null],
    ['a state without a numeric revision', 200, { result: { ...newState, rev: '1' } }]
  ])('rejects %s as an invalid setup response and hangs up', async (_case, status, body) => {
    const printer = fakePrinter()
    const gateway = session(status as number, body)
    const { options } = endpointWith(async () => gateway.printer)
    expect(await connectForSetup(nearby(printer.device), options)).toEqual({
      ok: false,
      reason: 'not-ready',
      message: 'Walnut · 8987 answered, but not with its setup.'
    })
    expect(gateway.printer.close).toHaveBeenCalledOnce()
    expect(printer.calls[printer.calls.length - 1]).toBe('disconnect')
  })

  it('says another device holds the printer when its advertisement said so', async () => {
    const printer = fakePrinter({ answers: false })
    const { options } = endpointWith(async () => session(200, {}).printer)
    const busy = nearby(printer.device, { advert: { unclaimed: true, busy: true, endpointPrefix: EID.slice(0, 16) } })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const result = connectForSetup(busy, options)
      await vi.advanceTimersByTimeAsync(11_000)
      expect(await result).toMatchObject({ ok: false, reason: 'busy' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('calls a printer whose radio went away unreachable', async () => {
    const printer = fakePrinter()
    const { options } = endpointWith(async () => { printer.drop(); throw Object.assign(new Error('lost'), { kind: 'lost' }) })
    expect(await connectForSetup(nearby(printer.device), options)).toEqual({ ok: false, reason: 'unreachable', message: 'Walnut · 8987 stopped answering over Bluetooth.' })
  })

  // KAN-12957: "Bring this computer closer" for a printer that is near sends people the wrong way.
  it('says a printer that is near but does not answer is not ready, and hangs up', async () => {
    const printer = fakePrinter()
    const { options } = endpointWith(async () => { throw Object.assign(new Error('lost'), { kind: 'lost' }) })
    expect(await connectForSetup(nearby(printer.device), options)).toEqual({ ok: false, reason: 'not-ready', message: "Walnut · 8987 is near, but isn't ready yet." })
    expect(printer.calls[printer.calls.length - 1]).toBe('disconnect')
  })

  it('says the connection dropped when the printer turns this device away, with no advertisement to say why', async () => {
    const printer = fakePrinter({ taken: true })
    const { options } = endpointWith(async () => session(200, {}).printer)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const result = connectForSetup(nearby(printer.device), options)
      await vi.advanceTimersByTimeAsync(TAKEN_RETRY_MS + 500)
      expect(await result).toEqual({ ok: false, reason: 'dropped', message: 'The Bluetooth connection to Walnut · 8987 dropped.' })
    } finally {
      vi.useRealTimers()
    }
    expect(printer.calls.filter(c => c === 'connect')).toHaveLength(2)
  })

  it('reports endpoint startup failures before touching the radio', async () => {
    const printer = fakePrinter()
    const result = await connectForSetup(nearby(printer.device), { endpoint: async () => { throw new Error('relay unavailable') } })
    expect(result).toEqual({ ok: false, reason: 'unreachable', message: "Couldn't start this page's connection: relay unavailable" })
    expect(printer.calls).toEqual([])
  })
})

describe('the code', () => {
  it('is carried plain and shown grouped', () => {
    expect(plainCode(' f6\tq\nt dh ')).toBe('F6QTDH')
    expect(groupedCode('F6QTDH')).toBe('F6Q TDH')
    expect(groupedCode('too-short')).toBe('TOO-SHORT')
  })
})

/** A clock the fake sleeps move on. */
function clock (start = 1_000_000) {
  let t = start
  return {
    now: () => t,
    advance: (ms: number) => { t += ms },
    sleep: vi.fn<[number], Promise<void>>(async (ms) => { t += ms })
  }
}

describe('connectForSetup while the state is not decided (KAN-1504)', () => {
  /** A gateway whose answers come from a list, the last one repeating. */
  function sequence (bodies: unknown[]) {
    const gateway = session(200, bodies[0])
    let n = 0
    gateway.printer.fetch = vi.fn(async () => ({
      status: 200,
      headers: ['content-type', 'application/json'],
      body: bytes(bodies[Math.min(n++, bodies.length - 1)])
    })) as never
    return gateway
  }

  const early = { ...completeState, steps: { ...completeState.steps, language: { ...completeState.steps.language, status: 'pending' } } }

  it('accepts complete with language pending after at most 15 seconds', async () => {
    const gateway = sequence([{ result: early }])
    const { options } = endpointWith(async () => gateway.printer)
    const { now, sleep } = clock()
    const start = now()
    const result = await connectForSetup(nearby(fakePrinter().device), { ...options, sleep, now })
    expect(result).toEqual({ ok: false, reason: 'set-up', message: 'Walnut · 8987 is set up already.' })
    expect(now() - start).toBe(15000)
  })

  it('takes it as complete at once when its language turns done, at the first read after 5 seconds', async () => {
    const c = clock()
    const start = c.now()
    const gateway = sequence([{ result: early }])
    gateway.printer.fetch = vi.fn(async () => ({
      status: 200,
      headers: ['content-type', 'application/json'],
      body: bytes({ result: c.now() - start >= 5000 ? completeState : early })
    })) as never
    const { options } = endpointWith(async () => gateway.printer)
    const result = await connectForSetup(nearby(fakePrinter().device), { ...options, sleep: c.sleep, now: c.now })
    expect(result).toMatchObject({ ok: false, reason: 'set-up' })
    // It is read every 2 seconds.
    expect(c.now() - start).toBe(6000)
  })

  it('counts those 15 seconds from the first such answer, across redials', async () => {
    const gateway = sequence([{ result: early }])
    const c = clock()
    const { options } = endpointWith(async () => gateway.printer)
    const settle = { from: c.now() - 11000, pending: false, completeFrom: c.now() - 11000 }
    const start = c.now()
    const result = await connectForSetup(nearby(fakePrinter().device), { ...options, sleep: c.sleep, now: c.now, settle })
    expect(result).toMatchObject({ ok: false, reason: 'set-up' })
    expect(c.now() - start).toBe(4000)
  })

  it('pending, then unknown, then new: reads again and then succeeds', async () => {
    const gateway = sequence([{ result: { state: 'pending' } }, { result: { state: 'unknown' } }, { result: newState }])
    const { options } = endpointWith(async () => gateway.printer)
    const { now, sleep } = clock()
    const result = await connectForSetup(nearby(fakePrinter().device), { ...options, sleep, now })
    expect(result.ok).toBe(true)
    expect(sleep).toHaveBeenCalledTimes(2)
  })

  it('an unrecognised value that never settles ends in not ready, within a bound', async () => {
    const gateway = sequence([{ result: { ...newState, state: 'migrating' } }])
    const { options } = endpointWith(async () => gateway.printer)
    const { now, sleep } = clock()
    const result = await connectForSetup(nearby(fakePrinter().device), { ...options, sleep, now })
    expect(result).toMatchObject({ ok: false, reason: 'not-ready' })
    expect(sleep.mock.calls.length).toBeLessThanOrEqual(30)
    expect(gateway.printer.close).toHaveBeenCalled()
  })

  it('waits up to 12 minutes for pending, not 30 s', async () => {
    const gateway = sequence([{ result: { state: 'pending' } }])
    const { options } = endpointWith(async () => gateway.printer)
    const { now, sleep } = clock()
    const result = await connectForSetup(nearby(fakePrinter().device), { ...options, sleep, now })
    expect(result).toMatchObject({ ok: false, reason: 'not-ready' })
    const waited = sleep.mock.calls.reduce((sum, [ms]) => sum + ms, 0)
    expect(waited).toBeGreaterThanOrEqual(11 * 60 * 1000)
    expect(waited).toBeLessThanOrEqual(13 * 60 * 1000)
  })

  it('switches to the pending cap when pending arrives during the unknown window', async () => {
    const bodies: unknown[] = Array.from({ length: 5 }, () => ({ result: { state: 'unknown' } }))
    bodies.push({ result: { state: 'pending' } })
    const gateway = sequence(bodies)
    const { options } = endpointWith(async () => gateway.printer)
    const { now, sleep } = clock()
    await connectForSetup(nearby(fakePrinter().device), { ...options, sleep, now })
    expect(sleep.mock.calls.reduce((sum, [ms]) => sum + ms, 0)).toBeGreaterThan(60 * 1000)
  })

  it('stops waiting and hangs up at once when aborted', async () => {
    const gateway = sequence([{ result: { state: 'pending' } }])
    const { options } = endpointWith(async () => gateway.printer)
    const controller = new AbortController()
    const { now } = clock()
    const sleep = vi.fn<[number], Promise<void>>(async () => { controller.abort() })
    const printer = fakePrinter()
    const result = await connectForSetup(nearby(printer.device), { ...options, sleep, now, signal: controller.signal })
    expect(result).toMatchObject({ ok: false })
    expect(sleep).toHaveBeenCalledTimes(1)
    expect(gateway.printer.close).toHaveBeenCalled()
    expect(printer.calls[printer.calls.length - 1]).toBe('disconnect')
  })

  it('counts the time the reads take, not only the sleeps', async () => {
    const gateway = sequence([{ result: { state: 'unknown' } }])
    const c = clock()
    gateway.printer.fetch = vi.fn(async () => {
      c.advance(10_000)
      return { status: 200, headers: ['content-type', 'application/json'], body: bytes({ result: { state: 'unknown' } }) }
    }) as never
    const { options } = endpointWith(async () => gateway.printer)
    const result = await connectForSetup(nearby(fakePrinter().device), { ...options, sleep: c.sleep, now: c.now })
    expect(result).toMatchObject({ ok: false, reason: 'not-ready' })
    // 10 s of reading per round: the 30 s cap is reached in about 2 rounds, not 15.
    expect(c.sleep.mock.calls.length).toBeLessThanOrEqual(3)
  })

  it('carries the cap across redials: a redial never restarts it', async () => {
    const gateway = sequence([{ result: { state: 'pending' } }])
    const c = clock()
    const { options } = endpointWith(async () => gateway.printer)
    // The first stretch began 11 min 55 s ago.
    const settle = { from: c.now() - (11 * 60 + 55) * 1000, pending: true }
    const result = await connectForSetup(nearby(fakePrinter().device), { ...options, sleep: c.sleep, now: c.now, settle })
    expect(result).toMatchObject({ ok: false, reason: 'not-ready' })
    expect(c.sleep.mock.calls.length).toBeLessThanOrEqual(4)
    expect(settle.pending).toBe(true)
  })

  it('records when the printer first answered undecided, and whether it said pending, for the caller', async () => {
    const gateway = sequence([{ result: { state: 'pending' } }, { result: newState }])
    const c = clock()
    const { options } = endpointWith(async () => gateway.printer)
    const settle: { from: number | null, pending: boolean } = { from: null, pending: false }
    const result = await connectForSetup(nearby(fakePrinter().device), { ...options, sleep: c.sleep, now: c.now, settle })
    expect(result.ok).toBe(true)
    expect(settle).toEqual({ from: 1_000_000, pending: true })
  })
})

describe('abortableSleep', () => {
  it('leaves no abort listener behind after many waits, and ends early on abort', async () => {
    vi.useFakeTimers()
    try {
      const listeners = new Set<unknown>()
      let added = 0
      const signal = {
        aborted: false,
        addEventListener: (_: string, fn: unknown) => { listeners.add(fn); added++ },
        removeEventListener: (_: string, fn: unknown) => { listeners.delete(fn) }
      } as unknown as AbortSignal
      for (let i = 0; i < 150; i++) {
        const wait = abortableSleep(2000, signal)
        await vi.advanceTimersByTimeAsync(2000)
        await wait
      }
      expect(added).toBe(150)
      expect(listeners.size).toBe(0)
      expect(vi.getTimerCount()).toBe(0)

      const real = new AbortController()
      let ended = false
      const long = abortableSleep(60_000, real.signal).then(() => { ended = true })
      real.abort()
      await long
      expect(ended).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
