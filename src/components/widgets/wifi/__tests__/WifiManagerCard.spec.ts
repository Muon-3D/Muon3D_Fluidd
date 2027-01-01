import { enableAutoDestroy, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import WifiManagerCard from '../WifiManagerCard.vue'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'
import { refusedHere } from '@/services/wifi/panel-only'

const wifiScan = vi.fn()
const deviceStatus = vi.fn()
const deviceDown = vi.fn()
const deviceUp = vi.fn()
const wifiDetails = vi.fn()
const wifiConnect = vi.fn()
const wifiCurrent = vi.fn()
const wifiForget = vi.fn()
const apDeviceStatus = vi.fn()
const wifiDisconnect = vi.fn()
const wifiSwitch = vi.fn()

vi.mock('@/aux_api/useAuxApi', () => ({
  useAuxApi: () => ({
    wifi: {
      wifiScanWifiScanGet: wifiScan,
      wifiStatusWifiDeviceStatusGet: deviceStatus,
      wifiDeviceDownWifiDeviceDownPost: deviceDown,
      wifiDeviceUpWifiDeviceUpPost: deviceUp,
      getDetailsWifiShowGet: wifiDetails,
      wifiConnectWifiConnectPost: wifiConnect,
      wifiCurrentWifiCurrentGet: wifiCurrent,
      wifiForgetWifiForgetDelete: wifiForget,
      wifiDisconnectWifiDisconnectPost: wifiDisconnect,
      wifiSwitchWifiUpPost: wifiSwitch
    },
    ap: {
      wifiStatusWifiApDeviceStatusGet: apDeviceStatus
    }
  })
}))

// A test sets `value` to put the page on the printer's hotspot. The card
// reads it through a cached getter, so it is made reactive in place.
const hotspot = vi.hoisted(() => ({ value: false }))
vi.mock('@/aux_api/useHotspotCheck', async () => {
  const Vue = (await vi.importActual<typeof import('vue')>('vue')).default
  return { useHotspotCheck: () => ({ onHotspot: Vue.observable(hotspot) }) }
})

const emit = vi.fn()
vi.mock('@/eventBus', () => ({
  EventBus: { $emit: (...args: unknown[]) => emit(...args) }
}))

const dispatch = vi.fn()

/** `locked`: MuonOS network protection is on and this browser has no identity. */
const mocks = (locked = false) => ({
  $t: (key: string) => key,
  $route: { name: 'Overview' },
  $store: { getters: { 'protection/isLocked': locked }, dispatch }
})

/** Moonraker's refusal, as axios hands it to the card. */
const refused = (message: string) => Object.assign(new Error('Request failed with status code 403'), {
  response: { status: 403, statusText: 'Forbidden', data: { error: { code: 403, message } } }
})

const panelOnly = () => Object.assign(new Error('Request failed with status code 403'), {
  response: { status: 403, statusText: 'Forbidden', data: { detail: 'panel_only' } }
})

// A card polls on a real interval until destroyed. Without this, a wrapper
// from one test keeps calling the Aux API during the next.
enableAutoDestroy(afterEach)

describe('WifiManagerCard under network protection (SEC-8)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    wifiScan.mockResolvedValue({ data: [] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('says it is protected in place of the network list, and scans nothing', async () => {
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks(true) })
    await vi.advanceTimersByTimeAsync(11000)

    expect(wrapper.find('protectednotice-stub').exists()).toBe(true)
    expect(wrapper.find('[data-tid=wifi-networks]').exists()).toBe(false)
    expect(wifiScan).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('closes the network dialog and forgets its key when this browser loses access', async () => {
    const $store = Vue.observable(mocks().$store)
    const wrapper = shallowMount(WifiManagerCard, { mocks: { ...mocks(), $store } })
    await vi.advanceTimersByTimeAsync(0)
    await wrapper.setData({ selectedNetwork: { ssid: 'HomeWiFi', security: 'WPA2' } })
    await wrapper.vm.promptOrConnect()
    await wrapper.setData({ password: 'correct horse', showKey: true })
    expect(wrapper.vm.showPasswordDialog).toBe(true)

    $store.getters['protection/isLocked'] = true
    await wrapper.vm.$nextTick()
    expect(wrapper.vm.showPasswordDialog).toBe(false)
    expect(wrapper.vm.password).toBe('')
    expect(wrapper.vm.showKey).toBe(false)
  })

  it('scans as before when protection leaves this browser alone', async () => {
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks(false) })
    await vi.advanceTimersByTimeAsync(0)

    expect(wrapper.find('[data-tid=wifi-networks]').exists()).toBe(true)
    expect(wifiScan).toHaveBeenCalledTimes(1)
    wrapper.destroy()
  })

  it('skips scans while off, searches on power-up and rolls back a refused toggle', async () => {
    deviceStatus.mockResolvedValueOnce({ data: { state: 'disconnected', user_disconnected: true } })
    deviceStatus.mockResolvedValueOnce({ data: { state: 'connected' } })
    deviceUp.mockResolvedValueOnce({ data: { status: 'up' } })
    deviceDown.mockRejectedValueOnce(new Error('offline'))
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(11000)
    expect(wifiScan).not.toHaveBeenCalled()
    expect(wrapper.find('[data-tid=wifi-networks]').exists()).toBe(false)
    const vm = wrapper.vm as any
    await vm.toggleDevice(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(wifiScan).toHaveBeenCalledWith(true, { params: { force: true } })
    const down = vm.toggleDevice(false)
    expect(vm.powered).toBe(false)
    await down
    expect(vm.powered).toBe(true)
    expect(wrapper.get('[role=alert]').text()).toContain('Could not switch')
  })

  it('asks for the level again when a scan is refused', async () => {
    wifiScan.mockRejectedValueOnce(refused("'/server/aux/wifi/scan' is protected on this printer."))
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks(false) })
    await vi.advanceTimersByTimeAsync(0)

    expect(dispatch).toHaveBeenCalledWith('protection/onRefused')
    wrapper.destroy()
  })

  it("shows Moonraker's reason when a connection is refused", async () => {
    // The toast used to read `detail || statusText`, and `+` binds before
    // `||`, so it always said "... undefined" and never gave a reason.
    const reason = "'/server/aux/wifi/connect' is protected on this printer."
    wifiConnect.mockRejectedValueOnce(refused(reason))
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks(false) })
    const card = wrapper.vm as any
    card.selectedNetwork = { ssid: 'Workshop', security: 'WPA2' }

    await card.connectToSelected()

    expect(emit).toHaveBeenCalledWith(
      `app.wifi.msg.connect.error ${reason}`,
      { type: 'error', timeout: 5000 }
    )
    wrapper.destroy()
  })
})

describe('WifiManagerCard over Iroh (KAN-3601)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    wifiScan.mockResolvedValue({ data: [] })
  })

  afterEach(() => {
    printerTransportBinding.remote = false
    refusedHere.disconnect = false
    vi.useRealTimers()
  })

  it('lists networks over Iroh like anywhere else: the Aux client sends the call to muon-link', async () => {
    printerTransportBinding.remote = true
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks(false) })
    await vi.advanceTimersByTimeAsync(0)

    expect(wifiScan).toHaveBeenCalled()
    expect(wrapper.find('[data-tid=wifi-networks]').exists()).toBe(true)
    expect(wrapper.find('[data-tid=wifi-route-problem]').exists()).toBe(false)
    wrapper.destroy()
  })

  it('says an older muon-link cannot do it, and an owner who turned the route off', async () => {
    printerTransportBinding.remote = true
    wifiScan.mockRejectedValueOnce(Object.assign(new Error('404'), { response: { status: 404, data: 'Not Found' } }))
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks(false) })
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.find('[data-tid=wifi-route-problem]').attributes('data-problem')).toBe('not-available')

    wifiScan.mockRejectedValueOnce(Object.assign(new Error('403'), { response: { status: 403, data: { error: 'path_disabled', detail: { code: 'path_disabled' } } } }))
    // No poll over a remote route (the panel never takes printer compute): the Scan button asks again.
    await wrapper.find('[data-tid=wifi-refresh]').trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.find('[data-tid=wifi-route-problem]').attributes('data-problem')).toBe('path-rule')
    wrapper.destroy()
  })

  it('does not poll for scans over a remote route', async () => {
    printerTransportBinding.remote = true
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks(false) })
    await vi.advanceTimersByTimeAsync(0)
    expect(wifiScan).toHaveBeenCalledTimes(1)
    // One more look when the first list can't be whole (KAN-12957), and no poll.
    await vi.advanceTimersByTimeAsync(60000)
    expect(wifiScan).toHaveBeenCalledTimes(2)
    wrapper.destroy()
  })

  it('scans again, and drops the note, when the route changes', async () => {
    printerTransportBinding.remote = true
    wifiScan.mockRejectedValueOnce(Object.assign(new Error('404'), { response: { status: 404, data: 'Not Found' } }))
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks(false) })
    await vi.advanceTimersByTimeAsync(0)
    expect(wrapper.find('[data-tid=wifi-route-problem]').exists()).toBe(true)

    printerTransportBinding.remote = false
    await vi.advanceTimersByTimeAsync(0)

    expect(wifiScan).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-tid=wifi-route-problem]').exists()).toBe(false)
    wrapper.destroy()
  })

  it('keeps the Disconnect button over Bluetooth even if a previous LAN printer refused disconnect as panel-only (KAN-2767)', async () => {
    printerTransportBinding.remote = true
    refusedHere.disconnect = true
    wifiScan.mockResolvedValue({ data: [{ ssid: 'Workshop', in_use: true, signal: 78, security: 'WPA2', chan: 36, freq: 5180, rate: 540 }] })
    const wrapper = shallowMount(WifiManagerCard, {
      mocks: { ...mocks(false), $store: { ...mocks(false).$store, state: { printer: { printer: { info: {} } } } } }
    })
    await vi.advanceTimersByTimeAsync(0)

    expect(wrapper.find('[data-tid=wifi-disconnect]').exists()).toBe(true)
    expect(wrapper.find('[data-tid=wifi-disconnect-panel]').exists()).toBe(false)
    wrapper.destroy()
  })
})

describe('WifiManagerCard joining another network', () => {
  const network = { ssid: 'HomeWiFi', security: 'WPA2', in_use: false }

  beforeEach(() => {
    vi.clearAllMocks()
    wifiScan.mockResolvedValue({ data: [] })
    hotspot.value = false
  })

  it('asks first from the LAN, where the printer leaves the network this page is on', async () => {
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks(false) })
    const card = wrapper.vm as any

    card.onNetworkClick(network)
    await wrapper.vm.$nextTick()

    expect(card.showWarningDialog).toBe(true)
    expect(wifiConnect).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('app.wifi.modal.warning.message')
    wrapper.destroy()
  })

  it('asks first on the hotspot too, where joining moves the hotspot and drops the phone', async () => {
    hotspot.value = true
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks(false) })
    const card = wrapper.vm as any

    card.onNetworkClick(network)
    await wrapper.vm.$nextTick()

    expect(card.showWarningDialog).toBe(true)
    expect(wifiConnect).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('app.wifi.modal.warning.hotspot_message')
    wrapper.destroy()
  })
})

describe('WifiManagerCard forgetting a network', () => {
  const confirm = vi.fn()
  const withConfirm = () => ({ ...mocks(false), $confirm: confirm, $store: { ...mocks(false).$store, state: { printer: { printer: { info: {} } } } } })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    wifiScan.mockResolvedValue({ data: [] })
    wifiForget.mockResolvedValue({})
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('asks first, saying the page may be lost and the printer drops off the network, and forgets nothing until yes', async () => {
    confirm.mockResolvedValueOnce(false)
    const wrapper = shallowMount(WifiManagerCard, { mocks: withConfirm() })
    await vi.advanceTimersByTimeAsync(0)
    await (wrapper.vm as any).forgetConfirm({ ssid: 'Workshop', in_use: true })

    expect(confirm).toHaveBeenCalledTimes(1)
    expect(confirm.mock.calls[0][0]).toMatch(/lose this page/)
    expect(confirm.mock.calls[0][0]).toMatch(/drop off this network/)
    expect(confirm.mock.calls[0][1]).toMatchObject({ danger: true })
    expect(wifiForget).not.toHaveBeenCalled()

    confirm.mockResolvedValueOnce(true)
    await (wrapper.vm as any).forgetConfirm({ ssid: 'Workshop', in_use: true })
    expect(wifiForget).toHaveBeenCalledWith('Workshop')
    wrapper.destroy()
  })

  it('shows the network it is on even when its name is hidden, as connected', async () => {
    wifiScan.mockResolvedValue({ data: [{ ssid: '', in_use: true, signal: 70, security: 'WPA2', chan: 36, freq: 5180, rate: 540 }, { ssid: '', in_use: false, signal: 40, security: 'WPA2', chan: 1, freq: 2412, rate: 65 }] })
    const wrapper = shallowMount(WifiManagerCard, { mocks: withConfirm() })
    await vi.advanceTimersByTimeAsync(0)
    const card = wrapper.vm as any

    expect(card.connectedNetwork?.ssid).toBe('Hidden network')
    // The other hidden one is still left out.
    expect(card.sortedNetworks).toHaveLength(1)
    expect(card.isHidden(card.connectedNetwork)).toBe(true)
    wrapper.destroy()
  })

  it('says the channel, speed and frequency in words a row can show', async () => {
    const wrapper = shallowMount(WifiManagerCard, { mocks: withConfirm() })
    const detail = (wrapper.vm as any).detail({ chan: 36, freq: 5180, rate: 540, chanList: '36', freqList: '5180' })
    expect(detail).toBe('channel 36 · 540 Mbps · 5180 MHz')
    wrapper.destroy()
  })
})

describe('WifiManagerCard on a printer with MuonOS #492 (KAN-1799)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    refusedHere.disconnect = false
    wifiScan.mockResolvedValue({ data: [] })
    wifiConnect.mockResolvedValue({ data: {} })
    wifiDisconnect.mockResolvedValue({ status: 200 })
    hotspot.value = false
  })

  it('joins a saved network with /wifi/connect and no password, never /wifi/up', async () => {
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks(false) })
    const card = wrapper.vm as any
    card.knownSsids.add('Workshop')
    card.selectedNetwork = { ssid: 'Workshop', security: 'WPA2' }
    card.password = 'left over from another network'

    await card.promptOrConnect()

    expect(wifiConnect).toHaveBeenCalledWith({ ssid: 'Workshop', password: undefined })
    expect(wifiSwitch).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it('says to do it at the printer, and swaps the button for that note, when disconnect is refused', async () => {
    wifiDisconnect.mockRejectedValueOnce(panelOnly())
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks(false) })
    const card = wrapper.vm as any

    await card.disconnect()
    await wrapper.vm.$nextTick()

    expect(emit).toHaveBeenCalledWith(expect.stringContaining("Do this at the printer's screen"), { type: 'error', timeout: 8000 })
    expect(card.disconnectIsPanelOnly).toBe(true)
    expect(card.disconnectConfirmDialog).toBe(false)
    wrapper.destroy()
  })

  it('says to do it at the printer when /wifi/connect is refused (strict mode)', async () => {
    wifiConnect.mockRejectedValueOnce(panelOnly())
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks(false) })
    const card = wrapper.vm as any
    card.selectedNetwork = { ssid: 'Workshop', security: 'WPA2' }

    await card.connectToSelected()

    expect(emit).toHaveBeenCalledWith(expect.stringContaining("Do this at the printer's screen"), { type: 'error', timeout: 8000 })
    wrapper.destroy()
  })

  it('still reports any other failure of disconnect as before', async () => {
    wifiDisconnect.mockRejectedValueOnce(Object.assign(new Error('boom'), { response: { status: 500, data: { detail: 'nmcli failed' } } }))
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks(false) })

    await (wrapper.vm as any).disconnect()

    expect(emit).toHaveBeenCalledWith('app.wifi.msg.disconnect.error nmcli failed', { type: 'error', timeout: 5000 })
    expect((wrapper.vm as any).disconnectIsPanelOnly).toBe(false)
    wrapper.destroy()
  })
})
