/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9628: the page asks the vendored muon-link-web for `PrinterSession.connectWebTransport`. A build without it (the
 * one vendored today) leaves the route off; one with it is dialled with the URL, the pinned hashes and the printer id.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dialWebTransport, webTransportAvailable } from '../iroh'

// An old Bluetooth drop is recorded for the printer the whole time (see the last test).
const link = vi.hoisted(() => ({ dropped: null as string | null }))
vi.mock('@/services/muon-ble/link', async (orig) => ({ ...(await orig<object>()), bluetoothDropped: () => link.dropped }))

const wasm = vi.hoisted(() => ({ session: undefined as undefined | { connectWebTransport?: (...a: unknown[]) => Promise<unknown> } }))
vi.mock('../vendor/muon-link-web/8d40fca/muon_link_web.js', () => ({
  default: vi.fn(async () => {}),
  get PrinterSession () { return wasm.session },
  MuonEndpoint: { create: vi.fn() }
}))

beforeEach(() => { wasm.session = undefined; link.dropped = null })
afterEach(() => { delete (window as any).WebTransport })

describe('webTransportAvailable', () => {
  it('is false without WebTransport in the browser', async () => {
    wasm.session = { connectWebTransport: vi.fn() }
    expect(await webTransportAvailable()).toBe(false)
  })
  it('is false with the vendored build that has no connectWebTransport', async () => {
    Object.assign(window, { WebTransport: class {} })
    wasm.session = {}
    expect(await webTransportAvailable()).toBe(false)
  })
  it('is true with both', async () => {
    Object.assign(window, { WebTransport: class {} })
    wasm.session = { connectWebTransport: vi.fn() }
    expect(await webTransportAvailable()).toBe(true)
  })
})

describe('dialWebTransport', () => {
  it('rejects "wt: unsupported" without the build', async () => {
    await expect(dialWebTransport('https://192.168.1.20:7128/muon/wt/1', ['h'], 'p1')).rejects.toThrow('wt: unsupported')
  })
  it('passes the url, hashes and printer id, and wraps the session as the relay adapter', async () => {
    const printer = {
      printerId: () => 'p1',
      fetch: vi.fn(async () => ({ status: 200, headers: ['content-type', 'application/json'], body: new TextEncoder().encode('{"ok":1}') })),
      openWebSocket: vi.fn(),
      close: vi.fn()
    }
    const connect = vi.fn(async () => printer)
    wasm.session = { connectWebTransport: connect }
    const relay = await dialWebTransport('https://192.168.1.20:7128/muon/wt/1', ['h1', 'h2'], 'p1')
    expect(connect).toHaveBeenCalledWith('https://192.168.1.20:7128/muon/wt/1', ['h1', 'h2'], 'p1')
    const response = await relay.fetch('/server/info')
    expect(await response.json()).toEqual({ ok: 1 })
    expect(printer.fetch).toHaveBeenCalledWith('GET', '/server/info', [], expect.any(Uint8Array))
    relay.close()
    expect(printer.close).toHaveBeenCalled()
  })

  it('is not refused for an old Bluetooth drop recorded for that printer', async () => {
    link.dropped = 'the link went away'
    const printer = {
      printerId: () => 'p1',
      fetch: vi.fn(async () => ({ status: 200, headers: [], body: new Uint8Array() })),
      openWebSocket: vi.fn(async () => ({ next: () => new Promise(() => {}), send: vi.fn(), close: vi.fn() })),
      close: vi.fn()
    }
    wasm.session = { connectWebTransport: vi.fn(async () => printer) }
    const relay = await dialWebTransport('https://192.168.1.20:7128/muon/wt/1', ['h'], 'p1')
    expect((await relay.fetch('/server/info')).status).toBe(200)
    await relay.openWebSocket('/websocket')
    expect(printer.openWebSocket).toHaveBeenCalled()
  })
})
