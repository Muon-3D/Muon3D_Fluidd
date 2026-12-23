/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-9628: "Print to printers" wired as Slice.vue wires it, with a printer open over WebTransport that is also saved
 * at a plain http address. No file may go there.
 */
import axios from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bindHttpClientToPrinterTransport, isBoundToPrinterTransport } from '@/services/managed-session/httpTransportBinding'
import { resolveRoute } from '@/services/print-many/route'
import { WT_API_URL } from '@/services/muon-cloud/origin'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

const mode = vi.hoisted(() => ({ value: 'auto' }))
const lanFetch = vi.hoisted(() => vi.fn(async () => new Response('{"result":{}}')))
vi.mock('@/services/muon-cloud/discovery', () => ({ lanFetch }))
vi.mock('@/services/muon-cloud/route-choice', () => ({ routeMode: () => mode.value }))
vi.mock('@/services/muon-ble/link', () => ({ wantsBluetoothFor: () => false, bluetoothRouteFor: vi.fn() }))
vi.mock('@/services/muon-cloud/activate', () => ({ activationState: { switching: null } }))

const { createPrintManySendDeps } = await import('../printManyRoutes')

const ID = 'aa'.repeat(32)
const entry = {
  key: 'local:a',
  section: 'local',
  name: 'Elm',
  endpointId: ID,
  health: 'online',
  detail: '',
  host: null,
  active: 'local',
  linkedTo: 'none',
  saved: [{ name: 'Elm', apiUrl: 'http://192.168.1.20', socketUrl: 'ws://192.168.1.20/websocket', active: false, endpointId: ID }]
} as unknown as DirectoryEntry

const transport = { fetch: vi.fn(async () => new Response('{"result":{}}', { status: 201 })), openWebSocket: vi.fn(), close: vi.fn() }

beforeEach(() => {
  lanFetch.mockClear()
  transport.fetch.mockClear()
  vi.stubGlobal('fetch', lanFetch)
})

describe.each(['auto', 'lan'])('held on %s', held => {
  it('sends the file through the session, never to the saved plain address', async () => {
    mode.value = held
    const http = axios.create()
    const release = bindHttpClientToPrinterTransport(http, transport as never, { remote: false })
    const deps = createPrintManySendDeps({
      http,
      remote: () => isBoundToPrinterTransport(http),
      apiUrl: () => WT_API_URL,
      endpointId: () => ID
    })
    const route = await resolveRoute(entry, deps.routeDeps!)
    await route.request('POST', '/server/files/upload', { bytes: 'G28', contentType: 'multipart/form-data' })
    expect(route.kind).toBe('selected')
    expect(transport.fetch).toHaveBeenCalled()
    expect(lanFetch.mock.calls.map(c => String((c as unknown[])[0])).filter(u => u.startsWith('http://'))).toEqual([])
    release()
  })
})
