import Vue from 'vue'
import { enableAutoDestroy, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import WifiManagerCard from '../WifiManagerCard.vue'
import { resetNmcliQueue } from '@/services/wifi/nmcli-queue'
import { resetWifiProbe } from '@/services/wifi/saved-probe'

// KAN-13036: the printer's address is read once per connection. When its lists say it is on no network, the page reads
// the address again.

const wifiScan = vi.fn()
const wifiSaved = vi.fn()
const machineSystemInfo = vi.hoisted(() => vi.fn())

vi.mock('@/api/socketActions', () => ({ SocketActions: { machineSystemInfo } }))
vi.mock('@/aux_api/useAuxApi', () => ({
  useAuxApi: () => ({
    wifi: { wifiScanWifiScanGet: wifiScan, wifiSavedWifiSavedGet: wifiSaved },
    ap: { wifiStatusWifiApDeviceStatusGet: vi.fn() }
  })
}))
vi.mock('@/aux_api/useHotspotCheck', () => ({ useHotspotCheck: () => ({ onHotspot: { value: false } }) }))
vi.mock('@/eventBus', () => ({ EventBus: { $emit: vi.fn() } }))

const info = Vue.observable({ network: {} as Record<string, unknown> })
const mocks = () => ({
  $t: (key: string) => key,
  $route: { name: 'Overview' },
  $store: { getters: { 'protection/isLocked': false, get 'server/getSystemInfo' () { return info } }, state: { printer: { printer: { info: {} } } }, dispatch: vi.fn() }
})

enableAutoDestroy(afterEach)

describe('the Wi-Fi card after the printer left its network', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    resetWifiProbe()
    resetNmcliQueue()
    info.network = { wlan0: { ip_addresses: [{ family: 'ipv4', address: '192.0.2.7' }] } }
    wifiScan.mockResolvedValue({ data: [{ ssid: 'Guest net', signal: 50, security: 'WPA2', in_use: false }] })
    wifiSaved.mockResolvedValue({ data: [{ name: 'Office net', uuid: '1', device: null }] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('reads the address again, and says "not connected" once it is gone', async () => {
    machineSystemInfo.mockImplementation(async () => { info.network = {} })
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(12_000)

    expect(machineSystemInfo).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-tid=wifi-current-state]').text()).toContain('Not on a Wi-Fi network')
  })

  it('asks once, not at every poll, when the address is still there', async () => {
    machineSystemInfo.mockResolvedValue(undefined)
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(20_000)

    expect(machineSystemInfo).toHaveBeenCalledTimes(1)
    expect(wrapper.find('[data-tid=wifi-connected-name]').text()).toBe('Connected to Wi-Fi')
  })
})
