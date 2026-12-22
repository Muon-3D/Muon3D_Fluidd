/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12442: a dropped socket to a plain address is retried for as long as the page is open. Another printer can have the
 * address by then, so who is there is asked before every return.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { WebSocketClient } from '../socketClient'

vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { accessOneshotTokenGet: vi.fn(async () => ({ data: { result: 't' } })) } }))

const opened: string[] = []
class FakeSocket {
  readyState = 1
  constructor (url: string) { opened.push(url) }
  addEventListener () {}
  send () {}
  close () {}
}
const store = () => ({ state: { socket: {}, files: {} }, dispatch: vi.fn(), commit: vi.fn() })
const PLAIN = 'ws://192.168.2.3/websocket'

beforeEach(() => { opened.length = 0; vi.useFakeTimers(); vi.stubGlobal('WebSocket', FakeSocket) })
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it.each([['same', 1, false], ['different', 0, false], ['silent', 0, true]] as const)('the printer there is %s', async (who, sockets, waits) => {
  const stillThere = vi.fn(async () => who)
  const client = new WebSocketClient({ url: PLAIN, reconnectEnabled: true, store: store(), stillThere } as never)
  client.reconnect()
  await vi.advanceTimersByTimeAsync(1500)
  expect(stillThere).toHaveBeenCalledWith(PLAIN)
  expect(opened).toHaveLength(sockets)
  // Nothing there: asked again later. Another printer there: never by itself.
  expect(client.retryPending).toBe(waits)
})

it('Try again on a waiting socket asks too', async () => {
  const stillThere = vi.fn(async () => 'different' as const)
  const client = new WebSocketClient({ url: PLAIN, reconnectEnabled: true, store: store(), stillThere } as never)
  client.reconnect()
  client.retryNow()
  await vi.advanceTimersByTimeAsync(10)
  expect(opened).toEqual([])
})

it('a secure socket goes back as it always did', async () => {
  const stillThere = vi.fn()
  const client = new WebSocketClient({ url: 'wss://abcdefghijklmnopqrst.muonlan.net/websocket', reconnectEnabled: true, store: store(), stillThere } as never)
  client.reconnect()
  await vi.advanceTimersByTimeAsync(1500)
  expect(stillThere).not.toHaveBeenCalled()
  expect(opened).toEqual(['wss://abcdefghijklmnopqrst.muonlan.net/websocket?token=t'])
})
