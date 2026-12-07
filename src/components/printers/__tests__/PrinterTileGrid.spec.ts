import Vue from 'vue'
import { describe, expect, it } from 'vitest'
import { mount, shallowMount } from '@vue/test-utils'
import type { CardAction, DirectoryEntry } from '@/services/muon-cloud/directory'
import type { PrintersPage, PrinterTile, TileGroup, TileState } from '@/services/printers-page/model'
import PrinterTileCard from '../PrinterTileCard.vue'
import PrinterTileGrid from '../PrinterTileGrid.vue'

const VMenuStub = Vue.extend({
  render (h) {
    return h('div', { class: 'v-menu-stub' }, [
      this.$scopedSlots.activator?.({ on: {}, attrs: {} }),
      this.$slots.default
    ])
  }
})

const VListItemStub = Vue.extend({
  render (h) {
    return h('div', { on: this.$listeners }, this.$slots.default)
  }
})

const SlotStub = Vue.extend({
  render (h) {
    return h('div', this.$slots.default)
  }
})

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
    expect(unselected.attributes('role')).toBe('checkbox')
    expect(unselected.attributes('aria-checked')).toBe('false')
    expect(unselected.classes()).not.toContain('tile--selected')
    expect(unselected.find('button[aria-label="Options for Walnut"]').exists()).toBe(false)
    expect(unselected.find('[data-tid="shared-by"]').text()).toBe('from Mara')

    const selected = shallowMount(PrinterTileCard, {
      propsData: { tile, actions, selectable: true, selected: true },
      stubs: STUBS
    })
    expect(selected.attributes('role')).toBe('checkbox')
    expect(selected.attributes('aria-checked')).toBe('true')
    expect(selected.classes()).toContain('tile--selected')
    expect(selected.find('[data-tid="tile-check"]').classes()).toContain('tile__check--on')

    await selected.trigger('click')
    await selected.trigger('keydown.space')
    await selected.trigger('keydown.enter')
    expect(selected.emitted('toggle')).toEqual([['cloud:walnut'], ['cloud:walnut'], ['cloud:walnut']])
    expect(selected.emitted('open')).toBeUndefined()
  })

  it('disables non-pickable tiles with aria-disabled and reason, blocking toggle', async () => {
    const tile = makeTile('cloud:boxwood', 'Boxwood', 'printing')
    const w = shallowMount(PrinterTileCard, {
      propsData: { tile, selectable: true, selected: false, disabled: true, disabledReason: 'Printing: choose Queue' },
      stubs: STUBS
    })
    expect(w.attributes('aria-disabled')).toBe('true')
    expect(w.classes()).toContain('tile--disabled')
    expect(w.find('[data-tid="tile-disabled-reason"]').text()).toBe('Printing: choose Queue')

    await w.trigger('click')
    await w.trigger('keydown.space')
    await w.trigger('keydown.enter')
    expect(w.emitted('toggle')).toBeUndefined()
    expect(w.emitted('open')).toBeUndefined()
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
    expect(readyEl.attributes('role')).toBe('checkbox')
    expect(readyEl.attributes('aria-checked')).toBe('true')
    expect(readyEl.attributes('aria-disabled')).toBeUndefined()
    expect(readyEl.attributes('draggable')).toBe('false')
    expect(readyEl.find('[data-tid="shared-by"]').text()).toBe('from Mara')

    await readyEl.trigger('click')
    await readyEl.trigger('keydown.space')
    expect(w.emitted('toggle')).toEqual([['cloud:walnut'], ['cloud:walnut']])
    expect(w.emitted('open')).toBeUndefined()

    // Printing tile is disabled for intent 'print' and does not toggle.
    const printingEl = w.find('[data-tid="printer-tile-cloud:boxwood"]')
    expect(printingEl.attributes('aria-disabled')).toBe('true')
    expect(printingEl.text()).toContain('Printing: choose Queue')
    await printingEl.trigger('click')
    await printingEl.trigger('keydown.space')
    expect(w.emitted('toggle')).toHaveLength(2)

    // Offline list row is disabled in pick mode.
    expect(w.find('[data-tid="offline-list"] .row').attributes('aria-disabled')).toBe('true')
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
      const pEl = w.find('[data-tid="printer-tile-cloud:boxwood"]')
      const pausedEl = w.find('[data-tid="printer-tile-cloud:elm"]')
      expect(pEl.attributes('aria-disabled')).toBeUndefined()
      expect(pausedEl.attributes('aria-disabled')).toBeUndefined()
      await pEl.trigger('click')
      await pausedEl.trigger('keydown.space')
      expect(w.emitted('toggle')).toEqual([['cloud:boxwood'], ['cloud:elm']])
    }
  })

  it('keeps Ask for access and Connect over Bluetooth working in pick mode without toggling', async () => {
    const locked = makeTile('local:oak', 'Oak', 'locked', { entry: makeEntry('local:oak', { section: 'local', health: 'locked' }) })
    const nearby = makeTile('cloud:ash', 'Ash', 'nearby', { entry: makeEntry('cloud:ash', { health: 'nearby' }) })
    const foundReady = makeTile('found:hazel', 'Hazel', 'ready', {
      entry: makeEntry('found:hazel', { section: 'found', host: '192.168.1.37', row: { key: 'hazel', name: 'Hazel', host: '192.168.1.37', meta: '', status: '', linked: false, canLink: false, action: 'open' } })
    })
    const foundLocked = makeTile('found:birch', 'Birch', 'locked', {
      entry: makeEntry('found:birch', { section: 'found', host: '192.168.1.38', health: 'locked', linkedTo: 'other' })
    })
    const page = makePage({
      groups: [makeGroup('ungrouped', 'Your printers', [locked, nearby])],
      found: [foundReady, foundLocked]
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

    // Locked tile is disabled, shows reason, and its Ask for access button still fires action.
    const oakEl = w.find('[data-tid="printer-tile-local:oak"]')
    expect(oakEl.attributes('aria-disabled')).toBe('true')
    expect(oakEl.text()).toContain('Ask for access')
    await oakEl.find('[data-tid="tile-action-ask"]').trigger('click')
    expect(w.emitted('action')).toEqual([[locked.entry, 'ask']])
    expect(w.emitted('toggle')).toBeUndefined()

    // Nearby tile is disabled, shows reason, and its Connect over Bluetooth button still fires action.
    const ashEl = w.find('[data-tid="printer-tile-cloud:ash"]')
    expect(ashEl.attributes('aria-disabled')).toBe('true')
    expect(ashEl.text()).toContain('Connect over Bluetooth first')
    await ashEl.find('[data-tid="tile-action-connect-bluetooth"]').trigger('click')
    expect(w.emitted('action')![1]).toEqual([nearby.entry, 'connect-bluetooth'])
    expect(w.emitted('toggle')).toBeUndefined()

    // Ready found printer toggles instead of offering Open; locked found printer keeps Ask for access.
    const hazelEl = w.find('[data-tid="found-found:hazel"]')
    expect(hazelEl.find('[data-tid="found-connect"]').exists()).toBe(false)
    await hazelEl.trigger('click')
    expect(w.emitted('toggle')).toEqual([['found:hazel']])

    const birchEl = w.find('[data-tid="found-found:birch"]')
    expect(birchEl.attributes('aria-disabled')).toBe('true')
    await birchEl.find('[data-tid="found-ask"]').trigger('click')
    expect(w.emitted('found-action')).toEqual([[foundLocked, 'ask']])
  })
})
