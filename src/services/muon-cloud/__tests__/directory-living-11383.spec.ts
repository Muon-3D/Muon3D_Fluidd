import { describe, expect, it, vi } from 'vitest'
import { printerDirectory, savedUpdates, type DirectorySources } from '../directory'
import type { CloudNearbyPrinter, LanPrinter } from '../discovery'
import type { InstanceConfig } from '@/store/config/types'

vi.mock('@/store', () => ({ default: { state: { config: {} } } }))

// KAN-11383: a saved printer that changed network, or was reset, must not look dead beside the printer it became.
const OLD = 'a1a1a1a1'.repeat(8)
const NEW = 'b2b2b2b2'.repeat(8)
const THIRD = 'c3c3c3c3'.repeat(8)
const NAME = 'abcdefghijklmnopqrst.muonlan.net'

const beside = (printerId: string, name: string, secureName: string | null = NAME): CloudNearbyPrinter =>
  ({ printerId, name, model: 'M1', linked: false, localAddrs: ['192.168.1.20'], secureName })
const saved = (f: Partial<InstanceConfig> = {}): InstanceConfig =>
  ({ name: 'Maple · E5CA', apiUrl: 'http://192.168.2.3', socketUrl: 'ws://192.168.2.3/websocket', active: false, endpointId: OLD, ...f })
const lan = (host: string, name: string, endpointId: string | null): LanPrinter =>
  ({ host, aliases: [host], apiUrl: `http://${host}`, name, endpointId, link: { phase: 'unlinked' } } as unknown as LanPrinter)

function dir (savedList: InstanceConfig[], extra: Partial<DirectorySources> = {}) {
  return printerDirectory({
    account: [],
    status: {},
    email: null,
    saved: savedList,
    found: [],
    cloudNearby: [],
    nearby: [],
    activeCloudId: null,
    local: null,
    searching: false,
    ...extra
  })
}

describe('the same printer at a new address (a)', () => {
  it('is one card, the saved one, and no second "not saved" card', () => {
    const d = dir([saved()], { cloudNearby: [beside(OLD, 'Maple · E5CA')] })
    expect(d.local).toHaveLength(1)
    expect(d.found).toHaveLength(0)
    expect(d.local[0]).toMatchObject({ endpointId: OLD, health: 'available' })
    expect(d.local[0].namesakes).toBeUndefined()
  })

  it('a plain-http answer from another address saves nothing: only the printer itself, over the secure way, moves the entry', () => {
    const s = saved({ endpointId: OLD })
    expect(savedUpdates([s], [lan('192.168.9.9', 'Maple · E5CA', OLD)])).toEqual([])
    expect(savedUpdates([s], [lan('192.168.9.9', 'Maple · E5CA', OLD)], true)).toEqual([])
  })

  it('an answer at its own address still records what it published', () => {
    const s = saved({ endpointId: undefined })
    const found = lan('192.168.2.3', 'Maple · E5CA', OLD)
    expect(savedUpdates([s], [found])).toEqual([{ apiUrl: s.apiUrl, sameAs: '', changes: { endpointId: OLD } }])
  })
})

describe('the same name with another identity (b)', () => {
  it('is never joined: the saved card says so, and the new printer is its own card that says it is new', () => {
    const d = dir([saved()], { cloudNearby: [beside(NEW, 'Maple')] })
    expect(d.local).toHaveLength(1)
    expect(d.local[0]).toMatchObject({ endpointId: OLD, health: 'offline', detail: 'Not on this network. A printer with the same name and a new identity is.' })
    expect(d.local[0].namesakes?.map(p => p.printerId)).toEqual([NEW])
    expect(d.found).toHaveLength(1)
    expect(d.found[0]).toMatchObject({ endpointId: NEW, detail: expect.stringContaining('new identity'), namesakeOf: { only: true } })
    expect(d.found[0].namesakeOf?.saved).toBe(d.local[0].saved[0])
  })

  it('says it is still looking while the search runs', () => {
    const d = dir([saved()], { cloudNearby: [beside(NEW, 'Maple')], searching: true })
    expect(d.local[0]).toMatchObject({ health: 'searching', detail: 'Looking for it on this network…' })
  })

  it('two nearby printers with the name: none is guessed', () => {
    const d = dir([saved()], { cloudNearby: [beside(NEW, 'Maple'), beside(THIRD, 'Maple', null)] })
    expect(d.local[0].namesakes).toHaveLength(2)
    expect(d.local[0].detail).toBe('Not on this network. More than one printer here has the same name.')
    expect(d.found.map(e => e.namesakeOf?.only)).toEqual([false, false])
  })

  it('a name that merely looks alike is another printer, not a reset one', () => {
    for (const other of ['Maple · 1B2C', 'Maple Leaf', 'Mapleton']) {
      const d = dir([saved()], { cloudNearby: [beside(NEW, other)] })
      expect(d.local[0].namesakes, other).toBeUndefined()
      expect(d.found[0].namesakeOf, other).toBeUndefined()
    }
  })

  it('a printer that is saved or on the account under its own id is not a reset one', () => {
    const other = saved({ name: 'Maple', endpointId: NEW, apiUrl: 'http://192.168.2.4' })
    const d = dir([saved(), other], { cloudNearby: [beside(NEW, 'Maple')] })
    expect(d.local.find(e => e.endpointId === OLD)?.namesakes).toBeUndefined()
  })

  it('an old entry with no id is not offered a replacement: it keeps the matching it had', () => {
    const d = dir([saved({ endpointId: undefined })], { cloudNearby: [beside(NEW, 'Maple')] })
    expect(d.local).toHaveLength(1)
    expect(d.local[0].namesakes).toBeUndefined()
    expect(d.local[0].endpointId).toBeNull()
    expect(d.found[0].namesakeOf).toBeUndefined()
  })
})
