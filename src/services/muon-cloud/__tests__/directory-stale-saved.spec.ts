import { describe, expect, it, vi } from 'vitest'
import { printerDirectory, type DirectorySources } from '../directory'
import type { CloudPrinter } from '../api'
import type { CloudNearbyPrinter } from '../discovery'
import type { InstanceConfig } from '@/store/config/types'
import { savedIsBeside } from '../local-route'

vi.mock('@/store', () => ({ default: { state: { config: {} } } }))

const BOXWOOD = 'f1f6920f'.repeat(8)
const WALNUT = '0658ae04'.repeat(8)
const NEWT = 'ead9ead9'.repeat(8)
const CUTTER = 'c0c0c0c0'.repeat(8)
const BRADAWL = 'b0b0b0b0'.repeat(8)

const owned = (id: string, name: string): CloudPrinter =>
  ({ id, name, model: 'M1', version: '1', linked_at: 0, last_seen: 0, online: true, online_since: null })
const beside = (printerId: string, name: string, linked: boolean, localAddrs: string[], secureName: string | null): CloudNearbyPrinter =>
  ({ printerId, name, model: 'M1', linked, localAddrs, secureName })

const NEWT_NEAR = beside(NEWT, 'Newt ead9', false, ['192.168.137.44'], 'zjojhyrfupejxhzzjsuw.muonlan.net')
const CUTTER_NEAR = beside(CUTTER, 'Cutter 1a2b', false, ['192.168.137.101'], 'cpnngvuest5qby2jfysw.muonlan.net')
const BRADAWL_NEAR = beside(BRADAWL, 'Bradawl 3c4d', true, ['192.168.137.102'], 'bradawlbradawlbradawl.muonlan.net')

function dir (saved: InstanceConfig[], extra: Partial<DirectorySources> = {}) {
  return printerDirectory({
    account: [owned(BOXWOOD, 'Boxwood'), owned(WALNUT, 'Walnut')],
    status: {},
    email: 'jack@example.com',
    saved,
    found: [],
    cloudNearby: [NEWT_NEAR, CUTTER_NEAR, BRADAWL_NEAR],
    nearby: [],
    activeCloudId: null,
    local: null,
    searching: false,
    ...extra
  })
}

const inst = (apiUrl: string, f: Partial<InstanceConfig> = {}): InstanceConfig =>
  ({ name: 'Newt ead9', apiUrl, socketUrl: apiUrl.replace(/^http/, 'ws') + '/websocket', active: false, ...f })

describe('a saved printer does not hide what the service finds beside this browser (KAN-9478)', () => {
  it('merges a stale active http entry with its nearby secure name, and keeps Cutter and Bradawl listed', () => {
    const d = dir([inst('http://10.9.9.9', { endpointId: NEWT, active: true })])
    const newt = d.local.filter(e => e.endpointId === NEWT)
    expect(newt).toHaveLength(1)
    expect(newt[0].beside?.secureName).toBe('zjojhyrfupejxhzzjsuw.muonlan.net')
    expect(newt[0].beside?.localAddrs).toEqual(['192.168.137.44'])
    const everywhere = [...d.cloud, ...d.local, ...d.found]
    for (const id of [NEWT, CUTTER, BRADAWL]) expect(everywhere.filter(e => e.endpointId === id)).toHaveLength(1)
    expect(d.found.map(e => e.endpointId).sort()).toEqual([BRADAWL, CUTTER].sort())
  })

  const shapes: Array<[string, InstanceConfig]> = [
    ['an address only, no EndpointId', inst('http://192.168.137.44', { name: 'Muon3D' })],
    ['a .local name only, no EndpointId', inst('http://muon-newt-ead9.local', { name: 'Muon3D' })],
    ['an old address and an EndpointId', inst('http://10.9.9.9', { endpointId: NEWT })],
    ['an old address with a trailing slash and an upper-case id', inst('http://10.9.9.9/', { endpointId: NEWT.toUpperCase() })],
    ['a .local name with a port', inst('http://muon-newt-ead9.local:80', { name: 'Newt ead9', mdnsHost: 'muon-newt-ead9.local' })]
  ]
  it.each(shapes)('%s: one entry, carrying the nearby address; the others still show', (_n, s) => {
    const d = dir([s])
    const mine = [...d.local, ...d.found].filter(e => e.endpointId?.toLowerCase() === NEWT)
    expect(mine).toHaveLength(1)
    expect(mine[0].beside?.secureName).toBe('zjojhyrfupejxhzzjsuw.muonlan.net')
    expect(d.found.map(e => e.endpointId).sort()).toEqual([BRADAWL, CUTTER].sort())
  })

  it('never matches an older entry by display name alone', () => {
    expect(savedIsBeside(inst('http://10.9.9.9', { name: 'Newt ead9' }), NEWT_NEAR)).toBe(false)
    expect(savedIsBeside(inst('http://192.168.137.44'), NEWT_NEAR)).toBe(true)
    expect(savedIsBeside(inst('http://muon-newt-ead9.local'), NEWT_NEAR)).toBe(true)
    expect(savedIsBeside(inst('http://muon-newt-ead9.local'), CUTTER_NEAR)).toBe(false)
    expect(savedIsBeside(inst('http://10.9.9.9', { endpointId: CUTTER }), NEWT_NEAR)).toBe(false)
  })

  it('DHCP reuse: Newt saved at the address Cutter has now stays Newt; Cutter keeps its own row', () => {
    const d = dir([inst('http://192.168.137.101', { name: 'Newt ead9' })])
    const newt = d.local.find(e => e.name === 'Newt ead9')
    expect(newt?.saved).toHaveLength(1)
    expect(newt?.saved[0].apiUrl).toBe('http://192.168.137.101')
    expect(newt?.endpointId).not.toBe(CUTTER)
    const cutter = [...d.cloud, ...d.local, ...d.found].filter(e => e.endpointId === CUTTER)
    expect(cutter).toHaveLength(1)
    expect(cutter[0].section).toBe('found')
  })

  it('DHCP reuse with Newt not beside the browser: its entry is no printer beside it, and Cutter and Bradawl still list', () => {
    const d = dir([inst('http://192.168.137.101', { name: 'Newt ead9' })], { cloudNearby: [CUTTER_NEAR, BRADAWL_NEAR] })
    expect(d.local).toHaveLength(1)
    expect(d.local[0].endpointId).toBeNull()
    expect(d.local[0].beside).toBeUndefined()
    expect(d.found.map(e => e.endpointId).sort()).toEqual([BRADAWL, CUTTER].sort())
  })

  it('a name that contradicts the nearby printer blocks an address match; a missing or agreeing name does not', () => {
    expect(savedIsBeside(inst('http://192.168.137.101', { name: 'Newt ead9' }), CUTTER_NEAR)).toBe(false)
    expect(savedIsBeside(inst('http://muon-cutter-1a2b.local', { name: 'Newt ead9' }), CUTTER_NEAR)).toBe(false)
    expect(savedIsBeside(inst('http://192.168.137.101', { name: 'Muon3D' }), CUTTER_NEAR)).toBe(true)
    expect(savedIsBeside(inst('http://192.168.137.101', { name: '' }), CUTTER_NEAR)).toBe(true)
    expect(savedIsBeside(inst('http://192.168.137.101', { name: 'Cutter' }), CUTTER_NEAR)).toBe(true)
  })

  it('compares the 4-character hex suffix when both names have one: a rename on the printer keeps the entry', () => {
    const near = beside(NEWT, 'Newt EAD9', false, ['192.168.137.44'], null)
    expect(savedIsBeside(inst('http://192.168.137.44', { name: 'Bench · ead9' }), near)).toBe(true)
    expect(savedIsBeside(inst('http://192.168.137.44', { name: 'Newt · 1a2b' }), near)).toBe(false)
  })

  it('only one name with a suffix: the words without it are compared', () => {
    const near = beside(NEWT, 'Newt EAD9', false, ['192.168.137.44'], null)
    expect(savedIsBeside(inst('http://192.168.137.44', { name: 'Newt' }), near)).toBe(true)
    expect(savedIsBeside(inst('http://192.168.137.44', { name: 'Cutter' }), near)).toBe(false)
    const plain = beside(NEWT, 'Newt', false, ['192.168.137.44'], null)
    expect(savedIsBeside(inst('http://192.168.137.44', { name: 'Newt ead9' }), plain)).toBe(true)
    expect(savedIsBeside(inst('http://192.168.137.44', { name: 'Cutter 1a2b' }), plain)).toBe(false)
  })

  it('compares whole names or whole words, never a substring', () => {
    const near = beside(NEWT, 'Newton ead9', false, ['192.168.137.44'], null)
    expect(savedIsBeside(inst('http://192.168.137.44', { name: 'Newt' }), near)).toBe(false)
    expect(savedIsBeside(inst('http://192.168.137.44', { name: 'Newton' }), near)).toBe(true)
    expect(savedIsBeside(inst('http://192.168.137.44', { name: 'newton · ead9' }), near)).toBe(true)
  })
})
