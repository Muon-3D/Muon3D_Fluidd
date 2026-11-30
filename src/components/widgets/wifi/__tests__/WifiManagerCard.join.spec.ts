import { enableAutoDestroy, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import WifiManagerCard from '../WifiManagerCard.vue'
import { resetWifiProbe, wifiProbe } from '@/services/wifi/saved-probe'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'

// KAN-6404 / KAN-6776: a busy scan is retried, an image without /wifi/show
// still lists its networks, and a join that drops the link is checked, not failed.

const wifiScan = vi.fn()
const wifiSaved = vi.fn()
const wifiDetails = vi.fn()
const wifiConnect = vi.fn()
const wifiCurrent = vi.fn()

vi.mock('@/aux_api/useAuxApi', () => ({
  useAuxApi: () => ({
    wifi: {
      wifiScanWifiScanGet: wifiScan,
      wifiSavedWifiSavedGet: wifiSaved,
      getDetailsWifiShowGet: wifiDetails,
      wifiConnectWifiConnectPost: wifiConnect,
      wifiCurrentWifiCurrentGet: wifiCurrent
    },
    ap: { wifiStatusWifiApDeviceStatusGet: vi.fn() }
  })
}))

const hotspot = vi.hoisted(() => ({ value: false }))
vi.mock('@/aux_api/useHotspotCheck', async () => {
  const Vue = (await vi.importActual<typeof import('vue')>('vue')).default
  return { useHotspotCheck: () => ({ onHotspot: Vue.observable(hotspot) }) }
})

const emit = vi.fn()
vi.mock('@/eventBus', () => ({ EventBus: { $emit: (...args: unknown[]) => emit(...args) } }))

const dispatch = vi.fn()
const mocks = () => ({
  $t: (key: string) => key,
  $route: { name: 'Overview' },
  $store: { getters: { 'protection/isLocked': false }, state: { printer: { printer: { info: {} } } }, dispatch }
})

const status = (code: number, data: unknown = {}) => Object.assign(new Error(`Request failed with status code ${code}`), { response: { status: code, data } })
const busy = () => status(409, { detail: 'at most 4 Wi-Fi operations may be in flight at once' })
const dropped = () => Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK', request: {} })
const NETWORKS = [{ ssid: 'Workshop', signal: 70, security: 'WPA2', in_use: true }, { ssid: 'Guest', signal: 40, security: 'WPA2', in_use: false }]

enableAutoDestroy(afterEach)

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  resetWifiProbe()
  printerTransportBinding.remote = false
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  wifiScan.mockResolvedValue({ data: NETWORKS })
  wifiSaved.mockResolvedValue({ data: [{ name: 'Workshop', uuid: 'u1', device: 'wlan0' }] })
  wifiDetails.mockRejectedValue(status(404, { detail: "Connection profile 'x' not found" }))
})

afterEach(() => {
  printerTransportBinding.remote = false
  vi.useRealTimers()
})

describe('a scan the printer answers 409 (busy)', () => {
  it('asks again after a wait, and shows the list with no error', async () => {
    wifiScan.mockRejectedValueOnce(busy()).mockRejectedValueOnce(busy())
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    expect(wifiScan).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1000)
    expect(wifiScan).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2000)
    expect(wifiScan).toHaveBeenCalledTimes(3)

    const card = wrapper.vm as any
    expect(card.sortedNetworks.map((n: any) => n.ssid)).toEqual(['Workshop', 'Guest'])
    expect(card.routeProblem).toBeNull()
    expect(emit).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('over a remote route too: no "can\'t do this" note and polling is not stopped for good', async () => {
    printerTransportBinding.remote = true
    wifiScan.mockRejectedValue(busy())
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000)

    expect(wifiScan).toHaveBeenCalledTimes(4) // the first ask and three retries
    expect((wrapper.vm as any).routeProblem).toBeNull()
    expect(wrapper.find('[data-tid=wifi-route-problem]').exists()).toBe(false)
    expect((wrapper.vm as any).fetching).toBe(false)
    expect(emit).not.toHaveBeenCalled()
  })

  it('stops retrying once the card is gone', async () => {
    wifiScan.mockRejectedValue(busy())
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    wrapper.destroy()
    await vi.advanceTimersByTimeAsync(10000)
    expect(wifiScan).toHaveBeenCalledTimes(1)
  })
})

describe('an older image whose /wifi/show answers 404', () => {
  it('lists the networks, none saved, and stops asking when the route itself is missing', async () => {
    wifiSaved.mockRejectedValue(status(404, { detail: 'Not Found' }))
    wifiDetails.mockRejectedValue(status(404, { detail: 'Not Found' }))
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(10000) // 3 polls

    const card = wrapper.vm as any
    expect(card.sortedNetworks.map((n: any) => n.ssid)).toEqual(['Workshop', 'Guest'])
    expect(card.knownSsids.size).toBe(0)
    expect(wifiDetails).toHaveBeenCalledTimes(1)
    expect(wifiProbe.showUnsupported).toBe(true)
    expect(emit).not.toHaveBeenCalled()
    expect(wrapper.find('[data-tid=wifi-networks]').exists()).toBe(true)
  })

  it('a 404 naming the profile only means that network is not saved', async () => {
    wifiSaved.mockRejectedValue(status(404, { detail: 'Not Found' }))
    wifiDetails.mockImplementation(async (ssid: string) => {
      if (ssid === 'Workshop') return { data: {} }
      throw status(404, { detail: `Connection profile '${ssid}' not found` })
    })
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)

    expect([...(wrapper.vm as any).knownSsids]).toEqual(['Workshop'])
    expect(wifiDetails).toHaveBeenCalledTimes(2)
    expect(wifiProbe.showUnsupported).toBe(false)
  })
})

describe('the join dialog', () => {
  const open = async () => {
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    const card = wrapper.vm as any
    card.selectedNetwork = { ssid: 'Guest', security: 'WPA2', in_use: false }
    card.showPasswordDialog = true
    await wrapper.vm.$nextTick()
    return { wrapper, card }
  }

  it('says its title and button through en.yaml keys', async () => {
    const { wrapper } = await open()
    expect(wrapper.text()).toContain('app.wifi.join.title')
    expect(wrapper.find('[data-tid=wifi-connect]').text()).toBe('app.general.btn.connect')
    expect(wrapper.text()).not.toContain('app.general.confirm.enter_password')
  })

  it('sends an empty password as none, so the printer can use a key it saved', async () => {
    wifiConnect.mockResolvedValue({ data: { status: 'connecting', ssid: 'Guest' } })
    const { card } = await open()
    card.password = ''
    await card.connectWithPassword()
    expect(wifiConnect).toHaveBeenCalledWith({ ssid: 'Guest', password: undefined })
    expect(card.passwordError).toBeNull()
  })

  it('refuses a key no WPA network takes, before sending it', async () => {
    const { card } = await open()
    card.password = 'short'
    await card.connectWithPassword()
    expect(wifiConnect).not.toHaveBeenCalled()
    expect(card.passwordError).toBe('app.wifi.join.invalid_password')
  })
})

describe('join success detection when the link drops', () => {
  const join = async () => {
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    const card = wrapper.vm as any
    card.selectedNetwork = { ssid: 'Guest', security: 'WPA2', in_use: false }
    card.password = 'correct horse'
    const done = card.connectToSelected()
    return { card, done }
  }

  it('reports success when the printer answers on the new network', async () => {
    wifiConnect.mockRejectedValue(dropped())
    wifiCurrent.mockRejectedValueOnce(dropped()).mockResolvedValue({ data: { ssid: 'Guest', in_use: true } })
    const { done } = await join()
    await vi.advanceTimersByTimeAsync(20000)
    await done

    expect(emit).toHaveBeenCalledWith('app.wifi.msg.connect.success Guest', { type: 'success', timeout: 2000 })
    expect(emit).not.toHaveBeenCalledWith(expect.stringContaining('app.wifi.msg.connect.error'), expect.anything())
  })

  it('says it is switching, not failed, when the printer is out of reach', async () => {
    wifiConnect.mockRejectedValue(status(504))
    wifiCurrent.mockRejectedValue(dropped())
    const { done } = await join()
    await vi.advanceTimersByTimeAsync(20000)
    await done

    expect(emit).toHaveBeenCalledWith('app.wifi.msg.connect.switching', { type: 'primary', timeout: 10000 })
    expect(emit).not.toHaveBeenCalledWith(expect.stringContaining('app.wifi.msg.connect.error'), expect.anything())
  })

  it('says it did not join when the printer answers on another network', async () => {
    wifiConnect.mockRejectedValue(dropped())
    wifiCurrent.mockResolvedValue({ data: { ssid: 'Workshop', in_use: true } })
    const { done } = await join()
    await vi.advanceTimersByTimeAsync(20000)
    await done

    expect(emit).toHaveBeenCalledWith('app.wifi.msg.connect.not_joined', { type: 'error', timeout: 8000 })
  })

  it('reads MuonOS\'s "restored" answer as a failed join, not a success', async () => {
    wifiConnect.mockResolvedValue({ data: { status: 'restored', ssid: 'Workshop', code: 'wrong_password', warning: '…' } })
    const { done } = await join()
    await vi.advanceTimersByTimeAsync(0)
    await done

    expect(emit).toHaveBeenCalledWith('app.wifi.msg.connect.restored', { type: 'error', timeout: 8000 })
    expect(emit).not.toHaveBeenCalledWith('app.wifi.msg.connect.success Guest', expect.anything())
  })

  it('still reports an answered failure at once', async () => {
    wifiConnect.mockRejectedValue(status(400, { detail: { code: 'wrong_password', message: 'Could not connect' } }))
    const { done } = await join()
    await done
    expect(wifiCurrent).not.toHaveBeenCalled()
    expect(emit).toHaveBeenCalledWith(expect.stringContaining('app.wifi.msg.connect.error'), { type: 'error', timeout: 5000 })
  })
})
