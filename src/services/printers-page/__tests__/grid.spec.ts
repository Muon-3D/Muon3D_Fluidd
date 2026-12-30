import { describe, expect, it } from 'vitest'
import { mount, shallowMount } from '@vue/test-utils'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrinterTile, TileState } from '../model'
import {
  answeredLabel,
  buildStatusStrip,
  cardStatePill,
  unreachablePill,
  finishClockData,
  formatLastSeenAge,
  matchesStatusFilter,
  parseViewQuery,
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
    cloud: { id: key, name: key, model: 'M1', version: '1', linked_at: 0, last_seen: 0, online: true, online_since: null, role: 'operator' },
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
      ['online', '6 online', 6],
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
    expect(strip.items.map(i => i.id)).toEqual(['all', 'online', 'printing'])
  })

  it('filters tiles accurately for each strip category', () => {
    const strip = buildStatusStrip(tiles)
    const keysFor = (filter: Parameters<typeof matchesStatusFilter>[1]) =>
      tiles.filter(t => matchesStatusFilter(t, filter, strip.finishingKeys)).map(t => t.key)

    expect(keysFor('all')).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'])
    expect(keysFor('online')).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6'])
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

  it('counts and filters a nearby printer before and after saving it beside an offline printer', () => {
    const off = makeTile('off', 'Offline', 'offline')
    const live = makeTile('live', 'Maple', 'ready', { entry: makeEntry('live', { section: 'found', cloud: undefined }) })
    for (const saved of [false, true]) {
      const groups = saved ? [{ id: 'saved', name: 'Saved', tiles: [live], summary: '', summaryTone: 'ok' as const, editable: false }] : []
      const candidates = stripCandidateTiles({ groups, offline: [off], other: [], found: saved ? [] : [live] })
      expect(buildStatusStrip(candidates).items.map(i => i.label)).toEqual(['All · 2', '1 online', '1 idle', '1 offline'])
      expect(candidates.filter(t => matchesStatusFilter(t, 'online'))).toEqual([live])
    }
  })

  it('moves cloud-only cards out of Online when the browser goes offline, keeping local connections', () => {
    const remote = makeTile('remote', 'Remote', 'printing', { job: tiles[0].job })
    const local = makeTile('local', 'Local', 'ready', { entry: makeEntry('local', { active: 'local' }) })
    const lan = makeTile('lan', 'LAN', 'ready', {
      entry: makeEntry('lan', {
        lan: {
          host: 'lan.local',
          apiUrl: 'http://lan.local',
          name: 'LAN',
          endpointId: null,
          link: { phase: 'unlinked' },
          health: { state: 'ready', checkedAt: 1, status: { reachable: true, updatedAt: 1 } }
        }
      })
    })
    const nearby = makeTile('nearby', 'Nearby', 'ready', { entry: makeEntry('nearby', { section: 'found', cloud: undefined }) })
    const printers = [remote, local, lan, nearby]
    const strip = buildStatusStrip(printers, false)
    expect(strip.items.map(i => i.label)).toEqual(['All · 4', '3 online', '3 idle', '1 offline'])
    expect(strip.finishingKeys.size).toBe(0)
    expect(printers.filter(t => matchesStatusFilter(t, 'online', strip.finishingKeys, false))).toEqual([local, lan, nearby])
    expect(matchesStatusFilter(remote, 'offline', strip.finishingKeys, false)).toBe(true)
    expect(buildStatusStrip(printers, true).items.find(i => i.id === 'online')?.count).toBe(4)
  })

  it('counts a printer on this network as online before it is read, and a Bluetooth-only one in All only', () => {
    const found = [makeTile('a', 'A', 'here'), makeTile('b', 'B', 'nearby')]
    const candidates = stripCandidateTiles({ groups: [], offline: [], other: [], found })
    expect(buildStatusStrip(candidates).items.map(i => i.label)).toEqual(['All · 2', '1 online'])
  })

  it('deduplicates strip candidate tiles across groups, offline and other', () => {
    const shared = makeTile('p1', 'Workshop M1', 'printing')
    const off = makeTile('p2', 'Classroom M1', 'offline')
    const foreign = makeTile('f1', 'Voron', 'ready')
    const result = stripCandidateTiles({
      groups: [{ id: 'g1', name: 'Workshop', tiles: [shared], summary: '1 printing', summaryTone: 'run', editable: true }],
      offline: [off, shared],
      other: [foreign],
      found: [shared]
    })
    expect(result.map(t => t.key)).toEqual(['p1', 'p2', 'f1'])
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
    expect(formatLastSeenAge(twoHoursAgo, now)).toBe('2 h ago')
    expect(formatLastSeenAge(0, now)).toBeNull()

    const offlineKnown = makeTile('off1', 'Classroom M1', 'offline', {
      entry: makeEntry('off1', {
        cloud: { id: 'off1', name: 'Classroom M1', model: 'M1', version: '1', linked_at: 0, last_seen: twoHoursAgo, online: false, online_since: null }
      })
    })
    expect(cardStatePill(offlineKnown, now)).toEqual({ label: 'Offline · last seen 2 h ago', tone: 'off' })

    offlineKnown.lastContactAt = now - 600_000
    expect(cardStatePill(offlineKnown, now).label).toBe('Offline · last seen 10 min ago')
    offlineKnown.lastContactAt = now - 10_800_000
    expect(cardStatePill(offlineKnown, now).label).toBe('Offline · last seen 2 h ago')
    const offlineUnknown = makeTile('off2', 'Basement M1', 'offline')
    expect(cardStatePill(offlineUnknown, now)).toEqual({ label: 'Offline', tone: 'off' })
    expect(cardStatePill(makeTile('id', 'Bench M1', 'ready'))).toEqual({ label: 'Idle', tone: 'ok' })
    expect(cardStatePill(makeTile('pr', 'Workshop M1', 'printing'))).toEqual({ label: 'Printing', tone: 'run' })
    expect(cardStatePill(makeTile('pa', 'Workshop M1', 'paused'))).toEqual({ label: 'Paused', tone: 'warn' })
    expect(cardStatePill(makeTile('er', 'Workshop M1', 'error'))).toEqual({ label: 'Needs attention', tone: 'err' })
  })

  it('computes finish clock data', () => {
    expect(finishClockData(null)).toBeNull()
    expect(finishClockData({ file: 'a.gcode', progress: 64, secondsLeft: 14 * 60, layer: null, layers: null, nozzle: 215, bed: 60 })).toEqual({
      label: '14m',
      fraction: 0.36,
      title: 'Finishes in 14 min'
    })
  })

  it('parses and serialises ?view=grid|list, and reads the removed bench view as the grid', () => {
    expect(parseViewQuery('grid')).toBe('cards')
    expect(parseViewQuery('list')).toBe('list')
    expect(parseViewQuery('bench')).toBe('cards')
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
  it('renders the finish clock and hover quick actions, with no hanging progress or heat stripes, while printing', async () => {
    const tile = makeTile('p1', 'Workshop M1', 'printing', {
      job: { file: 'Cable_clips.gcode', progress: 64, secondsLeft: 14 * 60, layer: 100, layers: 160, nozzle: 215, bed: 60 },
      temps: { nozzle: 215, bed: 60 }
    })
    const w = shallowMount(PrinterTileCard, {
      propsData: { tile, variant: 'card' },
      stubs: { 'v-progress-circular': true, 'frame-icon': true, 'v-menu': true, 'v-list': true, 'v-list-item': true }
    })
    expect(w.find('[data-tid="hanging-progress"]').exists()).toBe(false)
    expect(w.find('[data-tid="heat-stripes"]').exists()).toBe(false)
    expect(w.find('[data-tid="finish-clock"]').text()).toContain('14m')
    expect(w.find('[data-tid="card-state-pill"]').text()).toBe('Printing')
    expect(w.find('[data-tid="card-detail"]').text()).toContain('Cable_clips.gcode')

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
    expect(w.find('[data-tid="scan-printers"]').exists()).toBe(false)
    expect(w.find('[data-tid="find-printer-link"]').exists()).toBe(true)
    await w.find('[data-tid="add-first-printer"]').trigger('click')
    expect(w.emitted('address')).toHaveLength(1)
  })
})

it('reports same-tick discoveries without a misleading zero or stale timing', () => {
  expect(answeredLabel(0)).toBe('answered in under 0.1 s')
  expect(answeredLabel(410)).toBe('answered in 0.4 s')
  expect(answeredLabel(60_000)).toBe('')
  expect(answeredLabel()).toBe('')
})

it('keeps the three main filters together and gives changing numbers their own space', async () => {
  const items = buildStatusStrip([makeTile('a', 'A', 'ready'), makeTile('b', 'B', 'offline')]).items
  const w = mount(PrintersStatusStrip, { propsData: { items } })
  expect(w.findAll('button').wrappers.map(b => b.text())).toEqual(['All · 2', '1 online', '1 offline', '1 idle'])
  const counts = () => w.findAll('.pstrip__count').wrappers.map(c => c.text())
  expect(counts()).toEqual(['2', '1', '1', '1'])
  await w.setProps({ items: buildStatusStrip(Array.from({ length: 10 }, (_, i) => makeTile(String(i), 'A', 'ready'))).items })
  expect(counts()).toEqual(['10', '10', '10'])
  expect(w.find('[data-tid=strip-offline]').exists()).toBe(false)
})

it.each(['cloud', 'local'] as const)('KAN-14760: a saved printer not checked yet (%s) stays under Online and Offline', section => {
  const tile = makeTile('s', 'Saved M1', 'unconfirmed', { entry: makeEntry('s', { section, health: 'unconfirmed', detail: 'Not checked yet' }), label: 'Not checked yet' })
  expect(['online', 'offline', 'idle', 'printing', 'attention'].filter(f => matchesStatusFilter(tile, f as never))).toEqual(['online', 'offline'])
})
