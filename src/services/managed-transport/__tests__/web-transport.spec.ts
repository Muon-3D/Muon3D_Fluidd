/**
 * KAN-9628: the WebTransport printer transport. The gateway/1 framing is muon-link-web's (one codec, two carriers), so
 * these tests stand a fake session where the wasm's would be and check what this layer owns: which address is used,
 * that requests, upload progress and websocket messages pass through both ways, and when a session ends.
 */
import { describe, expect, it, vi } from 'vitest'
import { WebTransportPrinterTransport } from '../webTransport'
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

const connect = (dial: any, addrs = ['192.168.1.20']) =>
  WebTransportPrinterTransport.connect({ addrs, port: 7128, certHashes: HASHES, printerId: 'p1', dial, urlFor: wtUrl })

describe('connecting', () => {
  it('dials https://<ip>:<port>/muon/wt/1 with the pinned hashes and the printer id, and probes with a request', async () => {
    const relay = fakeRelay()
    const dial = vi.fn(async () => relay)
    const t = await connect(dial)
    expect(dial).toHaveBeenCalledWith('https://192.168.1.20:7128/muon/wt/1', HASHES, 'p1')
    expect(relay.fetch).toHaveBeenCalledWith('/server/info')
    expect(t.addr).toBe('192.168.1.20')
  })

  it('uses the first address that answers, closing the ones that did not', async () => {
    const dead = fakeRelay({ fetch: vi.fn(async () => { throw new Error('wt: handshake') }) })
    const live = fakeRelay()
    const dial = vi.fn()
      .mockResolvedValueOnce(dead)
      .mockResolvedValueOnce(live)
    const t = await connect(dial, ['10.42.0.9', '192.168.1.20'])
    expect(t.addr).toBe('192.168.1.20')
    expect(dead.close).toHaveBeenCalled()
    expect(live.close).not.toHaveBeenCalled()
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

  it('gives up on an address that never answers', async () => {
    const dial = vi.fn(() => new Promise<ManagedIrohRelay>(() => {}))
    await expect(WebTransportPrinterTransport.connect({
      addrs: ['192.168.1.20'], port: 7128, certHashes: HASHES, printerId: 'p1', dial, urlFor: wtUrl, timeoutMs: 20
    })).rejects.toThrow('wt: timed out')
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
    expect(relay.fetch).toHaveBeenLastCalledWith('/server/files/upload', init, progress)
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

  it('a refusal or one stream ending leaves the session up; a dead session ends it', async () => {
    const calls: Array<Error | Response> = [
      Object.assign(new Error('forbidden'), { status: 403 }),
      new Error('stream reset by peer: error 3'),
      new Error('wt: closed')
    ]
    const relay = fakeRelay()
    const t = await connect(async () => relay)
    relay.fetch = vi.fn(async () => { throw calls.shift() })
    await expect(t.fetch('/a')).rejects.toThrow('forbidden')
    await expect(t.fetch('/b')).rejects.toThrow('stream reset')
    expect(t.closed).toBe(false)
    await expect(t.fetch('/c')).rejects.toThrow('wt: closed')
    expect(t.closed).toBe(true)
    expect(relay.close).toHaveBeenCalled()
    await expect(t.fetch('/d')).rejects.toThrow('closed')
  })

  it('an aborted request does not end the session', async () => {
    const relay = fakeRelay()
    const t = await connect(async () => relay)
    const controller = new AbortController()
    controller.abort()
    relay.fetch = vi.fn(async () => { throw new DOMException('aborted', 'AbortError') })
    await expect(t.fetch('/x', { signal: controller.signal })).rejects.toThrow()
    expect(t.closed).toBe(false)
  })
})

describe('close', () => {
  it('closes the sockets and the session, once', async () => {
    const relay = fakeRelay()
    const t = await connect(async () => relay)
    const socket = await t.openWebSocket('/websocket')
    const closed = vi.fn()
    socket.addEventListener('close', closed)
    t.close()
    t.close()
    expect(closed).toHaveBeenCalledTimes(1)
    expect(relay.close).toHaveBeenCalledTimes(1)
    await expect(t.openWebSocket('/websocket')).rejects.toThrow('closed')
  })
})
