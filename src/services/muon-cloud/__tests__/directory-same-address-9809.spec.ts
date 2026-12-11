import { describe, expect, it, vi } from 'vitest'
import { printerDirectory, type DirectorySources } from '../directory'
import { savedUpdates } from '../directory'
import type { CloudNearbyPrinter, LanPrinter } from '../discovery'
import type { InstanceConfig } from '@/store/config/types'

vi.mock('@/store', () => ({ default: { state: { config: {} } } }))

// KAN-9809: two laptop hotspots hand out the same 192.168.137.x. An address says where to knock, never which printer
// lives there: two printers (or a saved one and a found one) at one address are two printers.
const NEWT = 'ead9ead9'.repeat(8)
const CUTTER = 'c0c0c0c0'.repeat(8)
const SHARED = '192.168.137.44'

const beside = (printerId: string, name: string, localAddrs: string[]): CloudNearbyPrinter =>
  ({ printerId, name, model: 'M1', linked: false, localAddrs, secureName: null })
const inst = (apiUrl: string, f: Partial<InstanceConfig> = {}): InstanceConfig =>
  ({ name: 'Newt ead9', apiUrl, socketUrl: apiUrl.replace(/^http/, 'ws') + '/websocket', active: false, ...f })
const lan = (host: string, name: string, endpointId: string | null): LanPrinter =>
  ({ host, aliases: [host], apiUrl: `http://${host}`, name, endpointId, link: { phase: 'unlinked' } } as unknown as LanPrinter)

function dir (saved: InstanceConfig[], extra: Partial<DirectorySources> = {}) {
  return printerDirectory({
    account: [],
    status: {},
    email: null,
    saved,
    found: [],
    cloudNearby: [],
    nearby: [],
    activeCloudId: null,
    local: null,
    searching: false,
    ...extra
  })
}

describe('two printers at one address stay two printers', () => {
  it('two saved printers with different EndpointIds at the same address are two entries, each keeping its own saved address', () => {
    const newt = inst(`http://${SHARED}`, { endpointId: NEWT })
    const cutter = inst(`http://${SHARED}`, { name: 'Cutter 1a2b', endpointId: CUTTER })
    const d = dir([newt, cutter], { cloudNearby: [beside(NEWT, 'Newt ead9', [SHARED]), beside(CUTTER, 'Cutter 1a2b', [SHARED])] })
    expect(d.local).toHaveLength(2)
    const byId = Object.fromEntries(d.local.map(e => [e.endpointId, e]))
    expect(byId[NEWT].saved).toEqual([newt])
    expect(byId[CUTTER].saved).toEqual([cutter])
  })

  it('a saved printer with an EndpointId is not the printer a LAN search found at its address under another id', () => {
    const newt = inst(`http://${SHARED}`, { endpointId: NEWT })
    const d = dir([newt], { found: [lan(SHARED, 'Cutter 1a2b', CUTTER)] })
    const mine = d.local.find(e => e.endpointId === NEWT)!
    expect(mine.lan).toBeUndefined()
    expect(mine.name).not.toMatch(/Cutter/)
    expect(d.found.map(e => e.endpointId)).toEqual([CUTTER])
  })

  it('an old saved entry with no EndpointId, named Newt, is not the printer now answering its address as Cutter', () => {
    const old = inst(`http://${SHARED}`, { name: 'Newt ead9' })
    const found = [lan(SHARED, 'Cutter 1a2b', CUTTER)]
    const d = dir([old], { found })
    const mine = d.local.find(e => e.saved.includes(old))!
    expect(mine.lan).toBeUndefined()
    expect(mine.endpointId).toBeNull()
    expect(d.found.map(e => e.endpointId)).toEqual([CUTTER])
    // ...and the search never writes Cutter's id onto Newt's saved entry.
    expect(savedUpdates([old], found)).toEqual([])
  })

  it('an old saved entry with no name to contradict is still taken to be the printer at its address', () => {
    const old = inst(`http://${SHARED}`, { name: 'Muon3D' })
    const d = dir([old], { found: [lan(SHARED, 'Cutter 1a2b', CUTTER)] })
    expect(d.local.find(e => e.saved.includes(old))?.endpointId).toBe(CUTTER)
  })
  it('lists two printers saved at one address under different keys, and only the one Fluidd is on is connected', () => {
    const newt = inst(`http://${SHARED}`, { endpointId: NEWT, active: true })
    const cutter = inst(`http://${SHARED}`, { name: 'Cutter 1a2b', endpointId: CUTTER })
    const local = { apiUrl: `http://${SHARED}`, endpointId: NEWT, health: 'online' as const, detail: 'Ready' }
    const d = dir([newt, cutter], { local })
    expect(new Set(d.local.map(e => e.key)).size).toBe(2)
    expect(d.local.find(e => e.endpointId === NEWT)?.active).toBe('local')
    expect(d.local.find(e => e.endpointId === CUTTER)?.active).toBeNull()
  })
})
