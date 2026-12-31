import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import NearbyStop from '../NearbyStop.vue'
import { forgetLoadingClock, setLoadingPage } from '@/services/control/loading-page'
import { dismissStop, stopState, useStopRoutes } from '@/services/control/emergency-stop'

const flushPromises = () => new Promise(resolve => setTimeout(resolve, 0))
const svc = vi.hoisted(() => ({ nearbyStopOffered: vi.fn() }))
const socketStop = vi.hoisted(() => vi.fn())
vi.mock('@/services/recovery/nearby-stop', () => svc)
vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerEmergencyStop: socketStop } }))

/** Every way the stop service was given a printer to stop, and what the printer answered. */
const way = vi.fn()
const ways = vi.fn()

const LAN = 'http://newt.local'
/** The three-dot menu as one button: what it does with a press is the browser specs' (KAN-13126). */
const StopMenu = { props: ['aim'], template: '<button type="button" data-tid="nearby-stop-button" @click="aim()()" />' }
const render = (apiUrl = LAN, more: object = {}) => mount(NearbyStop, {
  propsData: { apiUrl, printerId: 'newt', ...more },
  stubs: { StopMenu },
  mocks: {
    $confirm: vi.fn().mockResolvedValue(false),
    $store: { getters: {}, state: { config: { apiUrl: 'http://walnut.local', uiSettings: { general: { confirmOnEstop: true } } } } }
  }
})

beforeEach(() => {
  svc.nearbyStopOffered.mockResolvedValue(true)
  way.mockResolvedValue('stopped')
  ways.mockReturnValue([{ send: way }])
  useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined, whoIsAt: async () => ({ who: 'this' }), ways })
})
afterEach(() => {
  useStopRoutes(null)
  dismissStop()
  vi.resetAllMocks()
})

describe('KAN-12442 the emergency stop on the no-access screen', () => {
  it('shows the stop only when the printer says it is on offer', async () => {
    const offered = render()
    await flushPromises()
    expect(offered.find('[data-tid="nearby-stop-button"]').exists()).toBe(true)
    expect(svc.nearbyStopOffered).toHaveBeenCalledWith(LAN)

    svc.nearbyStopOffered.mockResolvedValue(false)
    const notOffered = render()
    await flushPromises()
    expect(notOffered.find('[data-tid="nearby-stop"]').exists()).toBe(false)
  })

  it('KAN-15082: on a loading page the top bar has no stop, so this one is shown', async () => {
    const screen = {}
    const w = mount(NearbyStop, {
      propsData: { apiUrl: LAN, printerId: 'newt' },
      stubs: { StopMenu },
      mocks: { $route: { path: '/newt-1234', params: { printer: 'newt-1234' } }, $store: { getters: {} } }
    })
    await flushPromises()
    expect(w.find('[data-tid="nearby-stop"]').exists()).toBe(false)
    setLoadingPage(screen, true, ['newt'])
    await flushPromises()
    expect(w.find('[data-tid="nearby-stop"]').exists()).toBe(true)
    setLoadingPage(screen, false)
    forgetLoadingClock()
    w.destroy()
  })

  it('is hidden while the answer is not in yet', async () => {
    svc.nearbyStopOffered.mockReturnValue(new Promise(() => { /* never answers */ }))
    const w = render()
    await flushPromises()
    expect(w.find('[data-tid="nearby-stop"]').exists()).toBe(false)
  })

  it('stops the printer that refused, not the one Control has open, and says what became of it', async () => {
    const w = render()
    await flushPromises()
    await w.get('[data-tid="nearby-stop-button"]').trigger('click')
    await flushPromises()
    expect(ways).toHaveBeenCalledOnce()
    // No store: nothing of the page's own connection or sign-in is used for it.
    expect(ways.mock.calls[0][0]).toMatchObject({ id: 'newt', apiUrl: LAN, store: null })
    expect(socketStop).not.toHaveBeenCalled()
    expect(stopState.phase).toBe('stopped')
  })

  it('an id that is only what the address said of itself: the stop goes by it as well, and nothing is called stopped (KAN-14344)', async () => {
    ways.mockReturnValue([{ send: way, address: LAN }])
    const w = render(LAN, { heard: true })
    await flushPromises()
    await w.get('[data-tid="nearby-stop-button"]').trigger('click')
    await flushPromises()
    expect(ways.mock.calls[0][0]).toMatchObject({ id: 'newt', heard: true, apiUrl: LAN })
    expect(way).toHaveBeenCalled()
    expect(stopState).toMatchObject({ phase: 'failed', why: 'unproven' })
  })

  it('a second press is sent at once: it never waits for the first', async () => {
    way.mockReturnValue(new Promise(() => { /* never answers */ }))
    const w = render()
    await flushPromises()
    const button = w.get('[data-tid="nearby-stop-button"]')
    await button.trigger('click')
    expect(button.attributes('disabled')).toBeUndefined()
    await button.trigger('click')
    expect(way).toHaveBeenCalledTimes(2)
    expect(stopState.phase).toBe('sending')
  })

  it('never asks, even with a value an older Control saved', async () => {
    const w = render()
    await flushPromises()
    await w.get('[data-tid="nearby-stop-button"]').trigger('click')
    await flushPromises()
    expect(w.vm.$confirm).not.toHaveBeenCalled()
    expect(way).toHaveBeenCalledTimes(1)
  })

  it('asks again for another printer and drops a late answer for the old one', async () => {
    let late: (v: boolean) => void = () => { /* set below */ }
    svc.nearbyStopOffered.mockImplementationOnce(() => new Promise<boolean>(resolve => { late = resolve }))
    svc.nearbyStopOffered.mockResolvedValueOnce(false)
    const w = render()
    await w.setProps({ apiUrl: 'http://other.local' })
    await flushPromises()
    late(true)
    await flushPromises()
    expect(w.find('[data-tid="nearby-stop"]').exists()).toBe(false)
  })
})
