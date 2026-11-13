import { describe, expect, it } from 'vitest'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import type { CloudPrinter } from '@/services/muon-cloud/api'
import type { ForeignPrinterRecord, ForeignStatus } from '@/services/foreign-printers/types'
import { groupSummary, heatingTemp, jobName, printersPage, type PageSources, type PrinterTile, type TileJob } from '../model'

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

describe('heatingTemp', () => {
  type Heat = NonNullable<PrinterTile['heat']>
  /** A printer getting up to a print: before its first layer, unless a layer is given. */
  const tile = (heat: Partial<Heat> | null, extra: { state?: PrinterTile['state'], layer?: number | null, job?: boolean } = {}) => ({
    state: extra.state ?? 'printing',
    job: extra.job === false
      ? null
      : { file: 'a.gcode', progress: 1, secondsLeft: null, layer: extra.layer ?? null, layers: 40 } as TileJob,
    heat: heat && { nozzle: 220, nozzleTarget: 220, bed: 60, bedTarget: 60, ...heat }
  })

  it('is heating when a heater is more than 3 degrees below its target, and not at 3', () => {
    expect(heatingTemp(tile({ nozzle: 216 }))).toBe(216)
    expect(heatingTemp(tile({ nozzle: 217 }))).toBeNull()
    expect(heatingTemp(tile({ nozzle: 218 }))).toBeNull()
  })

  it('compares the temperature as reported and rounds only to show it', () => {
    // 3.4 below its target: heating, shown as 217. Rounding first (217) would have called it printing.
    expect(heatingTemp(tile({ nozzle: 216.6 }))).toBe(217)
    expect(heatingTemp(tile({ nozzle: 217.0 }))).toBeNull()
  })

  it('goes back to printing within 3 degrees, and when over the target', () => {
    expect(heatingTemp(tile({ nozzle: 217 }))).toBeNull()
    expect(heatingTemp(tile({ nozzle: 230 }))).toBeNull()
  })

  it('is not heating when the target is 0, null or unknown', () => {
    expect(heatingTemp(tile({ nozzle: 24, nozzleTarget: 0, bed: 23, bedTarget: 0 }))).toBeNull()
    expect(heatingTemp(tile({ nozzle: 24, nozzleTarget: null, bed: 23, bedTarget: null }))).toBeNull()
    expect(heatingTemp(tile({ nozzle: 24, nozzleTarget: undefined, bed: 23, bedTarget: undefined }))).toBeNull()
    expect(heatingTemp(tile({ nozzle: null, bed: null }))).toBeNull()
    expect(heatingTemp(tile(null))).toBeNull()
    expect(heatingTemp(null)).toBeNull()
  })

  it('takes the nozzle before the plate, and the plate only when the nozzle is there', () => {
    expect(heatingTemp(tile({ nozzle: 180, bed: 40 }))).toBe(180)
    expect(heatingTemp(tile({ nozzle: 218, bed: 40 }))).toBe(40)
    expect(heatingTemp(tile({ nozzle: 218, bed: 56 }))).toBe(56)
    expect(heatingTemp(tile({ nozzle: 218, bed: 57 }))).toBeNull()
  })

  it('is heating only before the print is on its first layer (KAN-2499)', () => {
    expect(heatingTemp(tile({ nozzle: 180 }, { layer: 0 }))).toBe(180)
    expect(heatingTemp(tile({ nozzle: 180 }, { layer: null }))).toBe(180)
    expect(heatingTemp(tile({ nozzle: 180 }, { layer: 1 }))).toBeNull()
    // A mid-print dip at layer 5 is still printing.
    expect(heatingTemp(tile({ nozzle: 205 }, { layer: 5 }))).toBeNull()
  })

  it('is heating when idle with a target set, and ready when idle with none', () => {
    expect(heatingTemp(tile({ nozzle: 24 }, { state: 'ready', job: false }))).toBe(24)
    expect(heatingTemp(tile({ nozzle: 24, nozzleTarget: 0, bed: 23, bedTarget: 0 }, { state: 'ready', job: false }))).toBeNull()
    expect(heatingTemp(tile({ nozzle: 218 }, { state: 'ready', job: false }))).toBeNull()
  })

  it('is not heating when paused, faulted or offline, whatever the heaters say', () => {
    for (const state of ['paused', 'error', 'offline', 'locked'] as const) {
      expect(heatingTemp(tile({ nozzle: 100 }, { state }))).toBeNull()
    }
  })

  it('reads the unrounded heaters from a printer status, with a print or without', () => {
    const page = printersPage(sources({
      directory: { cloud: [cloudEntry('c', 'Cedar', { health: 'printing' })], local: [], found: [] },
      status: { c: { reachable: true, state: 'printing', filename: 'a.gcode', progress: 0.04, extruder: { temperature: 216.6, target: 220 }, bed: { temperature: 60, target: 60 }, updatedAt: 1 } as never }
    }))
    const printing = page.printingNow[0]
    expect(printing.job).toMatchObject({ nozzle: 217, nozzleTarget: 220, bed: 60, bedTarget: 60 })
    expect(printing.heat).toEqual({ nozzle: 216.6, nozzleTarget: 220, bed: 60, bedTarget: 60 })
    expect(heatingTemp(printing)).toBe(217)

    const idle = printersPage(sources({
      directory: { cloud: [cloudEntry('d', 'Dune', { health: 'online' })], local: [], found: [] },
      status: { d: { reachable: true, state: 'ready', extruder: { temperature: 40, target: 220 }, bed: { temperature: 23, target: 0 }, updatedAt: 1 } as never }
    }))
    const tiles = idle.groups.flatMap(g => g.tiles).concat(idle.other)
    const dune = tiles.find(t => t.name === 'Dune')!
    expect(dune.job).toBeNull()
    expect(heatingTemp(dune)).toBe(40)
  })
})
