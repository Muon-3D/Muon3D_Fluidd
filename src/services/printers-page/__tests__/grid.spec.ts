import { describe, expect, it } from 'vitest'
import { mount, shallowMount } from '@vue/test-utils'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrinterTile, TileState } from '../model'
import {
  buildStatusStrip,
  showStatusStrip,
  cardStatePill,
  unreachablePill,
  finishClockData,
  formatLastSeen,
  heatFraction,
  matchesStatusFilter,
  NOZZLE_HEAT_MAX,
  parseViewQuery,
  PLATE_HEAT_MAX,
  stripCandidateTiles,
  viewToQuery
} from '../grid'
import PrintersStatusStrip from '@/components/printers/PrintersStatusStrip.vue'
import PrinterTileCard from '@/components/printers/PrinterTileCard.vue'
import PrintersWelcome from '@/components/printers/PrintersWelcome.vue'

function makeEntry (key: string, over: Partial<DirectoryEntry> = {}): DirectoryEntry {
  return {
    key,
    section: 'cloud',
    name: key,
    endpointId: null,
    health: 'online',
    detail: 'Ready',
    host: '10.0.0.5',
    active: null,
    linkedTo: 'mine',
    cloud: { id: key, name: key, model: 'M1', version: '1', linked_at: 0, last_seen: 0, online: true, online_since: null },
    saved: [],
    ...over
  }
}

function makeTile (key: string, name: string, state: TileState = 'ready', over: Partial<PrinterTile> = {}): PrinterTile {
  return {
    key,
    entry: over.entry ?? makeEntry(key, { name }),
    name,
    suffix: null,
    state,
    tone: state === 'printing' ? 'run' : state === 'ready' ? 'ok' : state === 'error' ? 'err' : state === 'paused' || state === 'locked' ? 'warn' : 'off',
    label: state === 'ready' ? 'Ready' : state,
    detail: state === 'ready' ? 'On this network' : state,
    remote: false,
    job: null,
    temps: null,
    location: null,
    groupName: null,
    sharedBy: null,
    ...over
  }
}

describe('the strip counts a new printer (KAN-9303, frame 2.22a)', () => {
  it('leaves it out of All, adds "n new", and filters to it', () => {
    const tiles = [makeTile('a', 'Workshop', 'ready'), makeTile('b', 'New printer', 'new', { setupId: '4f2a' })]
    const strip = buildStatusStrip(tiles)
    expect(strip.items.map(i => i.label)).toEqual(['All · 1', '1 idle', '1 new'])
    expect(strip.items.at(-1)).toMatchObject({ id: 'new', count: 1, tone: 'info' })
    expect(matchesStatusFilter(tiles[1], 'new')).toBe(true)
    expect(matchesStatusFilter(tiles[0], 'new')).toBe(false)
  })

  it('counts and filters only New cards: a found row with no serial is not "new"', () => {
    const card = makeTile('n', 'New printer', 'new', { setupId: '4f2a' })
    const row = makeTile('r', 'Muon M1', 'new')
    const strip = buildStatusStrip([card, row])
    expect(strip.items.find(i => i.id === 'new')).toMatchObject({ label: '1 new', count: 1 })
    expect(matchesStatusFilter(card, 'new')).toBe(true)
    expect(matchesStatusFilter(row, 'new')).toBe(false)
    expect(stripCandidateTiles([], [], [card, row])).toEqual([card])
  })

  it('is hidden with nothing saved and only New cards nearby, back once one printer is saved, and kept for other found printers', () => {
    const card = makeTile('n', 'New printer', 'new', { setupId: '4f2a' })
    const found = makeTile('f', 'Rowan', 'nearby')
    expect(showStatusStrip(0, true, [card])).toBe(false)
    expect(showStatusStrip(0, true, [card, card])).toBe(false)
    expect(showStatusStrip(1, false, [card, makeTile('a', 'Workshop', 'ready')])).toBe(true)
    expect(buildStatusStrip([card, makeTile('a', 'Workshop', 'ready')]).items.map(i => i.label)).toContain('1 new')
    expect(showStatusStrip(0, true, [found])).toBe(true) // a found, non-new printer keeps the strip (frame 2.14)
    expect(showStatusStrip(0, true, [card, found])).toBe(true)
    expect(showStatusStrip(0, true, [])).toBe(true) // nothing answered yet: unchanged
    expect(showStatusStrip(0, false, [])).toBe(false)
  })

  it('has no new item without one, and takes new found printers as strip candidates', () => {
    expect(buildStatusStrip([makeTile('a', 'Workshop', 'ready')]).items.map(i => i.id)).toEqual(['all', 'idle'])
    const fresh = makeTile('n', 'New printer', 'new', { setupId: '4f2a' })
    const nearby = makeTile('m', 'Rowan', 'nearby')
    expect(stripCandidateTiles([], [], [fresh, nearby, fresh])).toEqual([fresh])
  })
})

describe('status strip counts and filtering (V3-SPEC §1.6)', () => {
  const tiles: PrinterTile[] = [
    makeTile('p1', 'Workshop M1', 'printing', {
      job: { file: 'Cable_clips.gcode', progress: 64, secondsLeft: 14 * 60, layer: 142, layers: 220, nozzle: 215, bed: 60 }
    }),
    makeTile('p2', 'Studio M1', 'printing', {
      job: { file: 'Gear_set.gcode', progress: 22, secondsLeft: 95 * 60, layer: 40, layers: 180, nozzle: 210, bed: 60 }
    }),
    makeTile('p3', 'Bench M1', 'error'),
    makeTile('p4', 'Lab M1', 'ready'),
    makeTile('p5', 'Desk M1', 'ready'),
    makeTile('p6', 'Corner M1', 'ready'),
    makeTile('p7', 'Classroom M1', 'offline')
  ]

  // 2026-12-09 12:00 local; the soonest print has 14 min left, so it finishes at 12:14.
  const NOW = new Date(2026, 11, 9, 12, 0, 0).getTime()

  it('computes strip items: one printing chip with the clock time, then needs attention, idle and offline', () => {
    const strip = buildStatusStrip(tiles, NOW)
    expect(strip.items.map(i => [i.id, i.label, i.count])).toEqual([
      ['all', 'All · 7', 7],
      ['printing', '2 printing · done 12:14', 2],
      ['attention', '1 needs attention', 1],
      ['idle', '3 idle', 3],
      ['offline', '1 offline', 1]
    ])
  })

  it('has no separate finishing chip, and names the soonest finish among the printing printers', () => {
    const longPrints = [
      makeTile('a', 'Alpha', 'printing', {
        job: { file: 'a.gcode', progress: 10, secondsLeft: 120 * 60, layer: null, layers: null, nozzle: 210, bed: 60 }
      }),
      makeTile('b', 'Beta', 'printing', {
        job: { file: 'b.gcode', progress: 40, secondsLeft: 45 * 60, layer: null, layers: null, nozzle: 210, bed: 60 }
      })
    ]
    const strip = buildStatusStrip(longPrints, NOW)
    expect(strip.items.map(i => i.id)).toEqual(['all', 'printing'])
    expect(strip.items[1].label).toBe('2 printing · done 12:45')
  })

  it('leaves the clock time out when no printing printer reports secondsLeft', () => {
    const noEta = [
      makeTile('a', 'Alpha', 'printing', {
        job: { file: 'a.gcode', progress: 30, secondsLeft: null, layer: null, layers: null, nozzle: 210, bed: 60 }
      })
    ]
    const strip = buildStatusStrip(noEta)
    expect(strip.items.map(i => [i.id, i.label])).toEqual([['all', 'All · 1'], ['printing', '1 printing']])
  })

  it('filters tiles accurately for each strip category', () => {
    const keysFor = (filter: Parameters<typeof matchesStatusFilter>[1]) =>
      tiles.filter(t => matchesStatusFilter(t, filter)).map(t => t.key)

    expect(keysFor('all')).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'])
    expect(keysFor('printing')).toEqual(['p1', 'p2'])
    expect(keysFor('attention')).toEqual(['p3'])
    expect(keysFor('idle')).toEqual(['p4', 'p5', 'p6'])
    expect(keysFor('offline')).toEqual(['p7'])
  })

  it('counts paused and locked printers under needs attention', () => {
    const mixed = [
      makeTile('p1', 'One', 'paused'),
      makeTile('p2', 'Two', 'locked'),
      makeTile('p3', 'Three', 'error')
    ]
    const strip = buildStatusStrip(mixed)
    expect(strip.items.find(i => i.id === 'attention')).toMatchObject({
      label: '3 needs attention',
      count: 3,
      tone: 'err'
    })
    expect(mixed.filter(t => matchesStatusFilter(t, 'attention')).map(t => t.key)).toEqual(['p1', 'p2', 'p3'])
  })

  it('deduplicates strip candidate tiles across groups and other', () => {
    const shared = makeTile('p1', 'Workshop M1', 'printing')
    const off = makeTile('p2', 'Classroom M1', 'offline')
    const foreign = makeTile('f1', 'Voron', 'ready')
    const result = stripCandidateTiles(
      [
        { id: 'g1', name: 'Workshop', tiles: [shared], summary: '1 printing', summaryTone: 'run', editable: true },
        { id: 'g2', name: 'Classroom', tiles: [off, shared], summary: '1 offline', summaryTone: 'off', editable: true }
      ],
      [foreign]
    )
    expect(result.map(t => t.key)).toEqual(['p1', 'p2', 'f1'])
  })
})

describe('an unreachable printer (KAN-9445, KAN-9448)', () => {
  const tile = makeTile('nt', 'Newt', 'unreachable')
  it('reads Not reachable with no real last-seen time, and never "just now"', () => {
    expect(unreachablePill(tile)).toEqual({ label: 'Not reachable', tone: 'off' })
    expect(unreachablePill(tile, 0)).toEqual({ label: 'Not reachable', tone: 'off' })
  })
  it('reads "Offline · last seen 3 d ago" for a status really read 3 days ago, and never uses the cloud last_seen', () => {
    const now = Date.now()
    const day = 86_400_000
    expect(unreachablePill(tile, now - 3 * day, now)).toEqual({ label: 'Offline · last seen 3 d ago', tone: 'off' })
    // The same printer with only a cloud last_seen 3 days ago and no status time: the cloud time is never passed in.
    const cloudOnly = { ...tile, entry: { ...tile.entry, cloud: { id: 'p-newt', last_seen: Math.floor((now - 3 * day) / 1000) } } } as unknown as PrinterTile
    expect(unreachablePill(cloudOnly, undefined, now)).toEqual({ label: 'Not reachable', tone: 'off' })
    expect(unreachablePill(cloudOnly, null, now).label).not.toContain('last seen')
  })
  it('reads Offline with the time when a status really read from it carries one', () => {
    const now = Date.now()
    expect(unreachablePill(tile, now - 2 * 3600_000, now)).toEqual({ label: 'Offline · last seen 2 h ago', tone: 'off' })
  })
})

describe('card helpers and view query parsing', () => {
  it('formats offline pill with relative last seen and degrades gracefully when unknown', () => {
    const now = 1_700_000_000_000
    const twoHoursAgo = Math.floor(now / 1000) - 2 * 3600
    expect(formatLastSeen(twoHoursAgo, now)).toBe('last seen 2 h ago')
    expect(formatLastSeen(0, now)).toBeNull()

    const offlineKnown = makeTile('off1', 'Classroom M1', 'offline', {
      entry: makeEntry('off1', {
        cloud: { id: 'off1', name: 'Classroom M1', model: 'M1', version: '1', linked_at: 0, last_seen: twoHoursAgo, online: false, online_since: null }
      })
    })
    expect(cardStatePill(offlineKnown, now)).toEqual({ label: 'Offline · last seen 2 h ago', tone: 'off' })

    const offlineUnknown = makeTile('off2', 'Basement M1', 'offline')
    expect(cardStatePill(offlineUnknown, now)).toEqual({ label: 'Offline', tone: 'off' })
    expect(cardStatePill(makeTile('id', 'Bench M1', 'ready'))).toEqual({ label: 'Idle', tone: 'ok' })
    expect(cardStatePill(makeTile('pr', 'Workshop M1', 'printing'))).toEqual({ label: 'Printing', tone: 'run' })
    expect(cardStatePill(makeTile('pa', 'Workshop M1', 'paused'))).toEqual({ label: 'Paused', tone: 'warn' })
    expect(cardStatePill(makeTile('er', 'Workshop M1', 'error'))).toEqual({ label: 'Needs attention', tone: 'err' })
  })

  it('computes heat stripe fractions and finish clock data', () => {
    expect(heatFraction(null, NOZZLE_HEAT_MAX)).toBe(0)
    expect(heatFraction(0, PLATE_HEAT_MAX)).toBe(0)
    expect(heatFraction(210, NOZZLE_HEAT_MAX)).toBeCloseTo(0.7, 2)
    expect(heatFraction(60, PLATE_HEAT_MAX)).toBeCloseTo(0.5, 2)
    expect(heatFraction(400, NOZZLE_HEAT_MAX)).toBe(1)

    expect(finishClockData(null)).toBeNull()
    expect(finishClockData({ file: 'a.gcode', progress: 64, secondsLeft: 14 * 60, layer: null, layers: null, nozzle: 215, bed: 60 })).toEqual({
      label: '14m',
      fraction: 0.36,
      title: 'Finishes in 14 min'
    })
  })

  it('parses and serialises ?view=grid|list, and ignores bench (no Bench view any more)', () => {
    expect(parseViewQuery('grid')).toBe('cards')
    expect(parseViewQuery('list')).toBe('list')
    expect(parseViewQuery('bench')).toBeNull()
    expect(parseViewQuery('unknown')).toBeNull()
    expect(parseViewQuery(undefined)).toBeNull()
    expect(viewToQuery('cards')).toBe('grid')
    expect(viewToQuery('list')).toBe('list')
  })
})

describe('PrintersStatusStrip component', () => {
  it('emits selected filter and toggles back to all when clicked again', async () => {
    const strip = buildStatusStrip([
      makeTile('p1', 'Workshop M1', 'printing', {
        job: { file: 'clip.gcode', progress: 50, secondsLeft: 600, layer: null, layers: null, nozzle: 210, bed: 60 }
      }),
      makeTile('p2', 'Bench M1', 'ready')
    ])
    const w = mount(PrintersStatusStrip, {
      propsData: { items: strip.items, value: 'all' }
    })
    expect(w.find('[data-tid="strip-all"]').attributes('aria-pressed')).toBe('true')
    await w.find('[data-tid="strip-printing"]').trigger('click')
    expect(w.emitted('input')?.[0]).toEqual(['printing'])

    await w.setProps({ value: 'printing' })
    expect(w.find('[data-tid="strip-printing"]').attributes('aria-pressed')).toBe('true')
    await w.find('[data-tid="strip-printing"]').trigger('click')
    expect(w.emitted('input')?.[1]).toEqual(['all'])
  })
})

describe('PrinterTileCard §1.6 card elements', () => {
  it('renders hanging progress, finish clock, heat stripes and hover quick actions while printing', async () => {
    const tile = makeTile('p1', 'Workshop M1', 'printing', {
      job: { file: 'Cable_clips.gcode', progress: 64, secondsLeft: 14 * 60, layer: 100, layers: 160, nozzle: 215, bed: 60 },
      temps: { nozzle: 215, bed: 60 }
    })
    const w = shallowMount(PrinterTileCard, {
      propsData: { tile, variant: 'card' },
      stubs: { 'v-progress-circular': true, 'frame-icon': true, 'v-menu': true, 'v-list': true, 'v-list-item': true }
    })
    expect(w.find('[data-tid="hanging-progress"]').text()).toContain('64%')
    expect(w.find('[data-tid="finish-clock"]').text()).toContain('14m')
    expect(w.find('[data-tid="card-state-pill"]').text()).toBe('Printing')
    expect(w.find('[data-tid="card-detail"]').text()).toContain('Cable_clips.gcode')
    expect(w.find('[data-tid="heat-readout"]').text()).toContain('Nozzle 215°C')
    expect(w.find('[data-tid="heat-readout"]').text()).toContain('Plate 60°C')

    await w.find('[data-tid="card-action-open"]').trigger('click')
    expect(w.emitted('open')).toHaveLength(1)
    await w.find('[data-tid="card-action-primary"]').trigger('click')
    expect(w.emitted('quick-action')?.[0]).toEqual(['pause'])
  })
})

describe('PrintersWelcome §1.6 empty state', () => {
  it('renders the lattice art band and spec copy for adding or finding a printer', async () => {
    const w = shallowMount(PrintersWelcome, {
      propsData: { signedIn: false },
      stubs: { 'v-progress-circular': true, 'frame-icon': true }
    })
    expect(w.find('[data-tid="welcome-lattice"]').exists()).toBe(true)
    expect(w.find('[data-tid="add-first-printer"]').text()).toContain('Add your first printer')
    expect(w.find('[data-tid="scan-printers"]').text()).toContain('Find printers on this network')
    await w.find('[data-tid="add-first-printer"]').trigger('click')
    expect(w.emitted('address')).toHaveLength(1)
  })
})
