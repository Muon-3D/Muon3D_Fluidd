/**
 * KAN-15084: the opening page's spinner turned for ever. After WAIT_SAYS_MS it says it is still trying, while the open or
 * the search goes on.
 */
import { createLocalVue, mount, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue, { nextTick } from 'vue'
import Vuetify from 'vuetify'

import PrinterOpening from '../PrinterOpening.vue'
import { openChosen, openPrinterAt } from '@/services/printer-pages'
import { WAIT_SAYS_MS } from '@/services/connection/view'
import { activationState } from '@/services/muon-cloud/activate'
import { cloudState } from '@/services/muon-cloud/state'
import { bluetoothWay, keyOf } from '@/services/muon-cloud/bluetooth-way'
import { forgetLoadingClock, loadingPage } from '@/services/control/loading-page'
import * as stopping from '@/services/control/emergency-stop'
import { bar, hasStop } from '@/components/layout/__tests__/waiting-bar'

const page = vi.hoisted(() => ({ state: null as any }))
vi.mock('@/services/printer-pages', async () => {
  const { default: Vue } = await import('vue')
  const target = (slug: string) => ({ kind: 'cloud', printerId: slug === 'oak-1a2b' ? 'p2' : 'p1' })
  page.state = Vue.observable({ missing: null, notOpened: null as unknown, reason: null, refused: null, choices: null, looking: null })
  return {
    activeSlug: () => null,
    isForeignSlug: () => false,
    knownPrinters: () => [],
    unsavedFor: () => null,
    openPrinterAt: vi.fn(() => Promise.resolve(true)),
    openChosen: vi.fn(),
    printerPagesState: page.state,
    nameOnPage: () => 'Maple',
    printerOnPage: target,
    resolveSlug: target
  }
})
vi.mock('@/services/muon-ble/pairing', () => ({ startPairing: vi.fn() }))
vi.mock('@/services/flags', () => ({ controlHomeV3: () => false, helpEnabled: () => false, searchLabel: () => 'Search' }))
vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))
vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))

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
function topBar () {
  const wrapper = bar()
  mounted.push(wrapper)
  return wrapper
}
const advance = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms)
  await nextTick()
}
const turning = (w: ReturnType<typeof show>) => w.find('v-progress-circular-stub').exists()

function reset () {
  Object.assign(page.state, { missing: null, notOpened: null, reason: null, refused: null, choices: null, looking: null })
  Object.assign(bluetoothWay, { key: null, phase: null })
  cloudState.printers = [] as never
  cloudState.status = {}
  activationState.switching = null
  activationState.pairing = null
  activationState.error = null
  forgetLoadingClock()
}

beforeEach(() => {
  reset()
  vi.useFakeTimers()
  vi.spyOn(stopping, 'openPrinter').mockImplementation(() => ({ name: 'Maple' }) as ReturnType<typeof stopping.openPrinter>)
  vi.mocked(openPrinterAt).mockClear()
  vi.mocked(openChosen).mockClear()
})
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.destroy()
  reset()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('KAN-15084 the opening page does not wait for ever without saying so', () => {
  it.each<Scenario>([
    ['"Opening…"', () => {}],
    ['"Looking for … on this network"', () => { page.state.looking = SLUG }]
  ])('KAN-15084: %s turns until 20 s, then says it is still trying, with the stop in the top bar in the same step', async (_what, arrange) => {
    arrange()
    const w = show()
    const top = topBar()
    await advance(WAIT_SAYS_MS - 100)
    expect(turning(w)).toBe(true)
    expect(loadingPage.count).toBe(1)
    expect(hasStop(top)).toBe(false)
    await advance(100)
    expect(turning(w)).toBe(false)
    expect(w.text()).toContain('Opening Maple…')
    expect(w.text()).toContain('No answer from Maple yet. Still trying.')
    expect(loadingPage.count).toBe(0)
    expect(hasStop(top)).toBe(true)
    // "Try again" would do nothing beside an open that is still under way.
    expect(w.find('[data-tid="printer-opening-retry"]').exists()).toBe(false)
  })

  it('KAN-15084: nothing is given up, and a printer that answers at 25 s opens by itself', async () => {
    const answered = Vue.observable({ now: false })
    const host = mount({
      render (h) {
        return answered.now ? h('div', { attrs: { 'data-tid': 'printer-page' } }) : h(PrinterOpening, { props: { slug: SLUG } })
      }
    }, { localVue, vuetify: new Vuetify(), stubs: { NoWayLine: true, BluetoothWay: true, RouterLink: true } })
    mounted.push(host)
    await advance(25_000)
    expect(host.text()).toContain('No answer from Maple yet. Still trying.')
    expect(openPrinterAt).not.toHaveBeenCalled()
    expect(openChosen).not.toHaveBeenCalled()
    expect(page.state.notOpened).toBeNull()
    expect(activationState.error).toBeNull()
    answered.now = true
    await nextTick()
    expect(host.find('[data-tid="printer-page"]').exists()).toBe(true)
    expect(loadingPage.count).toBe(0)
  })

  it('KAN-15084: opening over Bluetooth is not written over', async () => {
    Object.assign(bluetoothWay, { phase: 'connecting', key: keyOf({ id: 'p1', name: 'Maple' }) })
    const w = show()
    await advance(25_000)
    expect(w.find('[data-tid="printer-opening-bluetooth"]').exists()).toBe(true)
    expect(loadingPage.count).toBe(1)
  })

  it('KAN-15084: the browser\'s Bluetooth list, opened from the spinner, stays until it is answered', async () => {
    const w = show()
    await advance(10_000)
    bluetoothWay.phase = 'choosing'
    await advance(15_000)
    expect(turning(w)).toBe(true)
    bluetoothWay.phase = null
    await advance(0)
    expect(w.text()).toContain('No answer from Maple yet. Still trying.')
  })

  it('KAN-15084: another address starts its own 20 s', async () => {
    const w = show()
    await advance(25_000)
    await w.setProps({ slug: 'oak-1a2b' })
    await advance(WAIT_SAYS_MS - 100)
    expect(turning(w)).toBe(true)
    await advance(100)
    expect(turning(w)).toBe(false)
  })
})
