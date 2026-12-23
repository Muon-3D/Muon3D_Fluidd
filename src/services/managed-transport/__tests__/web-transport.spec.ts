/**
 * KAN-9628: the WebTransport printer transport. The gateway/1 framing is muon-link-web's (one codec, two carriers), so
 * these tests stand a fake session where the wasm's would be and check what this layer owns: which address is used,
 * that requests, upload progress and websocket messages pass through both ways, and when a session ends.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebTransportPrinterTransport } from '../webTransport'
import { RequestExpired } from '../types'
import type { ManagedIrohRelay, PrinterSocket } from '../types'
import { wtUrl } from '@/services/muon-cloud/wt'

const HASHES = ['A'.repeat(43) + '=', 'B'.repeat(43) + '=']

class FakeSocket implements PrinterSocket {
  readyState = 1
  sent: string[] = []
  private readonly listeners = new Map<string, Array<(e: any) => void>>()
  send (data: string) { this.sent.push(data) }
  close () { this.readyState = 3; this.emit('close', { code: 1000 }) }
  addEventListener (type: string, l: (e: any) => void) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), l]) }
  emit (type: string, event: any) { for (const l of this.listeners.get(type) ?? []) l(event) }
}

function fakeRelay (over: Partial<ManagedIrohRelay> = {}): ManagedIrohRelay & { sockets: FakeSocket[] } {
  const sockets: FakeSocket[] = []
  return {
    sockets,
    fetch: vi.fn(async () => new Response('{}', { status: 200 })),
    openWebSocket: vi.fn(async () => { const s = new FakeSocket(); sockets.push(s); return s }),
    close: vi.fn(),
    ...over
  } as ManagedIrohRelay & { sockets: FakeSocket[] }
}

const target = (addrs = ['192.168.1.20']) => ({ addrs, port: 7128, certHashes: HASHES })
const connect = (dial: any, addrs = ['192.168.1.20'], extra: Record<string, unknown> = {}) =>
  WebTransportPrinterTransport.connect({ printerId: 'p1', target: target(addrs), dial, urlFor: wtUrl, backoffMs: () => 0, ...extra })
const lost = () => Object.assign(new Error('wt: closed'), { kind: 'lost' })

describe('connecting', () => {
  it('dials https://<ip>:<port>/muon/wt/1 with the pinned hashes and the printer id, and probes with a request', async () => {
    const relay = fakeRelay()
    const dial = vi.fn(async () => relay)
    const t = await connect(dial)
    expect(dial).toHaveBeenCalledWith('https://192.168.1.20:7128/muon/wt/1', HASHES, 'p1')
    expect(relay.fetch).toHaveBeenCalledWith('/server/info')
    expect(t.addr).toBe('192.168.1.20')
  })

  it('races the addresses: the first whose dial and probe succeed wins, whatever the order, and the loser is closed', async () => {
    const slow = fakeRelay()
    const fast = fakeRelay()
    let releaseSlow!: () => void
    const dial = vi.fn(async (url: string) => {
      if (url.includes('10.0.0.5')) { await new Promise<void>(resolve => { releaseSlow = resolve }); return slow }
      return fast
    })
    const t = await connect(dial, ['10.0.0.5', '192.168.1.20'])
    expect(t.addr).toBe('192.168.1.20')
    expect(dial).toHaveBeenCalledTimes(2)
    releaseSlow()
    await vi.waitFor(() => expect(slow.close).toHaveBeenCalled())
    expect(fast.close).not.toHaveBeenCalled()
  })

  it('an address that dials but fails the probe is closed, and another is used', async () => {
    const dead = fakeRelay({ fetch: vi.fn(async () => { throw new Error('wt: handshake') }) })
    const live = fakeRelay()
    const dial = vi.fn(async (url: string) => (url.includes('10.42.0.9') ? dead : live))
    const t = await connect(dial, ['10.42.0.9', '192.168.1.20'])
    expect(t.addr).toBe('192.168.1.20')
    expect(dead.close).toHaveBeenCalled()
  })

  it('never dials an address that is not a private IPv4', async () => {
    const dial = vi.fn()
    await expect(connect(dial, ['8.8.8.8', 'muon.local', '[fe80::1]'])).rejects.toThrow('wt: no address')
    expect(dial).not.toHaveBeenCalled()
  })

  it('rejects with the last error when nothing answers', async () => {
    const dial = vi.fn(async () => { throw new Error('wt: refused') })
    await expect(connect(dial, ['192.168.1.20', '192.168.1.21'])).rejects.toThrow('wt: refused')
    expect(dial).toHaveBeenCalledTimes(2)
  })

  it('has one budget for all addresses, and closes a session that comes up after it', async () => {
    const late = fakeRelay()
    let arrive!: () => void
    const dial = vi.fn(() => new Promise<ManagedIrohRelay>(resolve => { arrive = () => resolve(late) }))
    const started = Date.now()
    await expect(connect(dial, ['192.168.1.20', '192.168.1.21'], { budgetMs: 30 })).rejects.toThrow('wt: timed out')
    expect(Date.now() - started).toBeLessThan(500)
    arrive()
    await vi.waitFor(() => expect(late.close).toHaveBeenCalled())
  })
})

describe('carrying requests', () => {
  it('passes a fetch and its upload progress through', async () => {
    const progress = vi.fn()
    const relay = fakeRelay({
      fetch: vi.fn(async (path: string, _init?: RequestInit, report?: (a: number, b: number) => void) => {
        if (path === '/server/files/upload') { report?.(0, 4); report?.(4, 4) }
        return new Response('ok', { status: 201 })
      })
    })
    const t = await connect(async () => relay)
    const init = { method: 'POST', body: 'G28\n' }
    const response = await t.fetch('/server/files/upload', init, progress)
    expect(response.status).toBe(201)
    expect(progress.mock.calls).toEqual([[0, 4], [4, 4]])
    expect(relay.fetch).toHaveBeenLastCalledWith('/server/files/upload', init, expect.any(Function))
  })

  it('carries websocket messages both ways', async () => {
    const relay = fakeRelay()
    const t = await connect(async () => relay)
    const socket = await t.openWebSocket('/websocket')
    const got: string[] = []
    socket.addEventListener('message', e => got.push(e.data))
    socket.send('{"method":"printer.info"}')
    ;(relay.sockets[0] as FakeSocket).emit('message', { data: '{"result":1}' })
    expect(relay.sockets[0].sent).toEqual(['{"method":"printer.info"}'])
    expect(got).toEqual(['{"result":1}'])
  })

  it('one stream failing (kind protocol), a stream reset or an abort leaves the session up', async () => {
    const relay = fakeRelay()
    const t = await connect(async () => relay)
    const controller = new AbortController()
    controller.abort()
    const errors = [
      Object.assign(new Error('stream failed'), { kind: 'protocol' }),
      new Error('stream reset by peer: error 3'),
      new DOMException('aborted', 'AbortError')
    ]
    for (const error of errors) {
      relay.fetch = vi.fn(async () => { throw error })
      await expect(t.fetch('/x', { signal: controller.signal })).rejects.toBe(error)
    }
    expect(relay.close).not.toHaveBeenCalled()
  })

  it('a refused request is an answer, not a dead session', async () => {
    const relay = fakeRelay({ fetch: vi.fn(async () => new Response('no', { status: 403 })) })
    const t = await connect(async () => relay)
    expect((await t.fetch('/server/files')).status).toBe(403)
    expect(relay.close).not.toHaveBeenCalled()
  })
})

describe('a dead session', () => {
  it('is kind "lost" or "wt: closed", is dropped, and the next request dials again from a fresh target', async () => {
    const first = fakeRelay()
    const second = fakeRelay()
    const dial = vi.fn()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second)
    const fresh = { addrs: ['192.168.1.99'], port: 7129, certHashes: [HASHES[1]] }
    const refresh = vi.fn(async () => fresh)
    const t = await connect(dial, ['192.168.1.20'], { refresh })
    first.fetch = vi.fn(async () => { throw lost() })
    await expect(t.fetch('/a')).rejects.toThrow('wt: closed')
    expect(first.close).toHaveBeenCalled()
    expect(t.closed).toBe(false)
    expect((await t.fetch('/b')).status).toBe(200)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(dial).toHaveBeenLastCalledWith('https://192.168.1.99:7129/muon/wt/1', [HASHES[1]], 'p1')
    expect(t.addr).toBe('192.168.1.99')
  })

  it('dials the last target when the service does not answer in time, not after it fails', async () => {
    const first = fakeRelay()
    const second = fakeRelay()
    const dial = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    const refresh = vi.fn(() => new Promise<never>(() => {}))
    const t = await connect(dial, ['192.168.1.20'], { refresh, refreshBudgetMs: 30 })
    first.fetch = vi.fn(async () => { throw lost() })
    await expect(t.fetch('/a')).rejects.toThrow()
    const at = Date.now()
    expect((await t.fetch('/b')).status).toBe(200)
    expect(Date.now() - at).toBeLessThan(1000)
    expect(dial).toHaveBeenLastCalledWith('https://192.168.1.20:7128/muon/wt/1', HASHES, 'p1')
  })

  it('the message alone ("wt: closed") is enough', async () => {
    const relay = fakeRelay()
    const dial = vi.fn(async () => relay)
    const t = await connect(dial)
    relay.fetch = vi.fn(async () => { throw new Error('wt: closed: stream open failed') })
    await expect(t.fetch('/a')).rejects.toThrow('wt: closed')
    expect(relay.close).toHaveBeenCalled()
  })

  it('closes its sockets, so the page opens one again, and that dials again', async () => {
    const first = fakeRelay()
    const second = fakeRelay()
    const dial = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    const t = await connect(dial)
    const socket = await t.openWebSocket('/websocket')
    const closed = vi.fn()
    socket.addEventListener('close', closed)
    first.fetch = vi.fn(async () => { throw lost() })
    await expect(t.fetch('/a')).rejects.toThrow()
    expect(closed).toHaveBeenCalled()
    await t.openWebSocket('/websocket')
    expect(second.openWebSocket).toHaveBeenCalled()
  })

  it('backs off between dials after a failure', async () => {
    const relay = fakeRelay()
    const dial = vi.fn()
      .mockResolvedValueOnce(relay)
      .mockRejectedValueOnce(new Error('wt: handshake'))
      .mockResolvedValueOnce(fakeRelay())
    const t = await connect(dial, ['192.168.1.20'], { backoffMs: () => 40 })
    relay.fetch = vi.fn(async () => { throw lost() })
    await expect(t.fetch('/a')).rejects.toThrow()
    await expect(t.fetch('/b')).rejects.toThrow('wt: handshake')
    const at = Date.now()
    await t.fetch('/c')
    expect(Date.now() - at).toBeGreaterThanOrEqual(30)
  })
})

describe('close', () => {
  it('closes the sockets and the session, once, and does not dial again', async () => {
    const relay = fakeRelay()
    const dial = vi.fn(async () => relay)
    const t = await connect(dial)
    const socket = await t.openWebSocket('/websocket')
    const closed = vi.fn()
    socket.addEventListener('close', closed)
    t.close()
    t.close()
    expect(closed).toHaveBeenCalledTimes(1)
    expect(relay.close).toHaveBeenCalledTimes(1)
    await expect(t.openWebSocket('/websocket')).rejects.toThrow('closed')
    expect(dial).toHaveBeenCalledTimes(1)
  })
})

describe('a printer that stops answering (KAN-12810)', () => {
  const opened = async (fetch: (path: string) => Promise<Response>) => {
    vi.useFakeTimers()
    let gone = false
    const relay = fakeRelay({ fetch: vi.fn(async (path: string) => (gone ? fetch(path) : new Response('{}'))) })
    const t = await connect(async () => relay)
    const socket = await t.openWebSocket('/websocket') as FakeSocket
    const closed = vi.fn()
    socket.addEventListener('close', closed)
    gone = true
    return { t, relay, socket, closed }
  }
  const never = () => new Promise<Response>(() => {})
  afterEach(() => { vi.useRealTimers() })

  it('is given up within 6 s of silence', async () => {
    const { relay, closed } = await opened(never)
    await vi.advanceTimersByTimeAsync(6_000)
    expect(closed).toHaveBeenCalled()
    expect(relay.close).toHaveBeenCalled()
  })

  it('is left alone while it talks, and while it answers a question', async () => {
    const talking = await opened(never)
    for (let i = 0; i < 10; i++) {
      await vi.advanceTimersByTimeAsync(1_000)
      talking.socket.emit('message', { data: '{}' })
    }
    expect(talking.closed).not.toHaveBeenCalled()
    talking.t.close()
    vi.useRealTimers()
    const quiet = await opened(async () => new Response('{}', { status: 403 }))
    await vi.advanceTimersByTimeAsync(20_000)
    expect(quiet.closed).not.toHaveBeenCalled()
  })

  it('is not taken down under an emergency stop on its way', async () => {
    const { t, closed } = await opened(never)
    t.fetch('/printer/emergency_stop', { method: 'POST' }).catch(() => {})
    await vi.advanceTimersByTimeAsync(20_000)
    expect(closed).not.toHaveBeenCalled()
  })
})

describe('a link that flaps', () => {
  afterEach(() => { vi.useRealTimers() })

  it('waits longer each time, until a session has lived 30 s', async () => {
    vi.useFakeTimers()
    let dials = 0
    let current!: { closed: boolean }
    const dial = async () => {
      dials += 1
      const relay = Object.assign(fakeRelay(), { closed: false })
      current = relay
      return relay
    }
    const waits: number[] = []
    const t = await connect(dial, ['192.168.1.20'], { backoffMs: (n: number) => { waits.push(n); return 0 } })
    const flap = async (after: number) => {
      await vi.advanceTimersByTimeAsync(after)
      current.closed = true
      await t.fetch('/server/info')
    }
    await flap(1_000)
    await flap(1_000)
    await flap(1_000)
    expect(waits).toEqual([1, 2, 3])
    await flap(31_000)
    expect(waits).toEqual([1, 2, 3])
    await flap(1_000)
    expect(waits).toEqual([1, 2, 3, 1])
    expect(dials).toBe(6)
  })
})

describe('the end of an old session, heard late', () => {
  afterEach(() => { vi.useRealTimers() })

  /** A request still out on the first session when it dies, and a second session with its socket open. */
  const redialled = async (init: RequestInit = {}) => {
    let fail!: (error: unknown) => void
    const first = fakeRelay()
    const second = fakeRelay()
    const dial = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    const t = await connect(dial)
    first.fetch = vi.fn(() => new Promise<Response>((resolve, reject) => { fail = reject }))
    const late = t.fetch('/late', init).catch(error => error)
    await vi.waitFor(() => expect(first.fetch).toHaveBeenCalled())
    first.fetch = vi.fn(async () => { throw lost() })
    await expect(t.fetch('/a')).rejects.toThrow('wt: closed')
    const socket = await t.openWebSocket('/websocket') as FakeSocket
    const closed = vi.fn()
    socket.addEventListener('close', closed)
    const got: string[] = []
    socket.addEventListener('message', e => got.push(e.data))
    const stillOpen = () => {
      socket.emit('message', { data: 'here' })
      expect(closed).not.toHaveBeenCalled()
      expect(socket.readyState).toBe(1)
      expect(got).toEqual(['here'])
      expect(second.close).not.toHaveBeenCalled()
      expect(t.live).toBe(true)
    }
    return { t, first, second, late, fail: () => fail(lost()), stillOpen }
  }

  it('a late "closed" from it leaves the new session\'s socket open, with its messages', async () => {
    const { late, fail, stillOpen } = await redialled()
    fail()
    await late
    stillOpen()
  })

  it('a request on it expiring late leaves the new session\'s socket open', async () => {
    const controller = new AbortController()
    const { late, fail, stillOpen } = await redialled({ signal: controller.signal })
    controller.abort(new RequestExpired())
    fail()
    await late
    stillOpen()
  })

  it('an emergency stop on the new session keeps its session and its answer', async () => {
    const { t, second, late, fail, stillOpen } = await redialled()
    let answer!: (response: Response) => void
    second.fetch = vi.fn(() => new Promise<Response>(resolve => { answer = resolve }))
    const stop = t.fetch('/printer/emergency_stop', { method: 'POST' })
    await vi.waitFor(() => expect(second.fetch).toHaveBeenCalled())
    fail()
    await late
    answer(new Response('"ok"'))
    expect(await (await stop).text()).toBe('"ok"')
    stillOpen()
  })

  it('a socket it hands over after it was dropped is closed, not kept', async () => {
    let arrive!: () => void
    const stale = new FakeSocket()
    const first = fakeRelay({ openWebSocket: vi.fn(() => new Promise<PrinterSocket>(resolve => { arrive = () => resolve(stale) })) })
    const dial = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(fakeRelay())
    const t = await connect(dial)
    const opening = t.openWebSocket('/websocket')
    await vi.waitFor(() => expect(first.openWebSocket).toHaveBeenCalled())
    first.fetch = vi.fn(async () => { throw lost() })
    await expect(t.fetch('/a')).rejects.toThrow()
    arrive()
    await expect(opening).rejects.toThrow('wt: closed')
    expect(stale.readyState).toBe(3)
  })

  it('an answer or a message from it is not the new session speaking', async () => {
    vi.useFakeTimers()
    let answer!: (response: Response) => void
    const first = fakeRelay()
    const second = fakeRelay()
    const dial = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    const t = await connect(dial)
    const old = await t.openWebSocket('/websocket') as FakeSocket
    first.fetch = vi.fn(() => new Promise<Response>(resolve => { answer = resolve }))
    const late = t.fetch('/late')
    await vi.advanceTimersByTimeAsync(0)
    first.fetch = vi.fn(async () => { throw lost() })
    await expect(t.fetch('/a')).rejects.toThrow()
    const socket = await t.openWebSocket('/websocket') as FakeSocket
    const closed = vi.fn()
    socket.addEventListener('close', closed)
    second.fetch = vi.fn(() => new Promise<Response>(() => {}))
    await vi.advanceTimersByTimeAsync(2_000)
    answer(new Response('{}'))
    await late
    old.emit('message', { data: '{}' })
    await vi.advanceTimersByTimeAsync(4_000)
    expect(closed).toHaveBeenCalled()
  })
})

describe('saying that a request is leaving', () => {
  it('after the redial, not before, and never when the dial fails', async () => {
    const order: string[] = []
    const first = Object.assign(fakeRelay(), { closed: false })
    const second = fakeRelay({
      fetch: vi.fn(async (path: string, _init?: RequestInit, _progress?: unknown, sending?: () => void) => {
        sending?.()
        order.push(path)
        return new Response('{}')
      })
    })
    const dial = vi.fn()
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce(new Error('wt: handshake'))
      .mockResolvedValueOnce(second)
    const t = await connect(dial)
    first.closed = true
    const sending = () => order.push('sending')
    await expect(t.fetch('/stop', undefined, undefined, sending)).rejects.toThrow('wt: handshake')
    expect(order).toEqual([])
    await t.fetch('/stop', undefined, undefined, sending)
    expect(order).toEqual(['/server/info', 'sending', '/stop'])
  })
})

describe('a stop left on a dropped session', () => {
  afterEach(() => { vi.useRealTimers() })

  it('does not keep the watch off the new one', async () => {
    vi.useFakeTimers()
    const never = () => new Promise<Response>(() => {})
    const first = Object.assign(fakeRelay(), { closed: false })
    const second = fakeRelay()
    const dial = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    const t = await connect(dial)
    first.fetch = vi.fn(never)
    t.fetch('/printer/emergency_stop', { method: 'POST' }).catch(() => {})
    await vi.advanceTimersByTimeAsync(0)
    first.closed = true
    const socket = await t.openWebSocket('/websocket') as FakeSocket
    const closed = vi.fn()
    socket.addEventListener('close', closed)
    second.fetch = vi.fn(never)
    await vi.advanceTimersByTimeAsync(6_000)
    expect(closed).toHaveBeenCalled()
  })
})

describe('leaving the page (KAN-12988)', () => {
  afterEach(() => { window.dispatchEvent(new Event('pageshow')) })

  it('closes the session and dials nothing until the page is shown again', async () => {
    const relay = fakeRelay()
    const dial = vi.fn(async () => relay)
    const t = await connect(dial)
    const socket = await t.openWebSocket('/websocket')
    window.dispatchEvent(new Event('pagehide'))
    expect(relay.close).toHaveBeenCalled()
    expect(socket.readyState).toBe(3)
    await expect(t.openWebSocket('/websocket')).rejects.toThrow('being left')
    expect(dial).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new Event('pageshow'))
    await t.fetch('/server/info')
    expect(dial).toHaveBeenCalledTimes(2)
    t.close()
  })
})
