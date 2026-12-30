import { rememberAddresses } from '../known-addresses'
import { describe, expect, it } from 'vitest'
import { searchRows, type SearchSources } from '../searchRows'
import type { CloudPrinter } from '../api'
import type { LanPrinter } from '../discovery'
import type { NearbyPrinter } from '@/services/muon-ble/nearby'
import { bluetoothRouteFor, stopUsingBluetoothFor, useBluetoothFor } from '@/services/muon-ble/link'
import { EID, fakeEndpoint, fakePrinter } from '@/services/muon-ble/__tests__/fakes'

const WALNUT = '3fa9c0de'.repeat(8)
const BOXWOOD = '9b1e44a0'.repeat(8)

function heard (fields: Partial<NearbyPrinter> = {}): NearbyPrinter {
  return {
    deviceId: 'dev-walnut',
    device: {} as NearbyPrinter['device'],
    localName: 'walnut-8987',
    display: 'Walnut · 8987',
    endpointId: WALNUT,
    advert: null,
    heardAt: 1,
    ...fields
  }
}

function lan (name: string, host = '192.168.1.37', endpointId: string | null = null): LanPrinter {
  return { host, apiUrl: `http://${host}`, name, endpointId, link: { phase: 'unlinked' } }
}

function owned (id: string, name: string, online: boolean): CloudPrinter {
  return { id, name, model: 'M1', version: '1', linked_at: 0, last_seen: 0, online, online_since: null }
}

function rows (sources: Partial<SearchSources>) {
  return searchRows({ found: [], cloud: [], nearby: [], account: [], email: null, ...sources })
}

describe('one list: this network and nearby', () => {
  it('lists a new printer heard nearby, with Set up', () => {
    const [row] = rows({ nearby: [heard({ advert: { unclaimed: true, busy: false, endpointPrefix: WALNUT.slice(0, 16) } })] })
    expect(row).toMatchObject({ name: 'Walnut · 8987', meta: 'New · nearby', host: null, action: 'set-up', canLink: false })
  })

  it('lists a printer heard without an advertisement as nearby, and tries it as new', () => {
    const [row] = rows({ nearby: [heard()] })
    expect(row).toMatchObject({ meta: 'nearby', action: 'set-up' })
  })

  it.each(['printing', 'paused', 'error'] as const)('keeps %s ahead of a nearby setup advert', state => {
    const radio = heard({ advert: { unclaimed: true, busy: false, endpointPrefix: WALNUT.slice(0, 16) } })
    const found = { ...lan(radio.display, undefined, radio.endpointId), health: { state, checkedAt: Date.now() } }
    const [row] = rows({ found: [found], nearby: [radio] })
    expect(row.action).toBe('open')
  })

  it('offers Set it up only when the advertisement says unclaimed', () => {
    const prefix = WALNUT.slice(0, 16)
    const [fresh] = rows({ nearby: [heard({ advert: { unclaimed: true, busy: false, endpointPrefix: prefix } })] })
    const [done] = rows({ nearby: [heard({ advert: { unclaimed: false, busy: false, endpointPrefix: prefix } })] })
    expect(fresh.action).toBe('set-up')
    expect(done.action).toBe('nearby-info')
  })

  it('lists a new printer once, found on this network and heard nearby, with its set-up as the one thing to do', () => {
    const fresh = { ...lan('Mallow · 8A7F'), setup: 'new' }
    // Known by its id; and by its name as the radio cuts it, before it has an id. Without an id nothing says which
    // printer a set-up would be for, so that row is listed once and not marked.
    for (const [found, sighting, expected] of [
      [{ ...fresh, endpointId: WALNUT }, heard({ localName: 'muon-m1-mal8a7f', display: 'M1 · 8a7f', endpointId: WALNUT }), { action: 'set-up', canLink: false, meta: 'not set up yet · nearby' }],
      [{ ...fresh, endpointId: null }, heard({ localName: 'muon-m1-mal8a7f', display: 'M1 · 8a7f', endpointId: null }), { action: 'open' }]
    ] as const) {
      const list = rows({ found: [found], nearby: [sighting] })
      expect(list).toHaveLength(1)
      expect(list[0]).toMatchObject({ name: 'Mallow · 8A7F', ...expected })
    }
    // Another one with the same four characters is another one.
    expect(rows({ found: [{ ...fresh, endpointId: null }], nearby: [heard({ localName: 'muon-m1-wal8a7f', display: 'M1 · 8a7f', endpointId: null })] })).toHaveLength(2)
  })

  it('says when another device holds the printer', () => {
    const [row] = rows({ nearby: [heard({ advert: { unclaimed: true, busy: true, endpointPrefix: WALNUT.slice(0, 16) } })] })
    expect(row.meta).toBe('New · nearby · busy with another device')
  })

  it('explains a set-up printer that is only nearby, rather than opening it', () => {
    const [row] = rows({ nearby: [heard({ advert: { unclaimed: false, busy: false, endpointPrefix: WALNUT.slice(0, 16) } })] })
    expect(row).toMatchObject({ meta: 'Set up · nearby', action: 'nearby-info' })
  })

  it('lists a printer on this network and nearby once, by name', () => {
    const list = rows({ found: [lan('Walnut · 8987')], nearby: [heard()] })
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ host: '192.168.1.37', action: 'open', meta: '192.168.1.37 · not linked · show its code · nearby' })
    expect(list[0].nearby?.deviceId).toBe('dev-walnut')
  })

  it('lists a printer the service sees and this page hears once, by EndpointId, even under another name', () => {
    const list = rows({
      cloud: [{ printerId: WALNUT, name: 'Workshop', model: 'M1', linked: false, localAddrs: ['192.168.1.37'] }],
      nearby: [heard()]
    })
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ name: 'Workshop', cloudId: WALNUT, action: 'open' })
    expect(list[0].meta).toMatch(/ · nearby$/)
  })

  it('matches by the advertised prefix when the whole EndpointId is not known yet', () => {
    const list = rows({
      cloud: [{ printerId: WALNUT, name: 'Workshop', model: 'M1', linked: false, localAddrs: ['192.168.1.37'] }],
      nearby: [heard({ endpointId: null, localName: 'x', advert: { unclaimed: false, busy: false, endpointPrefix: WALNUT.slice(0, 16) } })]
    })
    expect(list).toHaveLength(1)
  })

  it('does not merge different printers', () => {
    const list = rows({ found: [lan('Boxwood · 367a')], nearby: [heard()] })
    expect(list.map(r => r.name)).toEqual(['Boxwood · 367a', 'Walnut · 8987'])
  })
})

describe('a printer on the account, heard nearby', () => {
  it('opens through the relay while it is online, keeping its one Bluetooth slot free', () => {
    const [row] = rows({ nearby: [heard()], account: [owned(WALNUT, 'Walnut', true)] })
    expect(row).toMatchObject({ name: 'Walnut', meta: 'In your account · nearby', action: 'open-cloud', cloudId: WALNUT })
  })

  it('opens over Bluetooth when it has no Wi-Fi', () => {
    const [row] = rows({ nearby: [heard()], account: [owned(WALNUT, 'Walnut', false)] })
    expect(row.action).toBe('open-bluetooth')
  })

  it('opens over Bluetooth when the service sees it but this page has no address for it', () => {
    const [row] = rows({
      cloud: [{ printerId: WALNUT, name: 'Walnut', model: 'M1', linked: true, localAddrs: [] }],
      nearby: [heard()],
      account: [owned(WALNUT, 'Walnut', true)]
    })
    expect(row).toMatchObject({ host: null, action: 'open-bluetooth' })
  })

  it('leaves another account’s printer to its owner', () => {
    const [row] = rows({
      cloud: [{ printerId: BOXWOOD, name: 'Boxwood', model: 'M1', linked: true, localAddrs: [] }],
      nearby: [heard({ endpointId: BOXWOOD, localName: 'boxwood-367a', display: 'Boxwood · 367a' })]
    })
    expect(row).toMatchObject({ action: 'open', host: null })
  })
})

describe('without Bluetooth', () => {
  it('knows the account\u2019s own printer by its id, with no owner email to be seen (KAN-12833)', () => {
    const linked = { ...lan('Walnut \u00b7 8987'), endpointId: WALNUT, link: { phase: 'linked' as const, account: '', connected: true } }
    const meta = (account: ReturnType<typeof owned>[]) => rows({ found: [linked], account }).find(r => r.lan)?.meta
    expect(meta([owned(WALNUT, 'Walnut', true)])).toContain('in your account')
    expect(meta([])).toContain('linked to an account')
  })

  it('claims a printer that reports no id only where the account\u2019s is listed at its address now, alone', () => {
    const silent = { ...lan('Walnut \u00b7 8987'), endpointId: null, link: { phase: 'linked' as const, account: '', connected: true } }
    const at = (printerId: string) => ({ printerId, name: 'x', model: 'M1', linked: true, localAddrs: [silent.host] })
    const meta = (more: Parameters<typeof rows>[0]) => rows({ found: [silent], owners: [owned(WALNUT, 'Walnut', true)], cloud: [], ...more }).find(r => r.lan)?.meta
    // Learned once, not listed now.
    rememberAddresses(WALNUT, [silent.host])
    expect(meta({})).toContain('linked to an account')
    localStorage.clear()
    expect(meta({ listed: [at(WALNUT)] })).toContain('in your account')
    expect(meta({ listed: [at(WALNUT), at(BOXWOOD)] })).toContain('linked to an account')
    expect(meta({ listed: [at(WALNUT)], answering: [silent, { ...silent, endpointId: BOXWOOD }] })).toContain('linked to an account')
  })

  it('lists the network as before', () => {
    const list = rows({
      found: [lan('Walnut · 8987')],
      cloud: [
        { printerId: WALNUT, name: 'Walnut · 8987', model: 'M1', linked: true, localAddrs: ['10.42.0.1', '192.168.1.37'] },
        { printerId: BOXWOOD, name: 'Boxwood', model: 'M1', linked: false, localAddrs: ['10.42.0.1', '192.168.1.40'] }
      ],
      account: [owned(WALNUT, 'Walnut', true)]
    })
    expect(list.map(r => [r.key, r.host, r.meta, r.action])).toEqual([
      [WALNUT, '192.168.1.37', '192.168.1.37 · in your account', 'open'],
      [BOXWOOD, '192.168.1.40', '192.168.1.40 · not linked to an account', 'open']
    ])
  })
})

describe('joins by EndpointId (KAN-403)', () => {
  it('joins a printer on this network to the one the service sees by its EndpointId, whatever the names say', () => {
    const list = rows({
      found: [lan('Muon-boxwood-367a', '192.168.137.88', BOXWOOD)],
      cloud: [{ printerId: BOXWOOD, name: 'Workshop', model: 'M1', linked: true, localAddrs: [] }]
    })
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ cloudId: BOXWOOD, host: '192.168.137.88' })
  })

  it('keeps two printers apart when their EndpointIds differ, though one name contains the other', () => {
    const list = rows({
      found: [lan('Boxwood · 367A', '192.168.137.88', BOXWOOD)],
      cloud: [{ printerId: WALNUT, name: 'Boxwood · 367A', model: 'M1', linked: true, localAddrs: [] }]
    })
    expect(list).toHaveLength(2)
  })
})

describe('a printer held over Bluetooth (KAN-5974)', () => {
  it('says Connected only while the route reports the link up, and Nearby once it is not', async () => {
    const printer = fakePrinter()
    const { endpoint } = fakeEndpoint()
    useBluetoothFor(EID, printer.device)
    const link = await bluetoothRouteFor(endpoint, EID)
    const sighting = heard({ deviceId: printer.device.id, endpointId: EID, held: true })
    expect(rows({ nearby: [sighting] })[0]).toMatchObject({ meta: 'Connected · Bluetooth', action: 'open-bluetooth' })

    await link?.disconnect()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(rows({ nearby: [sighting] })[0]).toMatchObject({ meta: 'Nearby · Bluetooth', action: 'open-bluetooth', status: 'nearby over Bluetooth' })

    stopUsingBluetoothFor(EID)
    sighting.held = false
    expect(rows({ nearby: [sighting] })[0].meta).toBe('nearby')
  })
})

// An unlinked printer can be completely set up. Only its own identity can say it is new.
it('KAN-14760: only the new printer has setup on a mixed network', () => {
  const fresh = { ...lan('New', undefined, WALNUT), setup: 'new' }
  const done = { ...lan('Saved', 'saved.local', BOXWOOD), setup: 'complete' }
  const listed = { printerId: WALNUT, name: fresh.name, linked: false, model: 'M1', localAddrs: [] }
  expect(rows({ found: [fresh, done] }).map(r => r.action)).toEqual(['set-up', 'open'])
  expect(rows({ found: [fresh, done], cloud: [listed] }).map(r => r.action)).toEqual(['set-up', 'open'])
  expect(rows({ found: [fresh], cloud: [{ ...listed, linked: true }] })[0].action).toBe('open')
  expect(rows({ found: [{ ...fresh, endpointId: null }] })[0].action).toBe('open')
})

it.each(['printing', 'paused', 'error'] as const)('KAN-14760: a new printer that reports %s opens, with or without its advert', state => {
  const fresh = { ...lan('New', undefined, WALNUT), setup: 'new', health: { state, checkedAt: 1 } }
  const [row] = rows({ found: [fresh] })
  expect(row.action).toBe('open')
  expect(row.meta).not.toContain('not set up yet')
  const sighting = heard({ advert: { unclaimed: true, busy: false, endpointPrefix: WALNUT.slice(0, 16) } })
  expect(rows({ found: [fresh], nearby: [sighting] })[0].action).toBe('open')
})
