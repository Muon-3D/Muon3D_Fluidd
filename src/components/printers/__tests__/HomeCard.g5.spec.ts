import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import HomeCard, { bluetoothDisconnected, homeCardActions } from '../HomeCard.vue'
import RouteIcons from '../RouteIcons.vue'
import { homeCardMenuRows, type HomeCardMenuContext } from '../home-card-menu'
import type { ConnectionFacts } from '@/services/muon-cloud/connection-facts'
import type { PrinterTile } from '@/services/printers-page/model'

const mocked = vi.hoisted(() => ({ facts: null as unknown }))
vi.mock('@/services/muon-cloud/connection-facts', async importOriginal => {
  const real = await importOriginal<typeof import('@/services/muon-cloud/connection-facts')>()
  return { ...real, buildConnectionFacts: (...args: Parameters<typeof real.buildConnectionFacts>) => mocked.facts ?? real.buildConnectionFacts(...args) }
})

function facts (overrides: Partial<ConnectionFacts> = {}): ConnectionFacts {
  return {
    active: null,
    signedIn: false,
    linkedMine: false,
    shared: false,
    onThisNetwork: false,
    relayReachable: false,
    relaySessionUp: false,
    bluetoothSupported: true,
    bluetoothPaired: true,
    bluetoothHeard: false,
    bleScan: { state: 'idle' },
    nearbyRssi: null,
    bluetoothCarrying: false,
    bluetoothParked: false,
    bluetoothLinkUp: false,
    attempt: null,
    drop: null,
    sessionMode: 'auto',
    defaultMode: 'auto',
    ...overrides
  } as ConnectionFacts
}

function tile (name = 'muon-m1-b1-quill', section = 'local'): PrinterTile {
  return {
    key: `ble:${name}`,
    entry: { key: `ble:${name}`, section, name, saved: [], active: null } as unknown as PrinterTile['entry'],
    name,
    suffix: null,
    state: 'ready',
    tone: 'ok',
    label: 'Ready',
    detail: 'Via Bluetooth',
    remote: false,
    job: null,
    groupName: null
  }
}

function card (f: ConnectionFacts, extra: Record<string, unknown> = {}, t = tile()) {
  return mount(HomeCard as any, {
    propsData: {
      tile: t,
      facts: f,
      href: '/x',
      eager: true,
      saveable: false,
      menuContext: { kind: 'bt-only', state: 'idle', signedIn: false } satisfies HomeCardMenuContext,
      ...extra
    },
    stubs: { HomeCardMenu: true, PrinterStill: true, TimerPill: true, TonePill: false, VProgressCircular: true, FrameIcon: true }
  })
}

const linked = { bluetoothHeard: true, bluetoothLinkUp: true, bluetoothCarrying: true }

describe('2.15a: a Bluetooth link kept open reads like any other card', () => {
  it('shows Ready with only the Bluetooth route icon in use, and no limited or kept-open text', () => {
    const w = card(facts(linked))
    expect(w.get('[data-tid="card-state-pill"]').text()).toBe('Ready')
    expect(w.get('[data-tid="card-detail"]').text()).toBe('Ready')
    expect(w.findAll('[data-tid^="route-icon-"]').wrappers.map(b => b.attributes('data-tid'))).toEqual(['route-icon-ble'])
    expect(w.get('[data-tid="route-icon-ble"]').attributes('data-state')).toBe('in-use')
    expect(w.text().toLowerCase()).not.toMatch(/limited|kept open|link kept/)
  })
})

describe('2.15b: Bluetooth disconnected', () => {
  it('says Not connected / Disconnected with a dimmed Bluetooth icon', () => {
    const w = card(facts())
    expect(w.get('[data-tid="card-state-pill"]').text()).toBe('Not connected')
    expect(w.get('[data-tid="card-detail"]').text()).toBe('Disconnected')
    const icon = w.get('[data-tid="route-icon-ble"]')
    expect(icon.attributes('data-state')).toBe('off')
    expect(w.findComponent({ name: 'PrinterStill' }).props('offline')).toBe(true)
    expect(icon.attributes('aria-label')).toBe('Bluetooth, not connected')
    expect(w.find('.route-icons--offline').exists()).toBe(false)
  })

  it('is only for a saved printer nothing else reaches', () => {
    expect(bluetoothDisconnected(tile().entry, facts())).toBe(true)
    expect(bluetoothDisconnected(tile().entry, facts(linked))).toBe(false) // link up
    expect(bluetoothDisconnected(tile().entry, facts({ onThisNetwork: true }))).toBe(false) // Wi-Fi reaches it
    expect(bluetoothDisconnected(tile().entry, facts({ bluetoothPaired: false }))).toBe(false) // never paired
    expect(bluetoothDisconnected(tile('q', 'found').entry, facts())).toBe(false) // only found nearby
  })

  it('leaves RouteIcons as it was without the flag', () => {
    const w = mount(RouteIcons as any, { propsData: { facts: facts(), printerKey: 'k' }, stubs: { FrameIcon: true } })
    expect(w.get('[data-tid="route-icons-k"]').text()).toBe('Offline')
  })
})

describe('2.15b′: Reconnect in the ⋯ menu', () => {
  const ids = (ctx: Partial<HomeCardMenuContext>) => homeCardMenuRows({ kind: 'bt-only', state: 'idle', signedIn: false, hasConnection: true, ...ctx }).map(r => r.id)

  it('puts Reconnect Bluetooth between Details and Connection when disconnected', () => {
    expect(ids({ bleReconnect: true }).slice(-5)).toEqual(['details', 'reconnect', 'connection', 'separator', 'remove'])
    expect(homeCardMenuRows({ kind: 'bt-only', state: 'idle', signedIn: false, bleReconnect: true }).find(r => r.id === 'reconnect'))
      .toMatchObject({ label: 'Reconnect Bluetooth' })
  })

  it('has no Reconnect while the link is open (that slot is Disconnect) or on a found printer', () => {
    expect(ids({ bleReconnect: true, bleLinkOpen: true })).not.toContain('reconnect')
    expect(ids({ kind: 'found', bleReconnect: true })).not.toContain('reconnect')
    expect(ids({})).not.toContain('reconnect')
  })

  it('passes the choice up as an action the page hears', async () => {
    const w = card(facts(), {}, tile())
    const menu = w.findComponent({ name: 'HomeCardMenu' })
    menu.vm.$emit('reconnect')
    expect(w.emitted('action')).toEqual([[{ id: 'reconnect' }]])
  })
})

describe('precedence over Bluetooth-disconnected', () => {
  const pill = (w: ReturnType<typeof card>) => w.get('[data-tid="card-state-pill"]').text()
  const detail = (w: ReturnType<typeof card>) => w.get('[data-tid="card-detail"]').text()

  it('an open Bluetooth link beats the offline flag: Ready', () => {
    const w = card(facts(linked), { offline: true })
    expect(pill(w)).toBe('Ready')
    expect(detail(w)).toBe('Ready')
    expect(w.findComponent({ name: 'PrinterStill' }).props('offline')).toBe(false)
  })

  it('a busy card says Connecting, not Ready, over an open Bluetooth link', () => {
    const w = card(facts(linked), { busy: true })
    expect(pill(w)).toBe('Connecting')
  })

  it('an unreachable printer keeps the unreachable pill, a matching detail and no dimmed Bluetooth icon', () => {
    const t = { ...tile(), state: 'unreachable' as const, tone: 'off' as const, label: 'Offline', detail: 'Not reachable' }
    const w = card(facts(), {}, t)
    expect(pill(w)).not.toBe('Not connected')
    expect(detail(w)).not.toBe('Disconnected')
    expect(w.find('[data-state="off"]').exists()).toBe(false)
  })

  it('No access and Connecting beat Not connected', () => {
    const noAccess = card(facts(), { noAccess: true })
    expect(pill(noAccess)).toBe('No access')
    expect(detail(noAccess)).toBe('Ask the owner to share it again.')
    const busy = card(facts(), { busy: true })
    expect(pill(busy)).toBe('Connecting')
    expect(detail(busy)).not.toBe('Disconnected')
  })

  it('a printer that is connecting does not read Not connected', () => {
    const w = card(facts(), {}, { ...tile(), state: 'connecting' as const, label: 'Connecting', detail: 'Connecting' })
    expect(pill(w)).not.toBe('Not connected')
    expect(detail(w)).not.toBe('Disconnected')
  })
})

describe('the real menu context', () => {
  const own = () => ({ ...tile(), entry: { ...tile().entry, host: '10.0.0.2' } as PrinterTile['entry'] })

  it('disables Start on a Not connected own printer, and offers no Reconnect while it is not wired', () => {
    mocked.facts = facts()
    try {
      const { menuContext } = homeCardActions.homeCardModel(own(), false, true, false, false)
      expect(menuContext.kind).toBe('own')
      expect(menuContext.state).toBe('offline')
      expect(menuContext.bleReconnect).toBe(false)
      mocked.facts = facts(linked)
      expect(homeCardActions.homeCardModel(own(), false, true, false, false).menuContext.state).toBe('idle')
      expect(homeCardActions.homeCardModel({ ...own(), state: 'offline' as const }, false, true, false, false).menuContext.state).toBe('offline')
      // A Ready-over-Bluetooth card keeps Start even when the offline flag is set.
      const cloudOwn = { ...own(), entry: { ...own().entry, cloud: { id: 'c1' } } as PrinterTile['entry'] }
      expect(homeCardActions.homeCardModel(cloudOwn, false, false, false, false).menuContext.state).toBe('idle') // offline flag set, link open
      mocked.facts = facts()
      expect(homeCardActions.homeCardModel(cloudOwn, false, false, false, false).menuContext.state).toBe('offline')
    } finally {
      mocked.facts = null
    }
  })
})
