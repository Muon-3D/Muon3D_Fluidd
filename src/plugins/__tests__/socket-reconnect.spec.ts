import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrinterSocket } from '@/services/managed-transport'

// eslint-disable-next-line import/first
import { WebSocketClient } from '../socketClient'
import { headStatus } from '@/services/control/safe-move'
import { beingOpened } from '@/services/connection/being-opened'

const tokens = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { accessOneshotTokenGet: tokens.get } }))

/** A socket the test drives: it opens, talks and closes when told to. */
class FakeSocket implements PrinterSocket {
  readyState = 0
  closedByClient = false
  private readonly listeners = new Map<string, Array<(event: any) => void>>()

  send () {}

  close () {
    this.closedByClient = true
  }

  addEventListener (type: string, listener: (event: any) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  emit (type: string, event: any = {}) {
    if (type === 'open') this.readyState = 1
    if (type === 'close') this.readyState = 3
    this.listeners.get(type)?.forEach(listener => listener(event))
  }

  message () {
    this.emit('message', { data: JSON.stringify({ jsonrpc: '2.0', method: 'notify_proc_stat_update', params: [{}] }) })
  }
}

function fakeStore () {
  const state = {
    socket: { disconnecting: false, connecting: false, open: false, stalled: false },
    files: { download: false }
  }
  return {
    state,
    dispatch: vi.fn(async (name: string, payload?: any) => {
      if (name === 'socket/onSocketConnecting') state.socket.connecting = payload
      if (name === 'socket/onSocketOpen') state.socket.open = payload
    }),
    commit: vi.fn((name: string, payload?: any) => {
      if (name === 'socket/setSocketOpen') state.socket.open = payload
      if (name === 'socket/setSocketStalled') state.socket.stalled = payload
    })
  }
}

let sockets: FakeSocket[] = []
let clients: WebSocketClient[] = []

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0.5) // no jitter: 0.8 + 0.5 * 0.4 = 1
  sockets = []
  tokens.get.mockReset()
  tokens.get.mockResolvedValue({ data: { result: 'token' } })
  vi.stubGlobal('WebSocket', vi.fn(() => {
    const socket = new FakeSocket()
    sockets.push(socket)
    return socket
  }))
})

afterEach(() => {
  // Every client listens for the network coming back: stop the old ones.
  for (const c of clients) c.close()
  clients = []
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function lanClient () {
  const store = fakeStore()
  const client = new WebSocketClient({ url: 'ws://printer/websocket', store, reconnectEnabled: true, reconnectInterval: 1000 } as never)
  clients.push(client)
  return { client, store }
}

async function opened (client: WebSocketClient) {
  await client.connect()
  const socket = sockets[sockets.length - 1]
  socket.emit('open')
  return socket
}

describe('WebSocketClient reconnecting', () => {
  it('policy refusals prove liveness and never reconnect a socket', async () => {
    const { client } = lanClient()
    const socket = await opened(client)
    for (let i = 0; i < 120; i++) {
      await vi.advanceTimersByTimeAsync(1000)
      socket.emit('message', { data: JSON.stringify({ jsonrpc: '2.0', id: i, error: { code: 403, message: 'muon-link policy refused this request' } }) })
    }
    expect(socket.closedByClient).toBe(false)
    expect(sockets).toHaveLength(1)
  })
  it('purges unanswered requests and waits when reconnecting', async () => {
    const { client, store } = lanClient()
    const socket = await opened(client)
    client.emit('server.temperature_store', { dispatch: 'charts/initTempStore', wait: 'history' })
    expect(client.requests).toHaveLength(1)

    socket.emit('close', { code: 1006, reason: 'lost', wasClean: false })

    expect(client.requests).toHaveLength(0)
    expect(store.commit).toHaveBeenCalledWith('wait/setRemoveWait', 'history')
  })

  it('settles the promise of every request it drops, so nothing waits on an answer forever', async () => {
    // The in-flight G-code count (safe-move.ts) ends with these promises.
    const { client } = lanClient()
    const socket = await opened(client)
    const answer = client.emit('printer.gcode.script', { params: { script: 'G28' } })
    socket.emit('close', { code: 1006, reason: 'lost', wasClean: false })
    await expect(answer).resolves.toBeUndefined()
  })

  it('gives every pending request its own id', async () => {
    const { client } = lanClient()
    await opened(client)
    for (let i = 0; i < 50; i++) client.emit('server.info', {})
    expect(new Set(client.requests.map(r => r.id)).size).toBe(50)
  })

  it('marks the head position stale when a transport is released (a printer switch)', async () => {
    const { client } = lanClient()
    await opened(client)
    headStatus.fresh = true
    client.releaseTransportSocket()
    expect(headStatus.fresh).toBe(false)
  })

  it('retries a clean close it did not ask for, and tells the store it was not clean', async () => {
    // Moonraker closes cleanly when it reaps a quiet socket, and over Iroh
    // every close from the printer arrives as clean. Both used to end on
    // "No moonraker connection" with no retry.
    const { client, store } = lanClient()
    const socket = await opened(client)

    socket.emit('close', { code: 1000, reason: '', wasClean: true })
    expect(store.dispatch).toHaveBeenCalledWith('socket/onSocketClose', { code: 1000, reason: '', wasClean: false })
    expect(client.retryPending).toBe(true)

    await vi.advanceTimersByTimeAsync(1000)
    expect(sockets).toHaveLength(2)
  })

  it('says when its next try runs, and forgets it once that try has run', async () => {
    const { client } = lanClient()
    const socket = await opened(client)

    socket.emit('close', { code: 1006, reason: '', wasClean: false })
    const at = client.nextRetryAt
    expect(at).not.toBeNull()
    expect(at! - Date.now()).toBeGreaterThan(0)
    await vi.advanceTimersByTimeAsync(at! - Date.now() + 1)
    expect(client.nextRetryAt).toBeNull()
  })

  it('does not retry a close it asked for', async () => {
    const { client, store } = lanClient()
    const socket = await opened(client)

    client.close()
    socket.emit('close', { code: 1000, reason: '', wasClean: true })

    expect(store.dispatch).toHaveBeenCalledWith('socket/onSocketClose', { code: 1000, reason: '', wasClean: true })
    expect(client.retryPending).toBe(false)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(sockets).toHaveLength(1)
  })

  it('backs off from 1 s, doubling to 30 s, and never gives up', async () => {
    const { client } = lanClient()
    tokens.get.mockRejectedValue(new Error('Network Error'))
    await client.connect()

    const waits = [1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000, 30000]
    for (const [i, wait] of waits.entries()) {
      await vi.advanceTimersByTimeAsync(wait - 1)
      expect(tokens.get).toHaveBeenCalledTimes(i + 1)
      await vi.advanceTimersByTimeAsync(1)
      expect(tokens.get).toHaveBeenCalledTimes(i + 2)
    }
    expect(client.retryPending).toBe(true)
  })

  it('tries again at once when the network comes back, from the first step', async () => {
    const { client } = lanClient()
    tokens.get.mockRejectedValue(new Error('Network Error'))
    await client.connect()
    await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000)
    expect(tokens.get).toHaveBeenCalledTimes(4)

    window.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(0)
    expect(tokens.get).toHaveBeenCalledTimes(5)
    expect(client.nextDelay()).toBe(2000)
  })

  it('keeps the page during a short silence, and only says it is waiting', async () => {
    const { client, store } = lanClient()
    const socket = await opened(client)
    socket.message()
    const connectingBefore = store.dispatch.mock.calls.filter(c => c[0] === 'socket/onSocketConnecting' && c[1] === true).length

    await vi.advanceTimersByTimeAsync(20_500)
    expect(store.state.socket.stalled).toBe(true)
    expect(store.state.socket.open).toBe(true)
    expect(store.dispatch.mock.calls.filter(c => c[0] === 'socket/onSocketConnecting' && c[1] === true))
      .toHaveLength(connectingBefore)

    socket.message()
    expect(store.state.socket.stalled).toBe(false)
  })

  it('replaces a connection that has said nothing for 30 s, without waiting for its close', async () => {
    const { client, store } = lanClient()
    const socket = await opened(client)
    socket.message()

    await vi.advanceTimersByTimeAsync(30_000)
    expect(socket.closedByClient).toBe(true)
    expect(store.dispatch).toHaveBeenCalledWith('socket/onSocketClose', { code: 4000, reason: 'no messages', wasClean: false })

    // The dead socket's own close, when it finally comes, changes nothing.
    socket.emit('close', { code: 1006, reason: '', wasClean: false })
    await vi.advanceTimersByTimeAsync(1000)
    expect(sockets).toHaveLength(2)
  })

  it('keeps watching through a download, and replaces a socket that died during it', async () => {
    const { client, store } = lanClient()
    const socket = await opened(client)
    socket.message()

    // Quiet is expected while a file downloads: no replacement then...
    store.state.files.download = true
    await vi.advanceTimersByTimeAsync(30_000)
    expect(socket.closedByClient).toBe(false)

    // ...but once it is over, a socket that still says nothing is replaced.
    store.state.files.download = false
    await vi.advanceTimersByTimeAsync(30_000)
    expect(socket.closedByClient).toBe(true)
    expect(client.retryPending).toBe(true)
  })

  it('re-opens an adopted transport socket after any close, through the transport', async () => {
    const store = fakeStore()
    const client = new WebSocketClient({ url: '', store } as never)
    clients.push(client)
    const first = new FakeSocket()
    const second = new FakeSocket()
    const reopen = vi.fn(async () => second)

    client.adoptTransportSocket(first, reopen)
    first.emit('open')
    first.emit('close', { code: 1000, reason: '', wasClean: true })

    await vi.advanceTimersByTimeAsync(1000)
    expect(reopen).toHaveBeenCalledTimes(1)
    expect(client.connection).toBe(second)
  })

  it('a new route starts its backoff from the first step, not where the old route left off (#370)', async () => {
    // Auto mode failed over from a dead relay to Bluetooth: the relay's failed
    // tries (1, 2, 4 s ...) must not slow the first retry on the new route.
    const { client } = lanClient()
    const relay = new FakeSocket()
    const failing = vi.fn(async () => { throw new Error('relay is gone') })
    client.adoptTransportSocket(relay, failing)
    relay.emit('open')
    relay.emit('close', { code: 1006, reason: '', wasClean: false })
    await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000)
    expect(failing).toHaveBeenCalledTimes(3)
    expect(client.reconnectCount).toBe(4)

    const ble = new FakeSocket()
    const reopen = vi.fn(async () => new FakeSocket())
    client.adoptTransportSocket(ble, reopen)
    expect(client.reconnectCount).toBe(0)
    ble.emit('close', { code: 1006, reason: '', wasClean: false })
    await vi.advanceTimersByTimeAsync(1000)
    expect(reopen).toHaveBeenCalledTimes(1)
  })

  it('left during an opening, opened again by a press: a lost first socket is retried after 1 s', async () => {
    const { client } = lanClient()
    await client.connect('ws://printer/websocket')
    // The first opening fails a few times, and its next try is left waiting with no connection.
    for (const wait of [1000, 2000, 4000]) {
      sockets[sockets.length - 1].emit('close', { code: 1006, reason: '', wasClean: false })
      await vi.advanceTimersByTimeAsync(wait)
    }
    sockets[sockets.length - 1].emit('close', { code: 1006, reason: '', wasClean: false })
    expect(client.reconnectCount).toBe(4)

    // As an open by address does: close what was there, then connect.
    client.close()
    await client.connect('ws://printer/websocket')
    expect(sockets).toHaveLength(5)
    sockets[4].emit('close', { code: 1006, reason: '', wasClean: false })
    await vi.advanceTimersByTimeAsync(1000)
    expect(sockets).toHaveLength(6)
  })

  it('automatic retries back off', async () => {
    const { client } = lanClient()
    await client.connect('ws://printer/websocket')
    client.close()
    await client.connect('ws://printer/websocket')
    for (const [i, wait] of [1000, 2000, 4000, 8000].entries()) {
      sockets[i + 1].emit('close', { code: 1006, reason: '', wasClean: false })
      await vi.advanceTimersByTimeAsync(wait - 1)
      expect(sockets).toHaveLength(i + 2)
      await vi.advanceTimersByTimeAsync(1)
      expect(sockets).toHaveLength(i + 3)
    }
  })

  it('a closed socket that reports it while the next connect waits for its token is not a lost one', async () => {
    const { client, store } = lanClient()
    const old = await opened(client)
    let token!: (value: unknown) => void
    tokens.get.mockReturnValueOnce(new Promise(resolve => { token = resolve }))
    client.close()
    const waiting = client.connect('ws://printer/websocket')

    old.emit('close', { code: 1000, reason: '', wasClean: true })
    expect(client.retryPending).toBe(false)
    token({ data: { result: 'token' } })
    await waiting
    await vi.advanceTimersByTimeAsync(20_000)

    expect(store.dispatch).not.toHaveBeenCalledWith('socket/onSocketClose', expect.objectContaining({ wasClean: false }))
    expect(sockets).toHaveLength(2)
    expect(client.connection).toBe(sockets[1])
    // The new socket was not closed by the page: losing it is a loss.
    sockets[1].emit('close', { code: 1006, reason: '', wasClean: false })
    expect(client.retryPending).toBe(true)
  })

  it('an open cancels a try that is still waiting', async () => {
    const { client } = lanClient()
    let token!: (value: unknown) => void
    tokens.get.mockReturnValueOnce(new Promise(resolve => { token = resolve }))
    const waiting = client.connect()
    client.reconnect()
    token({ data: { result: 'token' } })
    await waiting

    sockets[0].emit('open')
    expect(client.retryPending).toBe(false)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(sockets).toHaveLength(1)
    expect(client.connection).toBe(sockets[0])
  })

  it("drops a connect still waiting for its token once another printer's socket is adopted", async () => {
    // 14 Oct: a Walnut connect that outlived a switch to Boxwood would open
    // Walnut's socket under Boxwood's page.
    const { client } = lanClient()
    let token!: (value: unknown) => void
    tokens.get.mockReturnValueOnce(new Promise(resolve => { token = resolve }))
    const waiting = client.connect()

    const boxwood = new FakeSocket()
    client.adoptTransportSocket(boxwood, async () => new FakeSocket())
    token({ data: { result: 'token' } })
    await waiting

    expect(sockets).toHaveLength(0)
    expect(client.connection).toBe(boxwood)
  })

  it('drops a connect still waiting for its token once Fluidd closed it', async () => {
    const { client } = lanClient()
    let token!: (value: unknown) => void
    tokens.get.mockReturnValueOnce(new Promise(resolve => { token = resolve }))
    const waiting = client.connect()

    client.close()
    token({ data: { result: 'token' } })
    await waiting

    expect(sockets).toHaveLength(0)
    expect(client.retryPending).toBe(false)
  })
})

/** What axios rejects with when the printer answers `status`. */
const answered = (status: number) => ({ isAxiosError: true, message: `HTTP ${status}`, response: { status } })
const socketUrls = () => (WebSocket as unknown as { mock: { calls: unknown[][] } }).mock.calls.map(call => call[0])

describe('KAN-15082: an open that waits for its one-shot token', () => {
  const answer = () => {
    let give: (token: object) => void = () => {}
    let refuse: (why: Error) => void = () => {}
    tokens.get.mockReturnValueOnce(new Promise((resolve, reject) => { give = resolve; refuse = reject }))
    return { give: () => give({ data: { result: 'token' } }), refuse: () => refuse(new Error('Network Error')) }
  }

  it('KAN-15082: is connecting from the start, until the socket says so itself', async () => {
    const { client, store } = lanClient()
    const token = answer()
    client.connect('ws://printer/websocket')
    expect(beingOpened.token).toBe(true)
    token.give()
    await vi.advanceTimersByTimeAsync(0)
    expect(store.state.socket.connecting).toBe(true)
    expect(beingOpened.token).toBe(false)
  })

  it('KAN-15082: is over when no token comes, and the retry after it is no open', async () => {
    const { client } = lanClient()
    const token = answer()
    client.connect('ws://printer/websocket')
    token.refuse()
    await vi.advanceTimersByTimeAsync(0)
    expect(beingOpened.token).toBe(false)
    answer()
    await vi.advanceTimersByTimeAsync(1000)
    expect(tokens.get).toHaveBeenCalledTimes(2)
    expect(beingOpened.token).toBe(false)
  })

  it('KAN-15082: a late answer to one open does not end the next one, and closing ends it', async () => {
    const { client } = lanClient()
    const first = answer()
    client.connect('ws://printer/websocket')
    answer()
    client.connect('ws://other/websocket')
    first.refuse()
    await vi.advanceTimersByTimeAsync(0)
    expect(beingOpened.token).toBe(true)
    client.close()
    expect(beingOpened.token).toBe(false)
  })
})

describe('WebSocketClient without a one-shot token', () => {
  // 27 Oct, bench: behind the muon-link Bluetooth bridge the printer refuses
  // /access/oneshot_token for every role, and Fluidd retried it for ever while
  // the socket itself would have opened.
  it.each([403, 404])('opens the socket without a token when the token endpoint answers %i', async (status) => {
    const { client, store } = lanClient()
    tokens.get.mockRejectedValueOnce(answered(status))

    await client.connect()

    expect(socketUrls()).toEqual(['ws://printer/websocket'])
    expect(store.dispatch).toHaveBeenCalledWith('socket/onSocketConnecting', true)
    expect(client.retryPending).toBe(false)
    sockets[0].emit('open')
    expect(client.connection).toBe(sockets[0])
  })

  it('still sends the token when there is one', async () => {
    const { client } = lanClient()
    await client.connect()
    expect(socketUrls()).toEqual(['ws://printer/websocket?token=token'])
  })

  it('opens nothing and does not retry on a 401: sign in first', async () => {
    const { client } = lanClient()
    tokens.get.mockRejectedValueOnce(answered(401))
    await client.connect()
    expect(sockets).toHaveLength(0)
    expect(client.retryPending).toBe(false)
  })

  it('retries, and opens nothing, when the printer could not answer', async () => {
    const { client } = lanClient()
    tokens.get.mockRejectedValueOnce(answered(502))
    await client.connect()
    expect(sockets).toHaveLength(0)
    expect(client.retryPending).toBe(true)
  })

  it('opens nothing for a refusal that came after Fluidd closed the connection', async () => {
    const { client } = lanClient()
    let refuse!: (error: unknown) => void
    tokens.get.mockReturnValueOnce(new Promise((_resolve, reject) => { refuse = reject }))
    const waiting = client.connect()

    client.close()
    refuse(answered(403))
    await waiting

    expect(sockets).toHaveLength(0)
  })

  it('goes back to the token-less socket after it drops', async () => {
    const { client } = lanClient()
    tokens.get.mockRejectedValue(answered(403))
    await client.connect()
    sockets[0].emit('open')
    sockets[0].emit('close', { code: 1006, reason: 'lost', wasClean: false })

    await vi.advanceTimersByTimeAsync(1000)

    expect(socketUrls()).toEqual(['ws://printer/websocket', 'ws://printer/websocket'])
  })

  it('tries again later when the browser refuses to open the address', async () => {
    const { client } = lanClient()
    vi.stubGlobal('WebSocket', vi.fn(() => { throw new DOMException('insecure', 'SecurityError') }))
    await client.connect()
    expect(client.connection).toBeNull()
    expect(client.retryPending).toBe(true)
  })
})

describe('WebSocketClient status traffic', () => {
  it('does not tell the store the socket is open and connected on every message', async () => {
    const { client, store } = lanClient()
    const socket = await opened(client)
    socket.message()
    store.commit.mockClear()
    store.dispatch.mockClear()

    for (let i = 0; i < 20; i++) socket.message()

    const open = store.commit.mock.calls.filter(([name]) => name === 'socket/setSocketOpen')
    const connecting = store.dispatch.mock.calls.filter(([name]) => name === 'socket/onSocketConnecting')
    expect(open).toHaveLength(0)
    expect(connecting).toHaveLength(0)
  })

  it('still marks the socket open when the first message arrives', async () => {
    const { client, store } = lanClient()
    const socket = await opened(client)
    store.state.socket.open = false
    store.state.socket.connecting = true
    socket.message()
    expect(store.commit).toHaveBeenCalledWith('socket/setSocketOpen', true)
    expect(store.dispatch).toHaveBeenCalledWith('socket/onSocketConnecting', false)
  })
})

describe('an emergency stop on the socket (KAN-12607)', () => {
  it('goes out whenever the connection is open, though Control still thinks it is connecting or about to disconnect', async () => {
    const { client, store } = lanClient()
    const socket = await opened(client)
    const send = vi.spyOn(socket, 'send')
    store.state.socket.connecting = true
    store.state.socket.disconnecting = true
    expect(client.emit('printer.print.pause')).toBeUndefined()
    expect(send).not.toHaveBeenCalled()
    client.emit('printer.emergency_stop', { urgent: true })
    expect(send).toHaveBeenCalledOnce()
    expect(JSON.parse((send.mock.calls as unknown as string[][])[0][0])).toMatchObject({ method: 'printer.emergency_stop' })
  })

  it('answers undefined when the connection is not open: never a success', async () => {
    const { client } = lanClient()
    const socket = await opened(client)
    socket.emit('close', { wasClean: false })
    await expect(client.emit('printer.emergency_stop', { urgent: true })).resolves.toBeUndefined()
  })

  it('replaces a connection that has been silent since the stop went out, and keeps one that has spoken', async () => {
    const { client } = lanClient()
    const socket = await opened(client)
    await vi.advanceTimersByTimeAsync(1000)
    const sentAt = Date.now()
    await vi.advanceTimersByTimeAsync(1000)
    socket.message()
    client.replaceIfSilentSince(sentAt)
    expect(socket.closedByClient).toBe(false)
    const later = Date.now() + 1
    client.replaceIfSilentSince(later)
    expect(socket.closedByClient).toBe(true)
    expect(client.retryPending).toBe(true)
  })
})
