/** KAN-14154: while a stop makes a connection of its own to an address, the page starts none there and lets go of one that hangs. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebSocketClient } from '../socketClient'

const tokens = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { accessOneshotTokenGet: tokens.get } }))

const URL_HERE = 'ws://printer/websocket'

class FakeSocket {
  static all: FakeSocket[] = []
  readyState = 0
  private readonly listeners = new Map<string, Array<(event: any) => void>>()
  constructor (readonly url: string) { FakeSocket.all.push(this) }
  send () {}
  close () { this.readyState = 3 }
  addEventListener (type: string, listener: (event: any) => void) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]) }
  open () { this.readyState = 1; this.listeners.get('open')?.forEach(l => l({})) }
}

let client: WebSocketClient
const states = () => FakeSocket.all.map(s => s.readyState)
const past = (ms: number) => vi.advanceTimersByTimeAsync(ms)
/** The stop's own connection, still being made until `ends` is called. */
const stop = () => {
  let ends!: () => void
  return { over: new Promise<void>(resolve => { ends = resolve }), ends: () => ends() }
}

beforeEach(async () => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  FakeSocket.all = []
  tokens.get.mockReset()
  tokens.get.mockResolvedValue({ data: { result: 'token' } })
  vi.stubGlobal('WebSocket', FakeSocket)
  const state = { socket: {}, files: {} }
  client = new WebSocketClient({ url: URL_HERE, store: { state, dispatch: vi.fn(async () => {}), commit: vi.fn() }, reconnectEnabled: true, reconnectInterval: 1000 } as never)
  await client.connect()
})
afterEach(() => {
  client.close()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('makeWay', () => {
  it('lets go of an attempt there that hangs, at once, and tries again right after the stop\'s own', async () => {
    const own = stop()
    await past(1500)
    client.makeWay(URL_HERE, own.over, 1000)
    expect(states()).toEqual([3])
    await past(5000)
    expect(FakeSocket.all).toHaveLength(1)
    own.ends()
    await past(0)
    expect(states()).toEqual([3, 0])
  })

  it('goes again without waiting for its next turn, once the stop\'s own has opened', async () => {
    const own = stop()
    await past(1500)
    client.makeWay(URL_HERE, own.over, 1000)
    await past(20)
    own.ends()
    await past(0)
    expect(states()).toEqual([3, 0])
  })

  it('a younger one stays until it has hung for that long', async () => {
    const own = stop()
    await past(400)
    client.makeWay(URL_HERE, own.over, 1000)
    await past(500)
    expect(states()).toEqual([0])
    await past(150)
    expect(states()).toEqual([3])
    own.ends()
  })

  it('one that hangs though the page has started another since is let go of too', async () => {
    client.connect(URL_HERE)
    await past(1500)
    expect(states()).toEqual([0, 0])
    const own = stop()
    client.makeWay(URL_HERE, own.over, 1000)
    expect(states()).toEqual([3, 3])
    own.ends()
    await past(0)
    expect(states()).toEqual([3, 3, 0])
  })

  it('a younger one that opens is the page\'s connection as ever', async () => {
    const own = stop()
    client.makeWay(URL_HERE, own.over, 1000)
    await past(300)
    FakeSocket.all[0].open()
    await past(5000)
    expect(states()).toEqual([1])
    own.ends()
  })

  it('an open one is never closed for it', async () => {
    FakeSocket.all[0].open()
    await past(3000)
    const own = stop()
    client.makeWay(URL_HERE, own.over, 1000)
    await past(3000)
    own.ends()
    await past(3000)
    expect(states()).toEqual([1])
  })

  it('nor is one to another address, or any where closing it gains nothing', async () => {
    await past(1500)
    const own = stop()
    client.makeWay('ws://elsewhere/websocket', own.over, 1000)
    client.makeWay(URL_HERE, own.over, null)
    await past(3000)
    expect(states()).toEqual([0])
    own.ends()
  })

  it('an attempt due meanwhile waits, and goes with a token of its own afterwards', async () => {
    client.close()
    await past(0)
    const own = stop()
    client.makeWay(URL_HERE, own.over, 1000)
    client.connect(URL_HERE)
    await past(2000)
    expect(FakeSocket.all).toHaveLength(1)
    const asked = tokens.get.mock.calls.length
    own.ends()
    await past(0)
    expect(states()).toEqual([3, 0])
    expect(tokens.get.mock.calls.length).toBe(asked + 1)
  })

  it('one to another address does not wait', async () => {
    const own = stop()
    client.makeWay(URL_HERE, own.over, 1000)
    await client.connect('ws://elsewhere/websocket')
    expect(FakeSocket.all.map(s => s.url.split('?')[0])).toEqual([URL_HERE, 'ws://elsewhere/websocket'])
    own.ends()
  })

  it('a page that has moved on meanwhile opens nothing there afterwards', async () => {
    client.close()
    const own = stop()
    client.makeWay(URL_HERE, own.over, 1000)
    client.connect(URL_HERE)
    await past(100)
    client.close()
    own.ends()
    await past(5000)
    expect(FakeSocket.all).toHaveLength(1)
  })
})
