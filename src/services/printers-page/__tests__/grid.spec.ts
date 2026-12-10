import { describe, expect, it } from 'vitest'
import { mount, shallowMount } from '@vue/test-utils'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrinterTile, TileState } from '../model'
import {
  buildStatusStrip,
  filterStillOffered,
  cardStatePill,
  unreachablePill,
  finishClockData,
  formatLastSeen,
  groupPrintersIntoBenches,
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

  it('computes strip items with finishing-in-minutes, needs attention, idle and offline counts', () => {
    const strip = buildStatusStrip(tiles)
    expect(strip.items.map(i => [i.id, i.label, i.count])).toEqual([
      ['all', 'All · 7', 7],
      ['printing', '2 printing', 2],
      ['finishing', '1 finishing in 14 min', 1],
      ['attention', '1 needs attention', 1],
      ['idle', '3 idle', 3],
      ['offline', '1 offline', 1]
    ])
    expect([...strip.finishingKeys]).toEqual(['p1'])
  })

  it('picks the soonest printing printer when all prints have more than 30 min left', () => {
    const longPrints = [
      makeTile('a', 'Alpha', 'printing', {
        job: { file: 'a.gcode', progress: 10, secondsLeft: 120 * 60, layer: null, layers: null, nozzle: 210, bed: 60 }
      }),
      makeTile('b', 'Beta', 'printing', {
        job: { file: 'b.gcode', progress: 40, secondsLeft: 45 * 60, layer: null, layers: null, nozzle: 210, bed: 60 }
      })
    ]
    const strip = buildStatusStrip(longPrints)
    expect(strip.items.find(i => i.id === 'finishing')).toMatchObject({
      label: '1 finishing in 45 min',
      count: 1
    })
    expect([...strip.finishingKeys]).toEqual(['b'])
  })

  it('omits the finishing item when no printing printer reports secondsLeft', () => {
    const noEta = [
      makeTile('a', 'Alpha', 'printing', {
        job: { file: 'a.gcode', progress: 30, secondsLeft: null, layer: null, layers: null, nozzle: 210, bed: 60 }
      })
    ]
    const strip = buildStatusStrip(noEta)
    expect(strip.items.map(i => i.id)).toEqual(['all', 'printing'])
  })

  it('filters tiles accurately for each strip category', () => {
    const strip = buildStatusStrip(tiles)
    const keysFor = (filter: Parameters<typeof matchesStatusFilter>[1]) =>
      tiles.filter(t => matchesStatusFilter(t, filter, strip.finishingKeys)).map(t => t.key)

    expect(keysFor('all')).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'])
    expect(keysFor('printing')).toEqual(['p1', 'p2'])
    expect(keysFor('finishing')).toEqual(['p1'])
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

  it('deduplicates strip candidate tiles across groups, offline and other', () => {
    const shared = makeTile('p1', 'Workshop M1', 'printing')
    const off = makeTile('p2', 'Classroom M1', 'offline')
    const foreign = makeTile('f1', 'Voron', 'ready')
    const result = stripCandidateTiles(
      [{ id: 'g1', name: 'Workshop', tiles: [shared], summary: '1 printing', summaryTone: 'run', editable: true }],
      [off, shared],
      [foreign]
    )
    expect(result.map(t => t.key)).toEqual(['p1', 'p2', 'f1'])
  })
})

describe('the shared with you chip', () => {
  const mine = makeTile('p1', 'Bench M1')
  const theirs = makeTile('p2', 'Studio M1', 'ready', { sharedBy: 'Alex Example' })

  it('shows beside the other chips only when a printer is shared with you', () => {
    expect(buildStatusStrip([mine]).items.map(i => i.id)).not.toContain('shared')
    const item = buildStatusStrip([mine, theirs]).items.find(i => i.id === 'shared')
    expect(item).toMatchObject({ label: '1 shared with you', count: 1 })
  })

  it('filters to the shared printers', () => {
    expect(matchesStatusFilter(theirs, 'shared')).toBe(true)
    expect(matchesStatusFilter(mine, 'shared')).toBe(false)
  })
})

describe('a chip that leaves the strip', () => {
  it('drops its filter back to All, so the grid is never empty for a chip nobody can see', () => {
    const items = buildStatusStrip([makeTile('p1', 'Bench M1')]).items
    expect(filterStillOffered('shared', items)).toBe('all')
    expect(filterStillOffered('all', items)).toBe('all')
    expect(filterStillOffered('idle', items)).toBe('idle')
  })
})

describe('bench grouping (V3-SPEC §1.6)', () => {
  it('groups printers into location benches preserving order when locations are known', () => {
    const list = [
      makeTile('a', 'A', 'printing', { location: 'Workshop' }),
      makeTile('b', 'B', 'ready', { location: 'Classroom' }),
      makeTile('c', 'C', 'ready', { location: 'Workshop' })
    ]
    const benches = groupPrintersIntoBenches(list)
    expect(benches.map(b => [b.name, b.tiles.map(t => t.key)])).toEqual([
      ['Workshop', ['a', 'c']],
      ['Classroom', ['b']]
    ])
  })

  it('falls back to groupName when location is absent, and places unlocated printers into Other', () => {
    const list = [
      makeTile('a', 'A', 'ready', { groupName: 'Workshop' }),
      makeTile('b', 'B', 'ready', { groupName: null })
    ]
    const benches = groupPrintersIntoBenches(list)
    expect(benches.map(b => [b.name, b.tiles.map(t => t.key)])).toEqual([
      ['Workshop', ['a']],
      ['Other', ['b']]
    ])
  })

  it('collapses into one group when no location or group is known', () => {
    const list = [makeTile('a', 'A', 'ready'), makeTile('b', 'B', 'printing')]
    const benches = groupPrintersIntoBenches(list, 'Your printers')
    expect(benches).toHaveLength(1)
    expect(benches[0].name).toBe('Your printers')
    expect(benches[0].tiles.map(t => t.key)).toEqual(['a', 'b'])
  })

  it('returns an empty list when given no printers', () => {
    expect(groupPrintersIntoBenches([])).toEqual([])
  })
})

describe('an unreachable printer (KAN-9445, KAN-9448)', () => {
  const tile = makeTile('nt', 'Newt', 'unreachable')
  it('reads Not reachable with no real last-seen time, and never "just now"', () => {
    expect(unreachablePill(tile)).toEqual({ label: 'Not reachable', tone: 'off' })
    expect(unreachablePill(tile, 0)).toEqual({ label: 'Not reachable', tone: 'off' })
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

  it('parses and serialises ?view=grid|list|bench', () => {
    expect(parseViewQuery('grid')).toBe('cards')
    expect(parseViewQuery('list')).toBe('list')
    expect(parseViewQuery('bench')).toBe('bench')
    expect(parseViewQuery('unknown')).toBeNull()
    expect(parseViewQuery(undefined)).toBeNull()
    expect(viewToQuery('cards')).toBe('grid')
    expect(viewToQuery('list')).toBe('list')
    expect(viewToQuery('bench')).toBe('bench')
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
