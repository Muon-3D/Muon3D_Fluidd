/**
 * KAN-15082: which branches of the opening page are a loading page to the top bar, which then has no stop.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLocalVue, shallowMount } from '@vue/test-utils'
import Vue from 'vue'
import Vuetify from 'vuetify'

import PrinterOpening from '../PrinterOpening.vue'
import { activationState } from '@/services/muon-cloud/activate'
import { cloudState } from '@/services/muon-cloud/state'
import { bluetoothWay, keyOf } from '@/services/muon-cloud/bluetooth-way'
import { foreignRegistry } from '@/services/foreign-printers/registry'
import { forgetLoadingClock, loadingPage } from '@/services/control/loading-page'

const page = vi.hoisted(() => ({ state: null as any }))
vi.mock('@/services/printer-pages', async () => {
  const { default: Vue } = await import('vue')
  page.state = Vue.observable({ missing: null, notOpened: null as unknown, reason: null, refused: null, choices: null, looking: null })
  return {
    activeSlug: () => null,
    unsavedFor: () => null,
    openPrinterAt: vi.fn(() => Promise.resolve(true)),
    openChosen: vi.fn(),
    printerPagesState: page.state,
    nameOnPage: () => 'Maple',
    printerOnPage: () => ({ kind: 'cloud', printerId: 'p1' }),
    resolveSlug: () => ({ kind: 'cloud', printerId: 'p1' })
  }
})
vi.mock('@/services/muon-ble/pairing', () => ({ startPairing: vi.fn() }))

Vue.use(Vuetify)
const localVue = createLocalVue()
type Scenario = [string, () => void]
const SLUG = 'maple-e5ca'
const mounted: Array<{ destroy: () => void }> = []

function show () {
  const wrapper = shallowMount(PrinterOpening, { localVue, vuetify: new Vuetify(), propsData: { slug: SLUG } })
  mounted.push(wrapper)
  return wrapper
}

const printer = (online: boolean, lastSeen = 0) => ({ id: 'p1', name: 'Maple', model: 'M1', state: online ? 'ready' : 'offline', online, last_seen: lastSeen })

function reset () {
  Object.assign(page.state, { missing: null, notOpened: null, reason: null, refused: null, choices: null, looking: null })
  Object.assign(bluetoothWay, { key: null, phase: null })
  cloudState.printers = [] as never
  cloudState.status = {}
  activationState.switching = null
  activationState.pairing = null
  activationState.error = null
  foreignRegistry.unreadable = false
  forgetLoadingClock()
}

beforeEach(reset)
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.destroy()
  reset()
})

const plain = { id: 'p1', label: 'Maple', hosts: ['192.168.2.7'], reach: 'yes', said: null, looking: false, gaveUp: false }

describe('KAN-15082 when the opening page is a loading page', () => {
  it.each<Scenario>([
    ['"Opening…"', () => {}],
    ['"Looking for … on this network"', () => { page.state.looking = SLUG }],
    ['opening over Bluetooth', () => { Object.assign(bluetoothWay, { phase: 'connecting', key: keyOf({ id: 'p1', name: 'Maple' }) }) }]
  ])('%s is one, and it is cleared as the page goes', (_what, arrange) => {
    arrange()
    const w = show()
    expect(loadingPage.count).toBe(1)
    w.destroy()
    expect(loadingPage.count).toBe(0)
  })

  it.each<Scenario>([
    ['"Reconnecting…"', () => { cloudState.printers = [printer(false, Date.now() / 1000)] as never }],
    ['an error', () => { activationState.error = 'Printer is offline' }],
    ['the question about no encryption', () => { page.state.notOpened = { slug: SLUG, line: 'x', ask: true, action: 'Connect anyway', link: null, plain } }],
    ['a refusal', () => { page.state.refused = { slug: SLUG, printerId: 'p1' } }],
    ['which printer is meant', () => { page.state.choices = { slug: SLUG, rows: [{ printerId: 'p1', label: 'Maple', locked: false }] } }],
    ['unreadable saved printers', () => { page.state.missing = SLUG; foreignRegistry.unreadable = true }]
  ])('%s is none', (_what, arrange) => {
    arrange()
    show()
    expect(loadingPage.count).toBe(0)
  })

  // "No printer called … here" needs a slug that resolves to nothing, which this mock never does: its getter is read.
  it('"No printer called … here" is none', () => {
    const loading = (PrinterOpening as any).options.computed.loading.get
    expect(loading.call({ overBluetooth: false, unreadable: false, looking: false, missing: true })).toBe(false)
  })

  it('follows the page from a waiting branch to an error', async () => {
    show()
    expect(loadingPage.count).toBe(1)
    activationState.error = 'Printer is offline'
    await Vue.nextTick()
    expect(loadingPage.count).toBe(0)
  })
})
