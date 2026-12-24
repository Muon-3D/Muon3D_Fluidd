import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RequestExpired } from '@/services/managed-transport/types'
import { browserEndpoint, postOnce } from '../iroh'

// KAN-12607: an emergency stop on a connection of its own, over one named route, beside whatever the page holds.

const binding = vi.hoisted(() => ({
  init: vi.fn(),
  create: vi.fn(),
  connect: vi.fn(),
  fetch: vi.fn(),
  close: vi.fn(),
  closeEndpoint: vi.fn()
}))
vi.mock('../vendor/muon-link-web/2c5e3b1/muon_link_web.js', () => ({ default: binding.init, MuonEndpoint: { create: binding.create } }))

const RELAY = 'https://relay.example.test'
const STOP = '/printer/emergency_stop'
const ok = { status: 200, headers: [], body: new TextEncoder().encode('{"result":"ok"}') }

beforeEach(async () => {
  binding.create.mockResolvedValue({ endpointId: () => 'browser', secretKey: () => new Uint8Array(32).fill(7), connect: binding.connect, close: binding.closeEndpoint })
  binding.connect.mockResolvedValue({ printerId: () => 'hazel', fetch: binding.fetch, close: binding.close })
  binding.fetch.mockResolvedValue(ok)
  await browserEndpoint(RELAY)
})
afterEach(() => { vi.clearAllMocks() })

describe('postOnce', () => {
  it('dials the route it was given on the tab\'s own endpoint, posts, and hangs up', async () => {
    // Another relay address must not replace the endpoint the page's own connections are on.
    const response = await postOnce('https://other-relay.test', 'hazel', 'cloud', STOP, new AbortController().signal)
    await expect(response.json()).resolves.toEqual({ result: 'ok' })
    expect(binding.connect).toHaveBeenCalledWith('hazel', 'cloud')
    expect(binding.fetch).toHaveBeenCalledWith('POST', STOP, [], new Uint8Array())
    expect(binding.close).toHaveBeenCalledOnce()
    expect(binding.closeEndpoint).not.toHaveBeenCalled()
  })

  it('sends nothing when it only connects after the stop was given up on', async () => {
    const abort = new AbortController()
    let connected: (printer: unknown) => void = () => {}
    binding.connect.mockReturnValue(new Promise(resolve => { connected = resolve }))
    const sending = expect(postOnce(RELAY, 'hazel', 'cloud', STOP, abort.signal)).rejects.toBeInstanceOf(RequestExpired)
    await new Promise(resolve => setTimeout(resolve, 0))
    abort.abort(new RequestExpired())
    connected({ fetch: binding.fetch, close: binding.close })
    await sending
    expect(binding.fetch).not.toHaveBeenCalled()
    expect(binding.close).toHaveBeenCalled()
  })

  it('hangs up at once when it is given up on, so nothing undelivered goes out later', async () => {
    const abort = new AbortController()
    binding.fetch.mockReturnValue(new Promise(() => { /* a dead path */ }))
    const sending = expect(postOnce(RELAY, 'hazel', 'bluetooth', STOP, abort.signal)).rejects.toBeInstanceOf(RequestExpired)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(binding.close).not.toHaveBeenCalled()
    abort.abort(new RequestExpired())
    await sending
    expect(binding.close).toHaveBeenCalled()
  })
})

describe('postOnce, asked right before it sends', () => {
  it.each([[true, 0], [false, 1]])('already confirmed: %s', async (confirmed, sends) => {
    await postOnce(RELAY, 'hazel', 'cloud', STOP, new AbortController().signal, undefined, () => confirmed).catch(() => {})
    expect(binding.fetch).toHaveBeenCalledTimes(sends)
    expect(binding.close).toHaveBeenCalled()
  })
})

describe('postOnce, saying that the request is leaving', () => {
  it('after the dial, as it is sent; never when the dial fails', async () => {
    const sending = vi.fn()
    binding.connect.mockRejectedValueOnce(new Error('unreachable'))
    await expect(postOnce(RELAY, 'hazel', 'cloud', STOP, new AbortController().signal, sending)).rejects.toThrow('unreachable')
    expect(sending).not.toHaveBeenCalled()
    await postOnce(RELAY, 'hazel', 'cloud', STOP, new AbortController().signal, sending)
    expect(sending).toHaveBeenCalledOnce()
    expect(sending.mock.invocationCallOrder[0]).toBeLessThan(binding.fetch.mock.invocationCallOrder[0])
  })
})
