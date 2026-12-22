/** KAN-9628: the emergency stop, a print start and an upload go at once, and hold the camera back while under way. */
import { describe, expect, it, vi } from 'vitest'
import { WebTransportPrinterTransport } from '../webTransport'
import { camerasHeld, SOCKET_HOLD_MS } from '../priority'
import { wtUrl } from '@/services/muon-cloud/wt'

async function open () {
  const answers: Array<() => void> = []
  const asked: string[] = []
  const sent: string[] = []
  const relay = {
    fetch: vi.fn((path: string) => {
      asked.push(path)
      // A camera picture that never arrives.
      if (path.startsWith('/webcam')) return new Promise<Response>(() => {})
      if (path === '/server/info') return Promise.resolve(new Response('{}'))
      return new Promise<Response>(resolve => answers.push(() => resolve(new Response('{}'))))
    }),
    openWebSocket: vi.fn(async () => ({ readyState: 1, send: (d: string) => { sent.push(d) }, close: () => {}, addEventListener: () => {} })),
    close: vi.fn()
  }
  const transport = await WebTransportPrinterTransport.connect({ printerId: 'p1', target: { addrs: ['192.168.1.20'], port: 7128, certHashes: [] }, dial: async () => relay, urlFor: wtUrl })
  return { transport, answers, asked, sent }
}

describe('priority over the session', () => {
  it.each(['/printer/emergency_stop', '/printer/print/start', '/server/files/upload'])('%s goes out while a picture hangs, and holds the camera until answered', async path => {
    const t = await open()
    t.transport.fetch('/webcam/?action=snapshot').catch(() => {})
    const done = t.transport.fetch(path, { method: 'POST' })
    await Promise.resolve()
    expect(t.asked).toContain(path)
    expect(camerasHeld()).toBe(true)
    t.answers[0]()
    await done
    expect(camerasHeld()).toBe(false)
  })

  it('an ordinary request holds nothing', async () => {
    const t = await open()
    const done = t.transport.fetch('/server/files/list')
    await Promise.resolve()
    expect(camerasHeld()).toBe(false)
    t.answers[0]()
    await done
  })

  it('a stop sent over the socket is sent at once and holds the camera for a moment', async () => {
    const t = await open()
    const socket = await t.transport.openWebSocket('/websocket')
    vi.useFakeTimers()
    socket.send('{"jsonrpc":"2.0","method":"printer.info","id":1}')
    expect(camerasHeld()).toBe(false)
    socket.send('{"jsonrpc":"2.0","method":"printer.emergency_stop","id":2}')
    expect(t.sent).toHaveLength(2)
    expect(camerasHeld()).toBe(true)
    vi.advanceTimersByTime(SOCKET_HOLD_MS)
    expect(camerasHeld()).toBe(false)
    vi.useRealTimers()
  })
})
