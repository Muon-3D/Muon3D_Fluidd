import { noteFoundNew, printerIsReady } from '@/services/muon-setup/waiting'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { stopUsingBluetoothFor, useBluetoothFor } from '@/services/muon-ble/link'
import { fakePrinter } from '@/services/muon-ble/__tests__/fakes'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import type { CloudPrinter } from '@/services/muon-cloud/api'
import type { ForeignPrinterRecord, ForeignStatus } from '@/services/foreign-printers/types'
import { hotspotState } from '@/services/hotspot/model'
import { directAddressState } from '@/services/muon-cloud/direct-address-state'
import { ConnectingWatch, CONNECTING_LIMIT_MS, groupSummary, jobName, printersPage, ROUTE_HOLD_MS, RouteLabelHold, type PageSources, type PrinterTile } from '../model'

function entry (key: string, fields: Partial<DirectoryEntry>): DirectoryEntry {
  return {
    key,
    section: 'local',
    name: key,
    endpointId: null,
    health: 'online',
    detail: 'Ready',
    host: '10.0.0.5',
    active: null,
    linkedTo: 'none',
    saved: [],
    ...fields
  }
}

function cloudPrinter (id: string, name: string): CloudPrinter {
  return { id, name, model: 'M1', version: '1', linked_at: 0, last_seen: 0, online: true, online_since: null }
}

function cloudEntry (id: string, name: string, fields: Partial<DirectoryEntry> = {}): DirectoryEntry {
  return entry(`cloud:${id}`, { section: 'cloud', name, cloud: cloudPrinter(id, name), linkedTo: 'mine', ...fields })
}

function sources (fields: Partial<PageSources>): PageSources {
  return {
    directory: { cloud: [], local: [], found: [] },
    groups: [],
    status: {},
    activeJob: null,
    signedIn: false,
    ...fields
  }
}

const names = (tiles: PrinterTile[]) => tiles.map(t => t.name)

describe('the Printers page', () => {
  it('keeps a reconnecting printer in its group with cached print data', () => {
    const page = printersPage(sources({
      directory: { cloud: [cloudEntry('b', 'Boxwood', { health: 'reconnecting', detail: 'Reconnecting…' })], local: [], found: [] },
      status: { b: { reachable: false, error: 'reconnecting', filename: 'part.gcode', progress: 0.42, updatedAt: 1 } }
    }))
    expect(page.groups[0].tiles[0]).toMatchObject({ label: 'Reconnecting…', job: { file: 'part.gcode', progress: 42 } })
    expect(page.offline).toHaveLength(0)
  })
  it('welcomes when nothing is saved, linked or found, signed out', () => {
    expect(printersPage(sources({})).welcome).toBe(true)
    expect(printersPage(sources({ signedIn: true })).welcome).toBe(false)
  })

  it('does not welcome once a printer turns up on this network', () => {
    const page = printersPage(sources({ directory: { cloud: [], local: [], found: [entry('found:a', { section: 'found', name: 'Rowan · 9F1D' })] } }))
    expect(page.welcome).toBe(false)
    expect(page.found).toHaveLength(1)
  })

  it('keeps foreign printers in Other printers and counts bridge-only records as offline', () => {
    const record: ForeignPrinterRecord = {
      id: 'foreign:bambu',
      kind: 'bambu',
      name: 'Bambu A1',
      host: '192.168.1.6',
      via: 'm1',
      m1Name: 'Workshop M1',
      formFactor: 'enclosed',
      credentialsRef: null,
      addedAt: 1
    }
    const status: ForeignStatus = {
      state: 'offline',
      message: 'Needs an M1 bridge',
      file: null,
      progress: null,
      timeLeft: null,
      temps: [],
      cameraUrl: null
    }
    const page = printersPage(sources({
      directory: {
        cloud: [],
        local: [],
        found: [],
        foreign: [entry('foreign:bambu', {
          section: 'foreign',
          name: record.name,
          host: record.host,
          health: 'offline',
          detail: status.message!,
          foreign: { record, status }
        })]
      }
    }))
    expect(page.other.map(tile => [tile.name, tile.state])).toEqual([['Bambu A1', 'offline']])
    expect(page.counts).toMatchObject({ printers: 1, offline: 1 })
    expect(page.welcome).toBe(false)
  })

  it('keeps a foreign print on its Other printers card, not Printing now', () => {
    const record: ForeignPrinterRecord = {
      id: 'foreign:voron',
      kind: 'moonraker',
      name: 'Workshop Voron',
      model: 'Voron 2.4',
      host: '192.168.1.25',
      via: 'direct',
      formFactor: 'open-frame',
      credentialsRef: null,
      addedAt: 1
    }
    const status: ForeignStatus = {
      state: 'printing',
      message: 'Printing',
      file: 'bracket.gcode',
      progress: 0.62,
      timeLeft: 1800,
      temps: [],
      cameraUrl: null
    }
    const page = printersPage(sources({
      directory: {
        cloud: [],
        local: [],
        found: [],
        foreign: [entry('foreign:voron', {
          section: 'foreign',
          name: record.name,
          host: record.host,
          health: 'printing',
          detail: status.message!,
          foreign: { record, status }
        })]
      }
    }))

    expect(page.printingNow).toEqual([])
    expect(page.other[0]).toMatchObject({ state: 'printing', label: '62%', job: { progress: 62, file: 'bracket.gcode' } })
    expect(page.counts).toMatchObject({ printers: 1, printing: 1 })
  })

  it('puts the account printers in their groups, in the groups\' order, and the rest after', () => {
    const page = printersPage(sources({
      signedIn: true,
      directory: {
        cloud: [cloudEntry('b', 'muon-boxwood-367a'), cloudEntry('w', 'muon-walnut-8987'), cloudEntry('m', 'muon-maple-1c04')],
        local: [],
        found: []
      },
      groups: [{ id: 'g1', name: 'Workshop', printers: ['w', 'b'] }]
    }))
    expect(page.groups.map(g => g.name)).toEqual(['Workshop', 'Not in a group'])
    expect(names(page.groups[0].tiles)).toEqual(['Walnut', 'Boxwood'])
    expect(names(page.groups[1].tiles)).toEqual(['Maple'])
    expect(page.groups[0].editable).toBe(true)
  })

  it('keeps an empty group of yours, to drop printers into', () => {
    const page = printersPage(sources({ signedIn: true, groups: [{ id: 'g1', name: 'Classroom', printers: [] }] }))
    expect(page.groups.map(g => g.name)).toEqual(['Classroom'])
  })

  it('lists printers saved in this browser in a group of their own', () => {
    const page = printersPage(sources({ directory: { cloud: [], local: [entry('local:a', { name: 'muon-hazel-52be' })], found: [] } }))
    expect(page.groups.map(g => g.name)).toEqual(['Saved in this browser'])
  })

  it('keeps an offline printer in its group, in order, marked Offline (I-133)', () => {
    const page = printersPage(sources({
      signedIn: true,
      directory: {
        cloud: [
          cloudEntry('a', 'muon-ash-1111'),
          cloudEntry('e', 'muon-elm-7a20', { health: 'offline', detail: 'Last seen 2 days ago' }),
          cloudEntry('o', 'muon-oak-2222')
        ],
        local: [],
        found: []
      },
      groups: [{ id: 'g1', name: 'Office', printers: ['a', 'e', 'o'] }]
    }))
    expect(names(page.groups[0].tiles)).toEqual(['Ash', 'Elm', 'Oak'])
    expect(page.groups[0].tiles[1].state).toBe('offline')
    expect(page.groups[0].tiles[1].label).toBe('Offline')
    expect(page.offline).toHaveLength(0)
    expect(page.counts.offline).toBe(1)
  })

  it('still lists an offline printer that is in no group under Offline', () => {
    const page = printersPage(sources({
      signedIn: true,
      directory: { cloud: [cloudEntry('e', 'muon-elm-7a20', { health: 'offline' })], local: [], found: [] }
    }))
    expect(names(page.offline)).toEqual(['Elm'])
  })

  it('shows a printing printer in Printing now and keeps it in its group', () => {
    const page = printersPage(sources({
      signedIn: true,
      directory: { cloud: [cloudEntry('b', 'muon-boxwood-367a', { health: 'printing' })], local: [], found: [] },
      groups: [{ id: 'g1', name: 'Workshop', printers: ['b'] }],
      status: { b: { reachable: true, filename: 'prints/ngmi_stamp.gcode', progress: 0.42, printDuration: 600, updatedAt: 1 } }
    }))
    expect(names(page.printingNow)).toEqual(['Boxwood'])
    expect(page.printingNow[0].groupName).toBe('Workshop')
    expect(page.printingNow[0].label).toBe('42%')
    expect(page.printingNow[0].detail).toBe('ngmi_stamp')
    expect(page.printingNow[0].job?.secondsLeft).toBeCloseTo(600 / 0.42 - 600)
    expect(names(page.groups[0].tiles)).toEqual(['Boxwood'])
  })

  it('reads the print on the printer Fluidd is on from its own socket', () => {
    const page = printersPage(sources({
      directory: { cloud: [], local: [entry('local:a', { name: 'muon-boxwood-367a', health: 'printing', active: 'local' })], found: [] },
      activeJob: { file: 'bracket.gcode', progress: 99, secondsLeft: 60, layer: 27, layers: 63, nozzle: 215, bed: 60 }
    }))
    expect(page.printingNow[0].job?.layer).toBe(27)
    expect(page.printingNow[0].label).toBe('99%')
  })

  it('says "Through hotspot" only on the local printer that is reached through its hotspot, not on every local card', () => {
    hotspotState.stations = { up: true, count: 1, autoOffAt: null, requesterOnAp: true, clients: null }
    try {
      const page = printersPage(sources({
        directory: {
          cloud: [],
          local: [
            entry('local:a', { name: 'muon-boxwood-367a', active: 'local', host: '10.42.0.1' }),
            entry('local:b', { name: 'muon-walnut-8987', host: '192.168.1.40' })
          ],
          found: []
        }
      }))
      const tiles = page.groups.flatMap(g => g.tiles).concat(page.printingNow)
      const detail = (name: string) => tiles.find(t => t.name === name)?.detail
      expect(detail('Boxwood')).toBe('Through hotspot')
      expect(detail('Walnut')).toBe('On this network')
    } finally {
      hotspotState.stations = null
    }
  })

  it('a page served from the hotspot address does not label a printer at another address', () => {
    vi.stubGlobal('location', { ...window.location, hostname: '10.42.0.1' })
    try {
      const page = printersPage(sources({
        directory: { cloud: [], local: [entry('local:b', { name: 'muon-walnut-8987', active: 'local', host: '192.168.1.40' })], found: [] }
      }))
      const tile = page.groups.flatMap(g => g.tiles).concat(page.printingNow).find(t => t.name === 'Walnut')
      expect(tile?.detail).toBe('Connected locally')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('counts who needs you: paused and faulted printers', () => {
    const page = printersPage(sources({
      directory: {
        cloud: [],
        local: [
          entry('local:a', { health: 'paused' }),
          entry('local:b', { health: 'error' }),
          entry('local:c', { health: 'online' })
        ],
        found: []
      }
    }))
    expect(page.counts).toMatchObject({ printers: 3, needsYou: 2, ready: 1, printing: 0 })
  })

  it('does not count a printer it cannot reach as one that needs you', () => {
    const page = printersPage(sources({
      signedIn: true,
      directory: { cloud: [cloudEntry('w', 'muon-walnut-8987', { health: 'error', detail: 'Unreachable: timed out' })], local: [], found: [] },
      status: { w: { reachable: false, error: 'timed out', updatedAt: 1 } }
    }))
    expect(page.groups[0].tiles[0]).toMatchObject({ state: 'unreachable', label: 'Unreachable', tone: 'off' })
    expect(page.counts.needsYou).toBe(0)
  })

  it("shows a fault on the printer Fluidd is on locally, whatever the account's way in says", () => {
    const page = printersPage(sources({
      signedIn: true,
      directory: { cloud: [cloudEntry('w', 'muon-walnut-8987', { health: 'error', active: 'local', detail: 'Klipper: shutdown' })], local: [], found: [] },
      status: { w: { reachable: false, error: 'timed out', updatedAt: 1 } }
    }))
    expect(page.groups[0].tiles[0].state).toBe('error')
    expect(page.counts.needsYou).toBe(1)
  })

  it('keeps "Not in a group" as a place to drop, even when every printer is in a group', () => {
    const page = printersPage(sources({
      signedIn: true,
      directory: { cloud: [cloudEntry('b', 'muon-boxwood-367a')], local: [], found: [] },
      groups: [{ id: 'g1', name: 'Workshop', printers: ['b'] }]
    }))
    expect(page.groups.map(g => [g.name, g.tiles.length])).toEqual([['Workshop', 1], ['Not in a group', 0]])
  })

  it('puts printers shared with you in their own group, each tagged with who shared it', () => {
    const shared = (id: string, name: string, by: string) => cloudEntry(id, name, { cloud: { ...cloudPrinter(id, name), shared: true, role: 'operator', sharer: { account_id: `a-${by}`, display_name: by } } })
    const page = printersPage(sources({
      signedIn: true,
      directory: { cloud: [cloudEntry('b', 'Boxwood'), shared('e', 'Elder', 'Mara'), shared('j', 'Juniper', 'Tom')], local: [], found: [] },
      groups: [{ id: 'g1', name: 'Workshop', printers: ['b'] }]
    }))
    expect(page.groups.map(g => [g.name, names(g.tiles)])).toEqual([['Workshop', ['Boxwood']], ['Not in a group', []], ['Shared with you', ['Elder', 'Juniper']]])
    expect(page.groups[2].tiles.map(t => t.sharedBy)).toEqual(['Mara', 'Tom'])
    expect(page.groups[0].tiles[0].sharedBy).toBeNull()
  })

  it('keeps a shared printer you put in one of your groups there, still tagged', () => {
    const page = printersPage(sources({
      signedIn: true,
      directory: { cloud: [cloudEntry('e', 'Elder', { cloud: { ...cloudPrinter('e', 'Elder'), shared: true, shared_by: 'Mara' } })], local: [], found: [] },
      groups: [{ id: 'g1', name: 'Workshop', printers: ['e'] }]
    }))
    expect(page.groups.map(g => g.name)).toEqual(['Workshop', 'Not in a group'])
    expect(page.groups[0].tiles[0].sharedBy).toBe('Mara')
  })

  it('still counts a printer that answered with a fault', () => {
    const page = printersPage(sources({
      signedIn: true,
      directory: { cloud: [cloudEntry('w', 'muon-walnut-8987', { health: 'error' })], local: [], found: [] },
      status: { w: { reachable: true, state: 'error', updatedAt: 1 } }
    }))
    expect(page.counts.needsYou).toBe(1)
  })

  it('calls a found printer that is not set up yet new', () => {
    const found = entry('found:r', {
      section: 'found',
      name: 'muon-rowan-9f1d',
      health: 'available',
      row: { key: 'r', name: 'Rowan', host: null, meta: '', status: '', linked: false, canLink: false, action: 'set-up' }
    })
    const page = printersPage(sources({ directory: { cloud: [], local: [], found: [found] } }))
    expect(page.found[0]).toMatchObject({ state: 'new', label: 'New', tone: 'info' })
  })

  it('calls the printer Control is on new, too, while it takes only its set-up; not one that needs you', () => {
    const own = entry('local:m', { section: 'local', name: 'Mallow', host: '10.42.0.1', health: 'locked', detail: 'Needs access · 10.42.0.1', saved: [{ name: 'Mallow', apiUrl: 'http://10.42.0.1', socketUrl: '', active: true }] as never })
    const tile = () => printersPage(sources({ directory: { cloud: [], local: [own], found: [] } }))
    expect(tile().groups.flatMap(g => g.tiles)[0].state).toBe('locked')
    noteFoundNew('http://10.42.0.1', '8a7f')
    expect(tile().groups.flatMap(g => g.tiles)[0]).toMatchObject({ state: 'new', label: 'New', detail: 'Not set up yet' })
    expect(tile().counts.needsYou).toBe(0)
    printerIsReady('http://10.42.0.1')
    expect(tile().groups.flatMap(g => g.tiles)[0].state).toBe('locked')
  })

  it('says printing, paused and error before new', () => {
    noteFoundNew('http://10.42.0.1', '8a7f')
    for (const health of ['printing', 'paused', 'error'] as const) {
      const own = entry('local:m', { section: 'local', name: 'Mallow', host: '10.42.0.1', health, saved: [{ name: 'Mallow', apiUrl: 'http://10.42.0.1', socketUrl: '', active: true }] as never })
      expect(printersPage(sources({ directory: { cloud: [], local: [own], found: [] } })).groups.flatMap(g => g.tiles).concat(printersPage(sources({ directory: { cloud: [], local: [own], found: [] } })).printingNow)[0].state).toBe(health)
    }
    printerIsReady('http://10.42.0.1')
  })
})

describe('a group\'s summary', () => {
  const tile = (state: PrinterTile['state']) => ({ state } as PrinterTile)

  it('puts anyone needing you first', () => {
    expect(groupSummary([tile('ready'), tile('paused')])).toEqual({ text: '1 needs you', tone: 'warn' })
  })

  it('says all ready when they are', () => {
    expect(groupSummary([tile('ready'), tile('ready')])).toEqual({ text: 'All ready', tone: 'ok' })
  })

  it('counts printing and ready', () => {
    expect(groupSummary([tile('printing'), tile('ready'), tile('ready')])).toEqual({ text: '1 printing · 2 ready', tone: 'run' })
  })
})

describe('a job\'s name', () => {
  it('drops the folders and the G-code extension', () => {
    expect(jobName('prints/ngmi_stamp.gcode')).toBe('ngmi_stamp')
    expect(jobName('bracket.bgcode')).toBe('bracket')
    expect(jobName(null)).toBeNull()
  })
})

describe('a printer found on this network, printing', () => {
  const walnut = entry('found:walnut', {
    section: 'found',
    name: 'Walnut · 8987',
    health: 'printing',
    detail: 'Printing · 192.168.137.73',
    host: '192.168.137.73',
    linkedTo: 'other',
    lan: {
      host: '192.168.137.73',
      apiUrl: 'http://192.168.137.73',
      name: 'Walnut · 8987',
      endpointId: null,
      link: { phase: 'linked' },
      health: {
        state: 'printing',
        checkedAt: 1,
        status: {
          reachable: true,
          state: 'printing',
          filename: 'Harry/tray_v2_PETG.gcode',
          progress: 0.56,
          printDuration: 2900,
          layer: 22,
          totalLayers: 40,
          extruder: { temperature: 239.6, target: 240 },
          bed: { temperature: 79.8, target: 80 },
          material: { name: 'PETG', colour: '#2F63C6' },
          updatedAt: 1
        }
      }
    } as never
  })

  it('leads the page with its job, progress, layer, temperatures and spool, before anyone opens it', () => {
    // 14 Oct: Walnut showed only its name and "Printing" until Jack
    // connected to it and came back.
    const page = printersPage(sources({ directory: { cloud: [], local: [], found: [walnut] } }))

    expect(names(page.printingNow)).toEqual(['Walnut'])
    expect(page.printingNow[0].job).toEqual({
      file: 'Harry/tray_v2_PETG.gcode',
      progress: 56,
      secondsLeft: expect.any(Number),
      layer: 22,
      layers: 40,
      nozzle: 240,
      bed: 80,
      nozzleTarget: 240,
      bedTarget: 80,
      material: { name: 'PETG', colour: '#2F63C6' }
    })
    expect(page.printingNow[0].label).toBe('56%')
    expect(page.printingNow[0].detail).toBe('tray_v2_PETG')
  })

  it('shows a cloud printer that the service cannot reach from what this network says', () => {
    const boxwood = cloudEntry('b', 'Boxwood', { health: 'printing', lan: walnut.lan })
    const page = printersPage(sources({
      directory: { cloud: [boxwood], local: [], found: [] },
      status: { b: { reachable: false, error: 'reconnecting', updatedAt: 1 } }
    }))
    expect(page.printingNow[0].job).toMatchObject({ file: 'Harry/tray_v2_PETG.gcode', progress: 56 })
  })
})

describe('tile job temperatures', () => {
  it('reads the targets from a printer status', () => {
    const page = printersPage(sources({
      directory: { cloud: [cloudEntry('c', 'Cedar', { health: 'printing' })], local: [], found: [] },
      status: { c: { reachable: true, state: 'printing', filename: 'a.gcode', progress: 0.04, extruder: { temperature: 180, target: 220 }, bed: { temperature: 60, target: 60 }, updatedAt: 1 } as never }
    }))
    expect(page.printingNow[0].job).toMatchObject({ nozzle: 180, nozzleTarget: 220, bed: 60, bedTarget: 60 })
  })
})

describe('route line through a Bluetooth to LAN handoff (KAN-4994)', () => {
  const lineOf = (e: DirectoryEntry, routeHold: RouteLabelHold, now: number) => {
    const page = printersPage(sources({ directory: { cloud: [e], local: [], found: [] }, signedIn: true, routeHold, now }))
    return page.groups.flatMap(g => g.tiles).find(t => t.key === e.key)?.detail ?? page.offline.concat(page.other).find(t => t.key === e.key)?.detail
  }
  const bluetooth = () => cloudEntry('p1', 'Boxwood', { host: null, route: 'bluetooth' })
  // Bluetooth has gone, the LAN has no address yet, and the cloud record alone would read as remote.
  const between = () => cloudEntry('p1', 'Boxwood', { host: null })
  const onLan = () => cloudEntry('p1', 'Boxwood', { host: '10.0.0.5', active: 'local' })

  it('holds the Bluetooth line, not "Remote, over the cloud", until the LAN is carrying', () => {
    const hold = new RouteLabelHold()
    expect(lineOf(bluetooth(), hold, 0)).toBe('Via Bluetooth')
    expect(lineOf(between(), hold, 50)).toBe('Via Bluetooth')
    expect(lineOf(onLan(), hold, 100)).not.toBe('Via Bluetooth')
    expect(lineOf(onLan(), hold, 100)).not.toBe('Remote, over the cloud')
  })

  it('does not hold forever: with nothing carrying after the hold, its own line shows', () => {
    const hold = new RouteLabelHold()
    lineOf(bluetooth(), hold, 0)
    expect(lineOf(between(), hold, ROUTE_HOLD_MS + 1)).toBe('Not connected')
  })

  it('without a hold, a printer that was never carried shows its own line', () => {
    expect(lineOf(between(), new RouteLabelHold(), 0)).toBe('Not connected')
  })
})

describe('a held Bluetooth route with no carrying link is never Muon3D (KAN-7832)', () => {
  const lineOf = (e: DirectoryEntry) => {
    const page = printersPage(sources({ directory: { cloud: [e], local: [], found: [] }, signedIn: true }))
    return page.groups.flatMap(g => g.tiles).find(t => t.key === e.key)?.detail
  }
  afterEach(() => { stopUsingBluetoothFor('p1') })

  it('reads Bluetooth not connected, not "Remote, over the cloud"', () => {
    const e = cloudEntry('p1', 'Boxwood', { host: null, active: 'cloud' })
    expect(lineOf(e)).toBe('Not connected')
    useBluetoothFor('p1', fakePrinter().device)
    expect(lineOf(e)).toBe('Bluetooth not connected')
  })
})

describe('a printer connected by its LAN address (KAN-6283)', () => {
  const lineOf = (e: DirectoryEntry) => {
    const page = printersPage(sources({ directory: { cloud: [e], local: [], found: [] }, signedIn: true, now: 0 }))
    return page.groups.flatMap(g => g.tiles).find(t => t.key === e.key)?.detail ?? page.offline.concat(page.other).find(t => t.key === e.key)?.detail
  }
  // An account printer opened in place at its address: it is the one Fluidd is on, with no discovered host.
  const direct = () => cloudEntry('p1', 'Boxwood', {
    host: null, active: 'local', saved: [{ name: 'Boxwood', apiUrl: 'http://192.168.1.20', socketUrl: 'ws://192.168.1.20/websocket', active: true }]
  })

  it('reads "Connected on your network, without encryption", not "Remote, over the cloud"', () => {
    directAddressState.host = '192.168.1.20'
    expect(lineOf(direct())).toBe('Connected on your network, without encryption')
    directAddressState.host = null
    expect(lineOf(direct())).toBe('Connected locally')
  })
})

describe('"Connecting" is bounded when nothing answers (KAN-9445)', () => {
  const stuck = () => cloudEntry('p9', 'Newt', { health: 'connecting', host: null, detail: 'Connecting…' })
  const tileAt = (watch: ConnectingWatch, now: number, fields: Partial<PageSources> = {}, e: DirectoryEntry = stuck()) => {
    const page = printersPage(sources({ directory: { cloud: [e], local: [], found: [] }, signedIn: true, connecting: watch, now, ...fields }))
    return page.groups.concat().flatMap(g => g.tiles).concat(page.offline, page.other).find(t => t.key === e.key)!
  }

  it('reads Connecting at 0 s and 10 s, then Not reachable at 21 s', () => {
    const watch = new ConnectingWatch()
    expect(tileAt(watch, 0).label).toBe('Connecting')
    const mid = tileAt(watch, 10000)
    expect(mid.state).toBe('connecting')
    expect(mid.label).toBe('Connecting')
    const late = tileAt(watch, 21000)
    expect(late.state).toBe('unreachable')
    expect(late.label).toBe('Not reachable')
    expect(CONNECTING_LIMIT_MS).toBeLessThanOrEqual(21000)
  })

  it('goes back to normal at once when a status row arrives', () => {
    const watch = new ConnectingWatch()
    tileAt(watch, 0)
    expect(tileAt(watch, 21000).label).toBe('Not reachable')
    const back = tileAt(watch, 22000, { status: { p9: { reachable: true, state: 'idle' } as any } }, cloudEntry('p9', 'Newt', { health: 'online' }))
    expect(back.state).toBe('ready')
    // The clock starts again if it goes quiet again.
    expect(tileAt(watch, 23000).label).toBe('Connecting')
  })

  it('starts a fresh limit when a tile leaves the page and comes back, and after a reset', () => {
    const watch = new ConnectingWatch()
    tileAt(watch, 0)
    expect(tileAt(watch, 21000).label).toBe('Not reachable')
    // A compute without the tile (sign-out, another account's list).
    printersPage(sources({ signedIn: true, connecting: watch, now: 22000 }))
    const back = tileAt(watch, 30000)
    expect(back.label).toBe('Connecting')
    expect(tileAt(watch, 49000).label).toBe('Connecting')
    expect(tileAt(watch, 50500).label).toBe('Not reachable')
    watch.reset()
    expect(tileAt(watch, 51000).label).toBe('Connecting')
  })

  it('bounds a tile whose status row says it is not reachable', () => {
    const watch = new ConnectingWatch()
    const status = { p9: { reachable: false, error: 'offline' } as any }
    tileAt(watch, 0, { status })
    expect(tileAt(watch, 21000, { status }).label).toBe('Not reachable')
  })

  it('never bounds a tile with a LAN record', () => {
    const watch = new ConnectingWatch()
    const lan = { host: '10.0.0.5', apiUrl: 'http://10.0.0.5', endpointId: 'p9', name: 'Newt', link: { phase: 'linked', account: null }, health: null } as any
    const onLan = cloudEntry('p9', 'Newt', { health: 'connecting', host: '10.0.0.5', lan })
    tileAt(watch, 0, {}, onLan)
    expect(tileAt(watch, 60000, {}, onLan).state).toBe('connecting')
  })

  it('does not bound a tile with an open socket, and reports when the next one is due', () => {
    const watch = new ConnectingWatch()
    const opening = cloudEntry('p9', 'Newt', { health: 'connecting', active: 'cloud' })
    tileAt(watch, 0, {}, opening)
    expect(tileAt(watch, 60000, {}, opening).state).toBe('connecting')
    const w2 = new ConnectingWatch()
    tileAt(w2, 1000)
    expect(w2.nextDue(6000)).toBe(CONNECTING_LIMIT_MS - 5000)
  })
})

describe('"On this network" is not Connecting (KAN-9445)', () => {
  const beside = () => entry('local:newt', { name: 'Newt', health: 'available', detail: 'On this network', host: null })
  const tileOf = (watch: ConnectingWatch | undefined, now: number) => {
    const page = printersPage(sources({ directory: { cloud: [], local: [beside()], found: [] }, signedIn: true, connecting: watch, now }))
    return page.groups.flatMap(g => g.tiles).concat(page.offline, page.other).find(t => t.key === 'local:newt')!
  }

  it('a saved printer beside this browser, not yet read, shows On this network, not Connecting', () => {
    const tile = tileOf(undefined, 0)
    expect(tile.state).toBe('here')
    expect(tile.label).toBe('On this network')
    expect(tile.state).not.toBe('connecting')
  })

  it('and one that is never read ends in Not reachable after the limit, like Connecting', () => {
    const watch = new ConnectingWatch()
    expect(tileOf(watch, 1000).state).toBe('here')
    expect(tileOf(watch, 1000 + CONNECTING_LIMIT_MS - 1000).state).toBe('here')
    const late = tileOf(watch, 1000 + CONNECTING_LIMIT_MS + 5000)
    expect(late.state).toBe('unreachable')
    expect(late.label).toBe('Not reachable')
  })

  it('a failed status read gives Not reachable at once, and a later success gives the real state', () => {
    const saved = { name: 'Newt', apiUrl: 'https://aaaaaaaaaaaaaaaaaaaa.muonlan.net', socketUrl: 'wss://aaaaaaaaaaaaaaaaaaaa.muonlan.net/websocket', active: false }
    const withSaved = entry('local:newt', { name: 'Newt', health: 'available', detail: 'On this network', host: null, saved: [saved] })
    const tile = (e: DirectoryEntry, unread: Record<string, number>) => {
      const page = printersPage(sources({ directory: { cloud: [], local: [e], found: [] }, signedIn: true, unread }))
      return page.groups.flatMap(g => g.tiles).concat(page.offline, page.other).find(t => t.key === 'local:newt')!
    }
    expect(tile(withSaved, {}).state).toBe('here')
    const failed = tile(withSaved, { 'aaaaaaaaaaaaaaaaaaaa.muonlan.net': 1 })
    expect(failed.state).toBe('unreachable')
    expect(failed.label).toBe('Not reachable')
    // The next read answers: the entry is read (a LAN record), so its real state shows, whatever the old mark said.
    const read = entry('local:newt', { name: 'Newt', health: 'online', detail: 'Ready', host: 'aaaaaaaaaaaaaaaaaaaa.muonlan.net', saved: [saved] })
    expect(tile(read, {}).state).toBe('ready')
  })

  it('an account printer online at the service only (no sign of being here) still waits, then ends in Not reachable', () => {
    const watch = new ConnectingWatch()
    const at = (now: number) => {
      const page = printersPage(sources({ directory: { cloud: [cloudEntry('p9', 'Newt', { health: 'available', host: null, detail: 'Available over the cloud' })], local: [], found: [] }, signedIn: true, connecting: watch, now }))
      return page.groups.flatMap(g => g.tiles).concat(page.offline, page.other)[0]
    }
    expect(at(1000).state).toBe('connecting')
    expect(at(1000 + CONNECTING_LIMIT_MS + 1000).state).toBe('unreachable')
  })

  it('a found printer still reads Ready', () => {
    const page = printersPage(sources({ directory: { cloud: [], local: [], found: [entry('found:n', { section: 'found', name: 'N', health: 'available' })] } }))
    expect(page.found.map(t => t.state)).toEqual(['ready'])
  })
})

it('counts a grouped offline printer once and preserves its last successful LAN contact', () => {
  const printer = cloudEntry('p', 'Pine', { health: 'offline', endpointId: 'p' })
  const page = printersPage(sources({
    directory: { cloud: [printer], local: [], found: [] },
    groups: [{ id: 'g', name: 'Studio', printers: ['p'] }],
    status: { p: { reachable: false, error: 'offline', updatedAt: 99, lastContactAt: 10 } },
    lastContact: { p: 20 }
  }))
  expect(page.counts.offline).toBe(1)
  expect(page.offline).toHaveLength(0)
  expect(page.groups[0].tiles[0].lastContactAt).toBe(20)
})

it('keeps unrounded heat history separate per printer and sensor, including across a lost poll', () => {
  const history = new Map()
  const read = (key: string, temperature: number, age = 0, reachable = true) => {
    const input = sources({
      directory: { cloud: [cloudEntry(key, key)], local: [], found: [] },
      status: { [key]: { reachable, updatedAt: 100000 - age, extruder: { temperature, target: 0 }, bed: { temperature: 49, target: 0 } } },
      now: 100000
    })
    return printersPage({ ...input, heaterHistory: history }).groups[0].tiles[0].heaterLines
  }
  expect(read('a', 50.1)).toEqual(['Nozzle 50° Cooling', 'Bed 49° Off'])
  expect(read('b', 49)?.[0]).toBe('Nozzle 49° Off')
  expect(read('a', 49, 0, false)?.[0]).toBe('Nozzle — Unknown · Old 49°')
  expect(read('a', 49)?.[0]).toBe('Nozzle 49° Cooling')
  expect(read('a', 48)?.[0]).toBe('Nozzle 48° Off')
  expect(read('a', 23, 61000)?.[0]).toBe('Nozzle — Unknown · Old 23°')
  expect(read('a', NaN)?.[0]).toBe('Nozzle — Unknown')
})

it('gives cards and rows only the last values and time after a foreign error or silence', () => {
  const record: ForeignPrinterRecord = { id: 'item', name: '', host: '', kind: 'moonraker', via: 'direct', formFactor: 'open-frame', credentialsRef: null, addedAt: 0 }
  const tempsAt = new Date(2026, 0, 2, 15, 4, 5).getTime()
  const read = (state: ForeignStatus['state'], age: number) => {
    const status: ForeignStatus = {
      state,
      tempsAt,
      message: null,
      file: null,
      progress: null,
      timeLeft: null,
      cameraUrl: null,
      temps: [{ id: 'nozzle', actual: 61, target: 0 }, { id: 'bed', actual: -25, target: null }, { id: 'chamber', actual: 34, target: null }]
    }
    return printersPage(sources({ foreign: [entry('item', { section: 'foreign', foreign: { record, status } })], now: tempsAt + age })).other[0].heaterLines
  }
  const old = ['Nozzle Old 61° · 15:04:05', 'Bed Old -25° · 15:04:05', 'Chamber Old 34° · 15:04:05']
  expect(read('error', 1)).toEqual(old)
  expect(read('idle', 19999)).toEqual(['Nozzle 61° Cooling', 'Bed -25°', 'Chamber 34°'])
  expect(read('printing', 20000)).toEqual(old)
})

it('uses the plate report on polled cards before the M1 temperature fallback', async () => {
  const { statusFrom, STATUS_QUERY } = await import('@/services/muon-cloud/status')
  const read = (model: string, plate?: string) => {
    const data = statusFrom({ heater_bed: { temperature: -25, target: 0 }, webhooks: { state: 'ready' }, m1_machine: plate ? { conditions: { plate } } : undefined })
    const directory = { local: [], found: [], cloud: [cloudEntry('p', '', { cloud: { ...cloudPrinter('p', ''), model } })] }
    return printersPage(sources({ directory, status: { p: { reachable: true, updatedAt: Date.now(), ...data } } })).groups[0].tiles[0].heaterLines?.[1]
  }
  expect(read('M1')).toBe('Bed No plate')
  expect(read('M1', 'present')).toBe('Bed -25° Off')
  expect(read('other')).toBe('Bed -25° Off')
  expect(STATUS_QUERY).toContain('m1_machine=faults,conditions')
})

it.each(['printing', 'paused', 'error'] as const)('KAN-14760: a new printer that reports %s shows that, not set-up', health => {
  const found = entry('found:r', {
    section: 'found',
    health,
    row: { key: 'r', name: 'Rowan', host: null, meta: '', status: '', linked: false, canLink: false, action: 'set-up' }
  })
  const page = printersPage(sources({ directory: { cloud: [], local: [], found: [found] } }))
  expect(page.found[0].state).toBe(health)
  expect(page.printingNow).toHaveLength(health === 'error' ? 0 : 1)
})

it.each(['printing', 'paused', 'error'] as const)('KAN-14952: a saved printer that says it is new and reports %s shows that, not set-up', health => {
  const own = (now: DirectoryEntry['health']) => entry('local:m', { health: now, saved: [{ name: 'Mallow', apiUrl: 'http://10.42.0.1', socketUrl: '', active: true }] as never })
  const state = (now: DirectoryEntry['health']) => printersPage(sources({ directory: { cloud: [], local: [own(now)], found: [] } })).groups.flatMap(g => g.tiles)[0].state
  noteFoundNew('http://10.42.0.1', '8a7f')
  try {
    expect(state('online')).toBe('new')
    expect(state(health)).toBe(health)
  } finally {
    printerIsReady('http://10.42.0.1')
  }
})
