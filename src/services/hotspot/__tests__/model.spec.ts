import { describe, expect, it } from 'vitest'
import { autoOffIn, connectedFor, dbmLevel, entryRouteLabel, escapeWifiQrField, hotspotCountTitle, hotspotDeviceCount, hotspotQrValue, networkRouteIcon, networkRouteLabel, normalizeStations } from '../model'

describe('normalizeStations (KAN-4297)', () => {
  it('reads the v2 answer that exists today', () => {
    expect(normalizeStations({ up: true, count: 2, auto_off_at: 1700000000 })).toEqual({
      up: true, count: 2, autoOffAt: 1700000000, requesterOnAp: null, clients: null
    })
  })

  it('reads the additive fields when they are there', () => {
    const s = normalizeStations({
      up: true,
      count: 1,
      auto_off_at: null,
      requester_on_ap: true,
      clients: [{ name: null, ip: '10.42.0.7', mac: 'aa:bb:cc:••:••:ef', connected_s: 720, signal_dbm: -52, you: true }]
    })
    expect(s?.requesterOnAp).toBe(true)
    expect(s?.clients).toEqual([{ name: null, ip: '10.42.0.7', mac: 'aa:bb:cc:••:••:ef', connectedSeconds: 720, signalDbm: -52, you: true }])
  })

  it.each([null, undefined, 'x', [], {}, { up: 'yes' }, { count: 3 }])('is null for %j', value => {
    expect(normalizeStations(value)).toBeNull()
  })

  it('falls back to the client list length when count is missing, and never goes negative', () => {
    expect(normalizeStations({ up: true, clients: [{ mac: 'a' }, { mac: 'b' }] })?.count).toBe(2)
    expect(normalizeStations({ up: true, count: -3 })?.count).toBe(0)
  })
})

describe('hotspotDeviceCount', () => {
  it('shows a count (even 0) only while the hotspot is up', () => {
    expect(hotspotDeviceCount(normalizeStations({ up: true, count: 0 }))).toBe(0)
    expect(hotspotDeviceCount(normalizeStations({ up: true, count: 2 }))).toBe(2)
    expect(hotspotDeviceCount(normalizeStations({ up: false, count: 2 }))).toBeNull()
    expect(hotspotDeviceCount(null)).toBeNull()
  })

  it('words the tooltip', () => {
    expect(hotspotCountTitle(2)).toBe("2 devices on the printer's hotspot")
    expect(hotspotCountTitle(1)).toBe("1 device on the printer's hotspot")
  })
})

describe('networkRouteLabel', () => {
  it('says "Through hotspot" when the printer says the request came from its hotspot', () => {
    expect(networkRouteLabel(true, 'boxwood.local')).toBe('Through hotspot')
  })

  it('trusts the printer over the address when it says it did not', () => {
    expect(networkRouteLabel(false, '10.42.0.1')).toBe('Connected locally')
  })

  it('falls back to the page address when the printer predates the field', () => {
    expect(networkRouteLabel(null, '10.42.0.1')).toBe('Through hotspot')
    expect(networkRouteLabel(undefined, '10.42.0.1')).toBe('Through hotspot')
    expect(networkRouteLabel(null, 'boxwood.local')).toBe('Connected locally')
    expect(networkRouteLabel(null, '192.168.1.20')).toBe('Connected locally')
  })
})

describe('networkRouteIcon (KAN-9221)', () => {
  it('wears the LAN glyph for a local connection, Wi-Fi only through the hotspot', () => {
    expect(networkRouteIcon(false)).toBe('lan')
    expect(networkRouteIcon(true)).toBe('wifi')
    expect(networkRouteIcon(null, 'boxwood.local')).toBe('lan')
    expect(networkRouteIcon(null, '10.42.0.1')).toBe('wifi')
  })
})

describe('WIFI: QR join string (KAN-9222)', () => {
  it('escapes every reserved character in a field', () => {
    expect(escapeWifiQrField('a\\b;c,d:e"f')).toBe('a\\\\b\\;c\\,d\\:e\\"f')
  })

  it('joins a secured hotspot with its key, escaped', () => {
    expect(hotspotQrValue('Muon;M1', 'p:a,s"s\\word', true))
      .toBe('WIFI:T:WPA;S:Muon\\;M1;P:p\\:a\\,s\\"s\\\\word;;')
  })

  it('joins an open hotspot with no key, and stays honest when a secured key is unknown', () => {
    expect(hotspotQrValue('Muon;M1', null, false)).toBe('WIFI:S:Muon\\;M1;T:nopass;H:false;;')
    expect(hotspotQrValue('Muon-M1', null, true)).toBe('')
    expect(hotspotQrValue('Muon-M1', '', undefined)).toBe('')
  })
})

describe('connectedFor', () => {
  it.each([[5, '5 s'], [720, '12 min'], [7500, '2 h 5 min'], [7200, '2 h'], [null, ''], [-1, '']])('%s is %j', (s, text) => {
    expect(connectedFor(s as number | null)).toBe(text)
  })
})

describe('entryRouteLabel: only the printer reached through its own hotspot says so', () => {
  it('labels the active local printer when the printer says the request came from its hotspot', () => {
    expect(entryRouteLabel('local', '10.0.0.5', true)).toBe('Through hotspot')
  })

  it('does not label a local card that is not the one Control is on, whatever the page address', () => {
    expect(entryRouteLabel(null, '10.0.0.7', true, '10.42.0.1')).toBe('On this network')
    expect(entryRouteLabel(null, '10.42.0.1', null, '10.42.0.1')).toBe('On this network')
  })

  it("uses the page address only for that printer's own page", () => {
    expect(entryRouteLabel('local', '10.42.0.1:80', null, '10.42.0.1')).toBe('Through hotspot')
    expect(entryRouteLabel('local', null, null, '10.42.0.1')).toBe('Through hotspot')
    expect(entryRouteLabel('local', '192.168.1.40', null, '10.42.0.1')).toBe('Connected locally')
  })

  it("the printer's own answer wins over the address", () => {
    expect(entryRouteLabel('local', '10.42.0.1', false, '10.42.0.1')).toBe('Connected locally')
  })
})

describe('autoOffIn', () => {
  const now = 1_700_000_000_000
  it.each([
    [1_700_000_000 + 25 * 60, 'Turns off in 25 min'],
    [(now + 90 * 60_000), 'Turns off in 1 h 30 min'],
    [1_700_000_000 - 5, null],
    [null, null]
  ])('%s is %j', (at, text) => {
    expect(autoOffIn(at as number | null, now)).toBe(text)
  })
})

describe('dbmLevel', () => {
  it.each([[-52, 4], [-60, 3], [-70, 2], [-80, 1], [null, 1]])('%s dBm is %s bars', (dbm, bars) => {
    expect(dbmLevel(dbm as number | null)).toBe(bars)
  })
})
