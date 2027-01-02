import { describe, expect, it, vi } from 'vitest'
import { capabilitiesFor, createAdapter } from '../index'
import MoonrakerAdapter, { MOONRAKER_CAPABILITIES } from '../moonraker'
import OctoPrintAdapter, { OCTOPRINT_CAPABILITIES } from '../octoprint'
import CrealityAdapter, { CREALITY_CAPABILITIES } from '../creality'
import ElegooCentauriAdapter, { ELEGOO_CC_CAPABILITIES } from '../elegoo-cc'
import type { DirectKind, ForeignKind, ForeignPrinterRecord } from '../../types'

const lanFetch = vi.hoisted(() => vi.fn(async () => new Response('{}')))

vi.mock('@/services/muon-cloud/discovery', () => ({ lanFetch }))

class FakeWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3

  url = ''
  protocols: string | string[] | undefined = undefined
}

const record = (kind: ForeignKind, host = '192.168.1.70'): ForeignPrinterRecord => ({
  id: `${kind}-1`,
  kind,
  name: kind,
  host,
  via: kind === 'moonraker' || kind === 'octoprint' || kind === 'creality' || kind === 'elegoo-cc' ? 'direct' : 'm1',
  formFactor: 'bed-slinger',
  credentialsRef: null,
  addedAt: 1
})

const deps = () => ({
  fetch: vi.fn(async () => new Response('{}')),
  WebSocket: FakeWebSocket as unknown as typeof WebSocket,
  now: () => 1700000000000
})

const DIRECT: Record<DirectKind, { cls: any, capabilities: any }> = {
  moonraker: { cls: MoonrakerAdapter, capabilities: MOONRAKER_CAPABILITIES },
  octoprint: { cls: OctoPrintAdapter, capabilities: OCTOPRINT_CAPABILITIES },
  creality: { cls: CrealityAdapter, capabilities: CREALITY_CAPABILITIES },
  'elegoo-cc': { cls: ElegooCentauriAdapter, capabilities: ELEGOO_CC_CAPABILITIES }
}

describe('capabilitiesFor', () => {
  it('returns each adapter module capabilities for its direct kind', () => {
    for (const [kind, expected] of Object.entries(DIRECT)) {
      expect(capabilitiesFor(kind as DirectKind)).toBe(expected.capabilities)
    }
  })

  it('states the exact capability sets', () => {
    expect(capabilitiesFor('moonraker')).toEqual({
      pauseResume: true, stop: true, camera: true, listFiles: true, printFromStorage: true, upload: true
    })
    expect(capabilitiesFor('octoprint')).toEqual({
      pauseResume: true, stop: true, camera: true, listFiles: true, printFromStorage: true, upload: true
    })
    expect(capabilitiesFor('elegoo-cc')).toEqual({
      pauseResume: true, stop: true, camera: true, listFiles: true, printFromStorage: true, upload: false
    })
    expect(capabilitiesFor('creality')).toEqual({
      pauseResume: true, stop: true, camera: true, listFiles: false, printFromStorage: false, upload: false
    })
  })
})

describe('createAdapter', () => {
  it.each(Object.keys(DIRECT))('creates a %s adapter with that kind, capabilities and the initial status', kind => {
    const adapter = createAdapter(record(kind as DirectKind), { apiKey: 'key-1' }, deps())
    expect(adapter).toBeInstanceOf(DIRECT[kind as DirectKind].cls)
    expect(adapter.kind).toBe(kind)
    expect(adapter.capabilities).toEqual(DIRECT[kind as DirectKind].capabilities)
    expect(adapter.status).toMatchObject({ state: 'connecting', file: null, progress: null, temps: [] })
    adapter.close()
  })

  it('creates adapters with the default LAN deps when none are given', () => {
    const adapter = createAdapter(record('moonraker'), null)
    expect(adapter).toBeInstanceOf(MoonrakerAdapter)
    adapter.close()
  })

  it.each(['bambu', 'prusalink', 'anycubic'] as const)('refuses the bridge-only kind %s', kind => {
    expect(() => createAdapter(record(kind), null, deps())).toThrow(`${kind} requires an M1 bridge`)
  })

  it.each(['printer.example.com', '8.8.8.8', 'not a host'])('refuses a non-local host %j for a direct adapter', host => {
    expect(() => createAdapter(record('octoprint', host), { apiKey: 'key-1' }, deps())).toThrow()
  })

  it('checks the host before it checks the kind', () => {
    expect(() => createAdapter(record('bambu', 'printer.example.com'), null, deps())).toThrow(/local network/)
  })

  it('accepts a .local host with a port for every direct kind', () => {
    for (const kind of Object.keys(DIRECT)) {
      const adapter = createAdapter(record(kind as DirectKind, 'printer.local:8080'), null, deps())
      expect(adapter.kind).toBe(kind)
      adapter.close()
    }
  })
})
