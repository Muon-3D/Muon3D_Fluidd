import type Vue from 'vue'
import type { CreateElement } from 'vue'
import { describe, expect, it } from 'vitest'
import { mount, shallowMount } from '@vue/test-utils'
import type { CardAction, DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrintersPage, PrinterTile, TileGroup, TileState } from '@/services/printers-page/model'
import PrinterTileCard from '../PrinterTileCard.vue'
import PrinterTileGrid from '../PrinterTileGrid.vue'

// Plain component options, not Vue.extend: vue/one-component-per-file counts each Vue.extend as a component.
const VMenuStub = {
  render (this: Vue, h: CreateElement) {
    return h('div', { class: 'v-menu-stub' }, [
      this.$scopedSlots.activator?.({ on: {}, attrs: {} }),
      this.$slots.default
    ])
  }
}

const VListItemStub = {
  render (this: Vue, h: CreateElement) {
    return h('div', { on: this.$listeners }, this.$slots.default)
  }
}

const SlotStub = {
  render (this: Vue, h: CreateElement) {
    return h('div', this.$slots.default)
  }
}

const STUBS = {
  'printer-stage': true,
  'printer-thumb': true,
  'foreign-silhouette': true,
  'frame-icon': true,
  'v-progress-circular': true,
  'v-icon': true,
  'v-menu': VMenuStub,
  'v-list': SlotStub,
  'v-list-item': VListItemStub,
  'v-list-item-icon': SlotStub,
  'v-list-item-content': SlotStub,
  'v-list-item-title': SlotStub,
  'v-list-item-subtitle': SlotStub
}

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
  const defaultLabel: Record<TileState, string> = {
    ready: 'Ready',
    printing: '42%',
    paused: 'Paused',
    error: 'Error',
    offline: 'Offline',
    unreachable: 'Unreachable',
    connecting: 'Connecting',
    reconnecting: 'Reconnecting…',
    locked: 'Wants access',
    nearby: 'Nearby',
    here: 'On this network',
    new: 'New'
  }
  return {
    key,
    entry: over.entry ?? makeEntry(key, { name }),
    name,
    suffix: null,
    state,
    tone: state === 'ready' ? 'ok' : state === 'printing' ? 'run' : state === 'error' ? 'err' : 'off',
    label: defaultLabel[state],
    detail: state === 'ready' ? 'On this network' : defaultLabel[state],
    remote: false,
    job: null,
    groupName: null,
    sharedBy: null,
    ...over
  }
}

function makeGroup (id: string, name: string, tiles: PrinterTile[], editable = false): TileGroup {
  return { id, name, tiles, summary: `${tiles.length} printers`, summaryTone: 'ok', editable }
}

function makePage (over: Partial<PrintersPage> = {}): PrintersPage {
  return {
    printingNow: [],
    groups: [],
    found: [],
    offline: [],
    other: [],
    counts: { printers: 0, printing: 0, ready: 0, needsYou: 0, offline: 0, found: 0 },
    welcome: false,
    ...over
  }
}

describe('PrinterTileCard pick mode', () => {
  const actions: CardAction[] = [{ id: 'connect-local', label: 'Connect locally', icon: '$lan' }]

  it('keeps button role and open event when not selectable', async () => {
    const tile = makeTile('cloud:walnut', 'Walnut', 'ready')
    const w = shallowMount(PrinterTileCard, {
      propsData: { tile, actions },
      stubs: STUBS
    })
    expect(w.attributes('role')).toBe('button')
    expect(w.attributes('aria-checked')).toBeUndefined()
    expect(w.attributes('aria-disabled')).toBeUndefined()
    expect(w.find('button[aria-label="Options for Walnut"]').exists()).toBe(true)

    await w.trigger('click')
    expect(w.emitted('open')).toHaveLength(1)
    expect(w.emitted('toggle')).toBeUndefined()
  })

  it('shows role="checkbox", aria-checked and selected styling when selectable', async () => {
    const tile = makeTile('cloud:walnut', 'Walnut', 'ready', { sharedBy: 'Mara' })
    const unselected = shallowMount(PrinterTileCard, {
      propsData: { tile, actions, selectable: true, selected: false },
      stubs: STUBS
    })
    expect(unselected.attributes('role')).toBeUndefined()
    expect(unselected.attributes('aria-disabled')).toBeUndefined()
    const unselectedBox = unselected.find('[role="checkbox"]')
    expect(unselectedBox.exists()).toBe(true)
    expect(unselectedBox.attributes('aria-checked')).toBe('false')
    expect(unselectedBox.attributes('tabindex')).toBe('0')
    expect(unselected.classes()).not.toContain('tile--selected')
    expect(unselected.find('button[aria-label="Options for Walnut"]').exists()).toBe(false)
    expect(unselected.find('[data-tid="shared-by"]').text()).toBe('from Mara')

    const selected = shallowMount(PrinterTileCard, {
      propsData: { tile, actions, selectable: true, selected: true },
      stubs: STUBS
    })
    const selectedBox = selected.find('[role="checkbox"]')
    expect(selectedBox.attributes('aria-checked')).toBe('true')
    expect(selected.classes()).toContain('tile--selected')
    expect(selected.find('[data-tid="tile-check"]').classes()).toContain('tile__check--on')

    await selectedBox.trigger('click')
    await selectedBox.trigger('keydown.space')
    await selectedBox.trigger('keydown.enter')
    expect(selected.emitted('toggle')).toEqual([['cloud:walnut'], ['cloud:walnut'], ['cloud:walnut']])
    expect(selected.emitted('open')).toBeUndefined()
  })

  it('disables non-pickable tiles with aria-disabled on the checkbox and reason, blocking toggle', async () => {
    const tile = makeTile('cloud:boxwood', 'Boxwood', 'printing')
    const w = shallowMount(PrinterTileCard, {
      propsData: { tile, selectable: true, selected: false, disabled: true, disabledReason: 'Printing: choose Queue' },
      stubs: STUBS
    })
    expect(w.attributes('aria-disabled')).toBeUndefined()
    const box = w.find('[role="checkbox"]')
    expect(box.attributes('aria-disabled')).toBe('true')
    expect(w.classes()).toContain('tile--disabled')
    expect(w.find('[data-tid="tile-disabled-reason"]').text()).toBe('Printing: choose Queue')

    await box.trigger('click')
    await box.trigger('keydown.space')
    await box.trigger('keydown.enter')
    expect(w.emitted('toggle')).toBeUndefined()
    expect(w.emitted('open')).toBeUndefined()
  })

  it('keeps the pick-mode action button as a sibling of role="checkbox" and disables it while busy', async () => {
    const tile = makeTile('local:oak', 'Oak', 'locked')
    const pickAction: CardAction = { id: 'ask', label: 'Ask for access', icon: '$printerAsk' }
    const idle = shallowMount(PrinterTileCard, {
      propsData: { tile, selectable: true, disabled: true, disabledReason: 'Ask for access', pickAction, busy: false },
      stubs: STUBS
    })
    const box = idle.find('[role="checkbox"]')
    expect(box.find('button').exists()).toBe(false)
    const btn = idle.find('[data-tid="tile-action-ask"]')
    expect(btn.exists()).toBe(true)
    expect(btn.attributes('disabled')).toBeUndefined()
    await btn.trigger('click')
    expect(idle.emitted('action')).toEqual([['ask']])
    expect(idle.emitted('toggle')).toBeUndefined()

    const busy = shallowMount(PrinterTileCard, {
      propsData: { tile, selectable: true, disabled: true, disabledReason: 'Ask for access', pickAction, busy: true },
      stubs: STUBS
    })
    expect(busy.find('[data-tid="tile-action-ask"]').attributes('disabled')).toBe('disabled')
  })

  it('shows a spinner for connecting and reconnecting tiles in pick mode', () => {
    const tile = makeTile('cloud:cedar', 'Cedar', 'connecting')
    const w = shallowMount(PrinterTileCard, {
      propsData: { tile, selectable: true, disabled: true, disabledReason: 'Connecting…' },
      stubs: STUBS
    })
    expect(w.find('[data-tid="tile-connecting"]').exists()).toBe(true)
    expect(w.text()).toContain('Connecting…')
  })
})

describe('PrinterTileGrid', () => {
  const menuActions: CardAction[] = [{ id: 'connect-local', label: 'Connect locally', icon: '$lan' }]

  it('in open mode preserves open click, menu and drag behaviour', async () => {
    const ready = makeTile('cloud:walnut', 'Walnut', 'ready')
    const page = makePage({
      groups: [makeGroup('g1', 'Workshop', [ready], true)]
    })
    const w = mount(PrinterTileGrid, {
      propsData: {
        page,
        mode: 'open',
        canGroup: true,
        actionsFor: () => menuActions
      },
      stubs: STUBS
    })

    const tileEl = w.find('[data-tid="printer-tile-cloud:walnut"]')
    expect(tileEl.attributes('role')).toBe('button')
    expect(tileEl.attributes('draggable')).toBe('true')
    expect(w.find('button[aria-label="Options for Walnut"]').exists()).toBe(true)
    expect(w.find('button[aria-label="Group options"]').exists()).toBe(true)

    await tileEl.trigger('click')
    expect(w.emitted('open')).toEqual([[ready.entry]])
    expect(w.emitted('toggle')).toBeUndefined()
  })

  it('in pick mode emits toggle on click and Space (not open), hides menus and drag, and reflects selected', async () => {
    const ready = makeTile('cloud:walnut', 'Walnut', 'ready', { sharedBy: 'Mara' })
    const printing = makeTile('cloud:boxwood', 'Boxwood', 'printing')
    const offline = makeTile('cloud:pine', 'Pine', 'offline')
    const page = makePage({
      groups: [
        makeGroup('g1', 'Workshop', [ready, printing], true),
        makeGroup('g2', 'Empty bench', [], true)
      ],
      offline: [offline]
    })
    const w = mount(PrinterTileGrid, {
      propsData: {
        page,
        mode: 'pick',
        selected: ['cloud:walnut'],
        intent: 'print',
        canGroup: true,
        actionsFor: () => menuActions,
        offlineActionsFor: () => menuActions
      },
      stubs: STUBS
    })

    // Empty editable group and drop hints are hidden in pick mode.
    expect(w.find('[data-tid="group-g2"]').exists()).toBe(false)
    expect(w.find('.drop-hint').exists()).toBe(false)
    expect(w.find('button[aria-label="Group options"]').exists()).toBe(false)
    expect(w.find('button[aria-label="Options for Walnut"]').exists()).toBe(false)
    expect(w.find('button[aria-label="Options for Pine"]').exists()).toBe(false)

    const readyEl = w.find('[data-tid="printer-tile-cloud:walnut"]')
    const readyBox = readyEl.find('[role="checkbox"]')
    expect(readyEl.attributes('role')).toBeUndefined()
    expect(readyEl.attributes('draggable')).toBeUndefined()
    expect(readyBox.attributes('aria-checked')).toBe('true')
    expect(readyBox.attributes('aria-disabled')).toBeUndefined()
    expect(readyBox.attributes('tabindex')).toBe('0')
    expect(readyEl.find('[data-tid="shared-by"]').text()).toBe('from Mara')

    await readyBox.trigger('click')
    await readyBox.trigger('keydown.space')
    expect(w.emitted('toggle')).toEqual([['cloud:walnut'], ['cloud:walnut']])
    expect(w.emitted('open')).toBeUndefined()

    // Printing tile is disabled for intent 'print' and does not toggle.
    const printingEl = w.find('[data-tid="printer-tile-cloud:boxwood"]')
    const printingBox = printingEl.find('[role="checkbox"]')
    expect(printingBox.attributes('aria-disabled')).toBe('true')
    expect(printingEl.text()).toContain('Printing: choose Queue')
    await printingBox.trigger('click')
    await printingBox.trigger('keydown.space')
    expect(w.emitted('toggle')).toHaveLength(2)

    // Offline list row puts aria-disabled only on its checkbox control (never on a roleless div).
    const offlineRow = w.find('[data-tid="offline-list"] .row')
    expect(offlineRow.attributes('aria-disabled')).toBeUndefined()
    const offlineBox = offlineRow.find('[role="checkbox"]')
    expect(offlineBox.attributes('aria-checked')).toBe('false')
    expect(offlineBox.attributes('aria-disabled')).toBe('true')
    expect(offlineBox.attributes('tabindex')).toBe('0')
  })

  it('allows picking printing and paused tiles when intent is queue or upload', async () => {
    const printing = makeTile('cloud:boxwood', 'Boxwood', 'printing')
    const paused = makeTile('cloud:elm', 'Elm', 'paused')
    const page = makePage({ groups: [makeGroup('g1', 'Workshop', [printing, paused])] })

    for (const intent of ['queue', 'upload'] as const) {
      const w = mount(PrinterTileGrid, {
        propsData: { page, mode: 'pick', intent },
        stubs: STUBS
      })
      const pBox = w.find('[data-tid="printer-tile-cloud:boxwood"] [role="checkbox"]')
      const pausedBox = w.find('[data-tid="printer-tile-cloud:elm"] [role="checkbox"]')
      expect(pBox.attributes('aria-disabled')).toBeUndefined()
      expect(pausedBox.attributes('aria-disabled')).toBeUndefined()
      await pBox.trigger('click')
      await pausedBox.trigger('keydown.space')
      expect(w.emitted('toggle')).toEqual([['cloud:boxwood'], ['cloud:elm']])
    }
  })

  it('refuses viewer-role cloud printers in pick mode while keeping operator and undefined roles pickable', async () => {
    const viewer = makeTile('cloud:elder', 'Elder', 'ready', {
      sharedBy: 'Mara',
      entry: makeEntry('cloud:elder', {
        cloud: { id: 'cloud:elder', name: 'Elder', model: 'M1', version: '1', linked_at: 0, last_seen: 0, online: true, online_since: null, role: 'viewer' }
      })
    })
    const operator = makeTile('cloud:larch', 'Larch', 'ready', {
      sharedBy: 'Mara',
      entry: makeEntry('cloud:larch', {
        cloud: { id: 'cloud:larch', name: 'Larch', model: 'M1', version: '1', linked_at: 0, last_seen: 0, online: true, online_since: null, role: 'operator' }
      })
    })
    const page = makePage({ groups: [makeGroup('shared', 'Shared with you', [viewer, operator])] })
    const w = mount(PrinterTileGrid, {
      propsData: { page, mode: 'pick', intent: 'print' },
      stubs: STUBS
    })

    const viewerEl = w.find('[data-tid="printer-tile-cloud:elder"]')
    const viewerBox = viewerEl.find('[role="checkbox"]')
    expect(viewerBox.attributes('aria-disabled')).toBe('true')
    expect(viewerEl.find('[data-tid="tile-disabled-reason"]').text()).toBe('View only: ask the owner for print access')
    await viewerBox.trigger('click')
    expect(w.emitted('toggle')).toBeUndefined()

    const operatorBox = w.find('[data-tid="printer-tile-cloud:larch"] [role="checkbox"]')
    expect(operatorBox.attributes('aria-disabled')).toBeUndefined()
    await operatorBox.trigger('click')
    expect(w.emitted('toggle')).toEqual([['cloud:larch']])
  })

  it('blocks unlinked Bluetooth-only found printers until linked over Bluetooth while keeping Pair/Connect working', async () => {
    const nearbyUnpaired = makeTile('found:ble:1', 'Alder', 'ready', {
      entry: makeEntry('found:ble:1', {
        section: 'found',
        host: null,
        row: {
          key: 'ble:1',
          name: 'Alder',
          host: null,
          meta: 'Set up · nearby',
          status: 'nearby',
          linked: false,
          canLink: false,
          nearby: { deviceId: 'dev-1', device: {} as never, localName: 'alder', display: 'Alder', endpointId: 'ep-1', held: false, advert: null, heardAt: 1 },
          action: 'nearby-info'
        }
      })
    })
    const btNotLinked = makeTile('found:ble:2', 'Maple', 'ready', {
      entry: makeEntry('found:ble:2', {
        section: 'found',
        host: null,
        row: { key: 'ble:2', name: 'Maple', host: null, meta: 'Nearby · Bluetooth', status: 'nearby', linked: false, canLink: false, action: 'open-bluetooth' }
      })
    })
    const btLinked = makeTile('found:ble:3', 'Rowan', 'ready', {
      entry: makeEntry('found:ble:3', {
        section: 'found',
        host: null,
        route: 'bluetooth',
        row: { key: 'ble:3', name: 'Rowan', host: null, meta: 'Connected · Bluetooth', status: 'connected', linked: false, canLink: false, action: 'open-bluetooth' }
      })
    })
    const page = makePage({ found: [nearbyUnpaired, btNotLinked, btLinked] })
    const w = mount(PrinterTileGrid, {
      propsData: {
        page,
        mode: 'pick',
        foundActionsFor: (t: PrinterTile) => {
          if (t.key === 'found:ble:2') return [{ id: 'connect-bluetooth', label: 'Connect over Bluetooth', icon: '$bluetooth' }]
          return []
        }
      },
      stubs: STUBS
    })

    const alderRow = w.find('[data-tid="found-found:ble:1"]')
    const alderBox = alderRow.find('[role="checkbox"]')
    expect(alderBox.attributes('aria-disabled')).toBe('true')
    expect(alderRow.find('[data-tid="found-disabled-reason"]').text()).toBe('Connect over Bluetooth first')
    expect(alderBox.find('button').exists()).toBe(false)
    await alderBox.trigger('click')
    expect(w.emitted('toggle')).toBeUndefined()
    await alderRow.find('[data-tid="found-pair-bluetooth"]').trigger('click')
    expect(w.emitted('found-action')).toEqual([[nearbyUnpaired, 'pair-bluetooth']])

    const mapleRow = w.find('[data-tid="found-found:ble:2"]')
    const mapleBox = mapleRow.find('[role="checkbox"]')
    expect(mapleBox.attributes('aria-disabled')).toBe('true')
    expect(mapleRow.find('[data-tid="found-disabled-reason"]').text()).toBe('Connect over Bluetooth first')
    expect(mapleBox.find('button').exists()).toBe(false)
    await mapleBox.trigger('click')
    expect(w.emitted('toggle')).toBeUndefined()
    await mapleRow.find('[data-tid="found-connect-bluetooth"]').trigger('click')
    expect(w.emitted('found-action')![1]).toEqual([btNotLinked, 'connect-bluetooth'])

    const rowanRow = w.find('[data-tid="found-found:ble:3"]')
    const rowanBox = rowanRow.find('[role="checkbox"]')
    expect(rowanBox.attributes('aria-disabled')).toBeUndefined()
    await rowanBox.trigger('click')
    expect(w.emitted('toggle')).toEqual([['found:ble:3']])
  })

  it('keeps Ask for access and Connect over Bluetooth working as siblings in pick mode without toggling or nesting interactive controls', async () => {
    const locked = makeTile('local:oak', 'Oak', 'locked', { entry: makeEntry('local:oak', { section: 'local', health: 'locked' }) })
    const nearby = makeTile('cloud:ash', 'Ash', 'nearby', { entry: makeEntry('cloud:ash', { health: 'nearby' }) })
    const foundReady = makeTile('found:hazel', 'Hazel', 'ready', {
      entry: makeEntry('found:hazel', { section: 'found', host: '192.168.1.37', row: { key: 'hazel', name: 'Hazel', host: '192.168.1.37', meta: '', status: '', linked: false, canLink: false, action: 'open' } })
    })
    const foundLocked = makeTile('found:birch', 'Birch', 'locked', {
      entry: makeEntry('found:birch', { section: 'found', host: '192.168.1.38', health: 'locked', linkedTo: 'other' })
    })
    const otherReady = makeTile('foreign:prusa', 'Prusa MK4', 'ready', {
      entry: makeEntry('foreign:prusa', {
        section: 'foreign',
        foreign: {
          record: { id: 'prusa', name: 'Prusa MK4', kind: 'prusalink', host: '192.168.1.40', via: 'direct', formFactor: 'bed-slinger', credentialsRef: null, addedAt: 0 },
          status: { state: 'idle', message: null, file: null, progress: null, timeLeft: null, temps: [], cameraUrl: null }
        }
      })
    })
    const otherPrinting = makeTile('foreign:bambu', 'Bambu A1', 'printing', {
      entry: makeEntry('foreign:bambu', {
        section: 'foreign',
        foreign: {
          record: { id: 'bambu', name: 'Bambu A1', kind: 'octoprint', host: '192.168.1.41', via: 'direct', formFactor: 'bed-slinger', credentialsRef: null, addedAt: 0 },
          status: { state: 'printing', message: null, file: null, progress: null, timeLeft: null, temps: [], cameraUrl: null }
        }
      })
    })
    const offline = makeTile('cloud:pine', 'Pine', 'offline')
    const page = makePage({
      groups: [makeGroup('ungrouped', 'Your printers', [locked, nearby])],
      found: [foundReady, foundLocked],
      other: [otherReady, otherPrinting],
      offline: [offline]
    })

    const w = mount(PrinterTileGrid, {
      propsData: {
        page,
        mode: 'pick',
        actionsFor: (e: DirectoryEntry) => {
          if (e.key === 'local:oak') return [{ id: 'ask', label: 'Ask for access', icon: '$printerAsk' }]
          if (e.key === 'cloud:ash') return [{ id: 'connect-bluetooth', label: 'Connect over Bluetooth', icon: '$bluetooth' }]
          return []
        },
        foundActionsFor: (t: PrinterTile) => {
          if (t.key === 'found:hazel') return [{ id: 'connect', label: 'Connect', icon: '$lan' }]
          if (t.key === 'found:birch') return [{ id: 'ask', label: 'Ask for access', icon: '$printerAsk' }]
          return []
        }
      },
      stubs: STUBS
    })

    // Accessibility invariants across the whole grid in pick mode:
    // 1. No button nested inside any role="checkbox".
    for (const cb of w.findAll('[role="checkbox"]').wrappers) {
      expect(cb.find('button').exists()).toBe(false)
    }
    // 2. Every aria-disabled element has an ARIA role.
    for (const el of w.findAll('[aria-disabled]').wrappers) {
      expect(el.attributes('role')).toBeTruthy()
    }

    // Locked tile is disabled, shows reason, and its Ask for access button still fires action.
    const oakEl = w.find('[data-tid="printer-tile-local:oak"]')
    expect(oakEl.find('[role="checkbox"]').attributes('aria-disabled')).toBe('true')
    expect(oakEl.text()).toContain('Ask for access')
    await oakEl.find('[data-tid="tile-action-ask"]').trigger('click')
    expect(w.emitted('action')).toEqual([[locked.entry, 'ask']])
    expect(w.emitted('toggle')).toBeUndefined()

    // Nearby tile is disabled, shows reason, and its Connect over Bluetooth button still fires action.
    const ashEl = w.find('[data-tid="printer-tile-cloud:ash"]')
    expect(ashEl.find('[role="checkbox"]').attributes('aria-disabled')).toBe('true')
    expect(ashEl.text()).toContain('Connect over Bluetooth first')
    await ashEl.find('[data-tid="tile-action-connect-bluetooth"]').trigger('click')
    expect(w.emitted('action')![1]).toEqual([nearby.entry, 'connect-bluetooth'])
    expect(w.emitted('toggle')).toBeUndefined()

    // Ready found printer toggles instead of offering Open; locked found printer keeps Ask for access.
    const hazelEl = w.find('[data-tid="found-found:hazel"]')
    expect(hazelEl.find('[data-tid="found-connect"]').exists()).toBe(false)
    await hazelEl.find('[role="checkbox"]').trigger('click')
    expect(w.emitted('toggle')).toEqual([['found:hazel']])

    const birchEl = w.find('[data-tid="found-found:birch"]')
    expect(birchEl.find('[role="checkbox"]').attributes('aria-disabled')).toBe('true')
    await birchEl.find('[data-tid="found-ask"]').trigger('click')
    expect(w.emitted('found-action')).toEqual([[foundLocked, 'ask']])

    // OtherPrinters in pick mode: ready toggles on click/Space/Enter, printing is disabled for print intent.
    const prusaBox = w.find('[data-tid="other-foreign:prusa"] [role="checkbox"]')
    expect(prusaBox.attributes('aria-disabled')).toBeUndefined()
    await prusaBox.trigger('click')
    await prusaBox.trigger('keydown.space')
    await prusaBox.trigger('keydown.enter')
    expect(w.emitted('toggle')!.slice(1)).toEqual([['foreign:prusa'], ['foreign:prusa'], ['foreign:prusa']])

    const bambuBox = w.find('[data-tid="other-foreign:bambu"] [role="checkbox"]')
    expect(bambuBox.attributes('aria-disabled')).toBe('true')
    await bambuBox.trigger('click')
    expect(w.emitted('toggle')).toHaveLength(4)
  })

  it('hides its root wrapper when no groups, found, other or offline items match', () => {
    const ready = makeTile('cloud:walnut', 'Walnut', 'ready')
    const page = makePage({ groups: [makeGroup('g1', 'Workshop', [ready])] })
    const w = mount(PrinterTileGrid, {
      propsData: { page, mode: 'open', query: 'does-not-match' },
      stubs: STUBS
    })
    expect(w.find('.printer-tile-grid').exists()).toBe(false)
  })

  it('heads the found printers "Found on this network" and keeps a listening slot after their cards while scanning (storyboard 2.14)', () => {
    const foundTile = makeTile('found:hazel', 'Hazel', 'ready', {
      entry: makeEntry('found:hazel', { section: 'found', host: '192.168.1.37', row: { key: 'hazel', name: 'Hazel', host: '192.168.1.37', meta: '', status: '', linked: false, canLink: false, action: 'open' } })
    })
    const page = makePage({ found: [foundTile] })
    const stubs = { ...STUBS, 'home-card': true }
    const scanning = mount(PrinterTileGrid, {
      propsData: {
        page,
        mode: 'open',
        homeGrid: true,
        foundCards: [foundTile],
        cardPropsFor: () => ({}),
        searching: true
      },
      stubs
    })
    const found = scanning.find('[data-tid="found"]')
    expect(found.find('h2').text()).toBe('Found on this network')
    expect(found.find('[data-tid="section-count"]').text()).toBe('1')
    const slot = scanning.find('[data-tid="listening-slot"]')
    expect(slot.exists()).toBe(true)
    expect(slot.text()).toContain('Listening for more printers…')
    expect(slot.text()).toContain('Printers that are off, or on another network, won’t answer here.')

    // No scan running: no slot. List rows: no slot either (2.14 draws it in the card grid).
    const done = mount(PrinterTileGrid, {
      propsData: { page, mode: 'open', homeGrid: true, foundCards: [foundTile], cardPropsFor: () => ({}), searching: false },
      stubs
    })
    expect(done.find('[data-tid="listening-slot"]').exists()).toBe(false)
    const rows = mount(PrinterTileGrid, {
      propsData: { page, mode: 'open', searching: true },
      stubs
    })
    expect(rows.find('[data-tid="listening-slot"]').exists()).toBe(false)
  })

  it('prevents default on dragover/drop in open mode, but not in pick mode', async () => {
    const ready = makeTile('cloud:walnut', 'Walnut', 'ready')
    const page = makePage({ groups: [makeGroup('g1', 'Workshop', [ready], true)] })

    const openW = mount(PrinterTileGrid, {
      propsData: { page, mode: 'open', canGroup: true },
      stubs: STUBS
    })
    const openOver = new Event('dragover', { cancelable: true })
    const openDrop = new Event('drop', { cancelable: true })
    openW.find('[data-tid="group-g1"]').element.dispatchEvent(openOver)
    openW.find('[data-tid="group-g1"]').element.dispatchEvent(openDrop)
    expect(openOver.defaultPrevented).toBe(true)
    expect(openDrop.defaultPrevented).toBe(true)
    expect(openW.emitted('drag-over')).toHaveLength(1)
    expect(openW.emitted('drop')).toHaveLength(1)

    const pickW = mount(PrinterTileGrid, {
      propsData: { page, mode: 'pick', canGroup: true },
      stubs: STUBS
    })
    const pickOver = new Event('dragover', { cancelable: true })
    const pickDrop = new Event('drop', { cancelable: true })
    pickW.find('[data-tid="group-g1"]').element.dispatchEvent(pickOver)
    pickW.find('[data-tid="group-g1"]').element.dispatchEvent(pickDrop)
    expect(pickOver.defaultPrevented).toBe(false)
    expect(pickDrop.defaultPrevented).toBe(false)
    expect(pickW.emitted('drag-over')).toBeUndefined()
    expect(pickW.emitted('drop')).toBeUndefined()
  })

  it('puts the ghost card last in the last group, with Sign in as a text link that still emits sign-in (storyboard 2.1)', async () => {
    const page = makePage({
      groups: [
        makeGroup('g1', 'Workshop', [makeTile('cloud:walnut', 'Walnut', 'ready')], true),
        makeGroup('g2', 'Classroom', [makeTile('cloud:elm', 'Elm', 'ready')], true)
      ]
    })
    const w = mount(PrinterTileGrid, {
      propsData: { page, mode: 'open', showGhost: true, actionsFor: () => menuActions },
      stubs: STUBS
    })

    // One ghost only, in the last group, after its saved printer in the grid.
    const ghosts = w.findAll('[data-tid="printer-ghost-card"]')
    expect(ghosts.length).toBe(1)
    const ghost = ghosts.at(0)
    expect(ghost.text()).toContain('Printers on other networks appear when you sign in')
    expect(w.find('[data-tid="group-g1"]').find('[data-tid="printer-ghost-card"]').exists()).toBe(false)
    const gridChildren = w.find('[data-tid="group-g2"] .printers__grid').element.children
    expect(gridChildren[gridChildren.length - 1]).toBe(ghost.element)

    // Sign in is a text link (no button styling) but keeps the button's
    // accessible name, keyboard reachability and sign-in emission.
    const signIn = ghost.find('[data-tid="sign-in"]')
    expect(signIn.element.tagName).toBe('BUTTON')
    expect(signIn.classes()).toContain('ghost-card__sign-in')
    expect(signIn.classes()).not.toContain('btn')
    expect(signIn.classes()).not.toContain('btn--sm')
    expect(signIn.text()).toBe('Sign in')
    expect(signIn.attributes('disabled')).toBeUndefined()
    await signIn.trigger('click')
    expect(w.emitted('sign-in')).toHaveLength(1)

    // Signed in (showGhost off): no ghost card at all.
    const signedIn = mount(PrinterTileGrid, {
      propsData: { page, mode: 'open', showGhost: false, actionsFor: () => menuActions },
      stubs: STUBS
    })
    expect(signedIn.find('[data-tid="printer-ghost-card"]').exists()).toBe(false)
  })
})
