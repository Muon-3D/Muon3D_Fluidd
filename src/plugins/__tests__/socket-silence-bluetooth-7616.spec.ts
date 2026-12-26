import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrinterSocket } from '@/services/managed-transport'
import { WebSocketClient } from '../socketClient'
import { cloudState } from '@/services/muon-cloud/state'

const tokens = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api/httpClientActions', () => ({ httpClientActions: { accessOneshotTokenGet: tokens.get } }))
const radio = vi.hoisted(() => ({ carrying: false }))
vi.mock('@/services/muon-ble/link', async () => ({
  ...(await vi.importActual<typeof import('@/services/muon-ble/link')>('@/services/muon-ble/link')),
  bluetoothCarrying: () => radio.carrying,
  overTheRadio: () => radio.carrying
}))

class FakeSocket implements PrinterSocket {
  readyState = 0
  closedByClient = false
  private readonly listeners = new Map<string, Array<(event: any) => void>>()
  send () {}
  close () { this.closedByClient = true }
  addEventListener (type: string, listener: (event: any) => void) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]) }
  emit (type: string, event: any = {}) {
    if (type === 'open') this.readyState = 1
    this.listeners.get(type)?.forEach(listener => listener(event))
  }

  message () { this.emit('message', { data: JSON.stringify({ jsonrpc: '2.0', method: 'notify_proc_stat_update', params: [{}] }) }) }
}

const EID = 'ab'.repeat(32)
let client: WebSocketClient
let store: any

beforeEach(() => {
  vi.useFakeTimers()
  tokens.get.mockResolvedValue({ data: { result: 'token' } })
  const state = { socket: { disconnecting: false, connecting: false, open: false, stalled: false }, files: { download: false } }
  store = {
    state,
    dispatch: vi.fn(async (name: string, payload?: any) => { if (name === 'socket/onSocketOpen') state.socket.open = payload }),
    commit: vi.fn((name: string, payload?: any) => { if (name === 'socket/setSocketStalled') state.socket.stalled = payload })
  }
  client = new WebSocketClient({ url: 'ws://printer/websocket', store, reconnectEnabled: true, reconnectInterval: 1000 } as never)
  radio.carrying = true
  cloudState.activePrinterId = EID
})

afterEach(() => {
  client.close()
  cloudState.activePrinterId = null
  vi.useRealTimers()
})

async function adopted () {
  const socket = new FakeSocket()
  ;(client as any).bindConnection(socket, async () => new FakeSocket())
  socket.emit('open')
  socket.message()
  return socket
}

// KAN-7616: the first load over Bluetooth held the socket quiet for longer than a LAN stall; replacing the socket at
// 30 s asked for the whole load again on the same busy radio, and the link then fell over.
describe('a socket carried over Bluetooth is not replaced while the first load fills the radio', () => {
  it('keeps the socket through 30 s of quiet, says nothing before 20 s, and replaces it only after 90 s', async () => {
    const socket = await adopted()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(store.state.socket.stalled).toBe(false)
    // One probe at 20 s; no answer by the next interval (40 s) is what marks it stalled (KAN-9451).
    await vi.advanceTimersByTimeAsync(25_000)
    expect(store.state.socket.stalled).toBe(true)
    expect(socket.closedByClient).toBe(false)
    await vi.advanceTimersByTimeAsync(49_000)
    expect(socket.closedByClient).toBe(false)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(socket.closedByClient).toBe(true)
  })

  it('a socket that is not on Bluetooth is replaced at 30 s as before', async () => {
    radio.carrying = false
    const socket = await adopted()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(socket.closedByClient).toBe(true)
  })
})
