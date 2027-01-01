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
const openapi = vi.fn()
const basePath = vi.fn(() => 'https://printer-a/server/aux')

vi.mock('@/aux_api/useAuxApi', () => ({
  useAuxApi: () => ({
    wifi: {
      wifiScanWifiScanGet: wifiScan,
      wifiSavedWifiSavedGet: wifiSaved,
      getDetailsWifiShowGet: wifiDetails,
      wifiConnectWifiConnectPost: wifiConnect,
      wifiCurrentWifiCurrentGet: wifiCurrent
    },
    ap: { wifiStatusWifiApDeviceStatusGet: vi.fn() },
    openapi,
    basePath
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
  openapi.mockResolvedValue({ data: { paths: { '/wifi/scan': {} } } })
  basePath.mockReturnValue('https://printer-a/server/aux')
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
  const routeMissing = () => {
    wifiSaved.mockRejectedValue(status(404, { detail: 'Not Found' }))
    wifiDetails.mockRejectedValue(status(404, { detail: 'Not Found' }))
  }

  it('lists the networks, none saved, and stops asking once the printer\'s openapi.json has no /wifi/show', async () => {
    routeMissing()
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(10000) // 3 polls

    const card = wrapper.vm as any
    expect(card.sortedNetworks.map((n: any) => n.ssid)).toEqual(['Workshop', 'Guest'])
    expect(card.knownSsids.size).toBe(0)
    expect(wifiDetails).toHaveBeenCalledTimes(1)
    expect(openapi).toHaveBeenCalledTimes(1)
    expect(wifiProbe.showUnsupported).toBe(true)
    expect(emit).not.toHaveBeenCalled()
    expect(wrapper.find('[data-tid=wifi-networks]').exists()).toBe(true)
  })

  it('a bare 404 from a gateway is not the printer lacking the route: each SSID is still asked', async () => {
    routeMissing()
    openapi.mockResolvedValue({ data: { paths: { '/wifi/show': {}, '/wifi/scan': {} } } })
    shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    expect(wifiDetails).toHaveBeenCalledTimes(2)
    expect(wifiProbe.showUnsupported).toBe(false)
  })

  it('nor is a bare 404 when openapi.json can\'t be read', async () => {
    routeMissing()
    openapi.mockRejectedValue(status(502))
    shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    expect(wifiDetails).toHaveBeenCalledTimes(2)
    expect(wifiProbe.showUnsupported).toBe(false)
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
    expect(openapi).not.toHaveBeenCalled()
    expect(wifiProbe.showUnsupported).toBe(false)
  })

  it('is forgotten for another printer', async () => {
    routeMissing()
    const first = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    expect(wifiProbe.showUnsupported).toBe(true)
    first.destroy()

    printerTransportBinding.remote = true
    wifiSaved.mockResolvedValue({ data: [{ name: 'Guest', uuid: 'u2', device: 'wlan0' }] })
    const second = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    expect(wifiProbe.showUnsupported).toBe(false)
    expect(wifiProbe.savedUnsupported).toBe(false)
    expect([...(second.vm as any).knownSsids]).toEqual(['Guest'])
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
    expect(wrapper.text()).toContain('app.wifi.key_for')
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

  it('forgets the password once the request is built', async () => {
    wifiConnect.mockReturnValue(new Promise(() => {}))
    const { card } = await open()
    card.password = 'correct horse'
    card.connectWithPassword()
    expect(card.password).toBe('')
    await vi.advanceTimersByTimeAsync(0)
    expect(wifiConnect).toHaveBeenCalledWith({ ssid: 'Guest', password: 'correct horse' })
  })

  it('refuses a key no WPA network takes, before sending it', async () => {
    const { card } = await open()
    card.password = 'short'
    await card.connectWithPassword()
    expect(wifiConnect).not.toHaveBeenCalled()
    expect(card.passwordError).toBe('app.wifi.join.invalid_password')
  })
})

describe('one Wi-Fi call at a time (KAN-7498)', () => {
  const BUSY_TEXT = 'at most 4 Wi-Fi operations may be in flight at once'
  const setup = async () => {
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    const card = wrapper.vm as any
    card.selectedNetwork = { ssid: 'Guest', security: 'WPA2', in_use: false }
    card.password = 'correct horse'
    return { card }
  }

  it('a join waits for the scan in flight, and does not race it', async () => {
    const { card } = await setup()
    let finishScan!: (v: unknown) => void
    wifiScan.mockReturnValueOnce(new Promise(resolve => { finishScan = resolve }))
    card.fetchDevices() // the Scan button
    wifiConnect.mockResolvedValue({ data: { status: 'connecting', ssid: 'Guest' } })
    const done = card.connectToSelected()
    await vi.advanceTimersByTimeAsync(0)
    expect(wifiConnect).not.toHaveBeenCalled()

    finishScan({ data: NETWORKS })
    await done
    expect(wifiConnect).toHaveBeenCalledTimes(1)
    expect(emit).toHaveBeenCalledWith('app.wifi.msg.connect.success Guest', { type: 'success', timeout: 2000 })
  })

  it('a join answered 409 is asked again quietly, then joins', async () => {
    const { card } = await setup()
    wifiConnect.mockRejectedValueOnce(busy()).mockResolvedValue({ data: { status: 'connecting', ssid: 'Guest' } })
    const done = card.connectToSelected()
    await vi.advanceTimersByTimeAsync(1000)
    await done
    expect(wifiConnect).toHaveBeenCalledTimes(2)
    expect(emit).toHaveBeenCalledTimes(1)
    expect(emit).toHaveBeenCalledWith('app.wifi.msg.connect.success Guest', { type: 'success', timeout: 2000 })
  })

  it('a join still busy after every wait says so in words, never the raw 409 text', async () => {
    const { card } = await setup()
    wifiConnect.mockRejectedValue(busy())
    const done = card.connectToSelected()
    await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000 + 8000)
    await done
    expect(emit).toHaveBeenCalledWith('app.wifi.msg.connect.error app.wifi.msg.busy', { type: 'error', timeout: 5000 })
    expect(JSON.stringify(emit.mock.calls)).not.toContain(BUSY_TEXT)
  })

  it('disconnect and forget answered 409 never show the raw text either', async () => {
    const { card } = await setup()
    const disconnect = vi.fn().mockRejectedValue(busy())
    const forget = vi.fn().mockRejectedValue(busy())
    card.auxApi = { ...card.auxApi, wifi: { ...card.auxApi.wifi, wifiDisconnectWifiDisconnectPost: disconnect, wifiForgetWifiForgetDelete: forget } }
    const d = card.disconnect()
    await vi.advanceTimersByTimeAsync(15000)
    await d
    const f = card.forget(NETWORKS[0])
    await vi.advanceTimersByTimeAsync(15000)
    await f
    expect(disconnect).toHaveBeenCalledTimes(5)
    expect(forget).toHaveBeenCalledTimes(5)
    expect(JSON.stringify(emit.mock.calls)).not.toContain(BUSY_TEXT)
  })

  it('no rescan starts while the join POST is in flight', async () => {
    const { card } = await setup()
    let answer!: (v: unknown) => void
    wifiConnect.mockReturnValue(new Promise(resolve => { answer = resolve }))
    const done = card.connectToSelected()
    await vi.advanceTimersByTimeAsync(0)
    const scans = wifiScan.mock.calls.length
    await vi.advanceTimersByTimeAsync(30000) // six poll ticks
    card.fetchDevices() // and the Scan button
    expect(wifiScan.mock.calls.length).toBe(scans)

    answer({ data: { status: 'connecting', ssid: 'Guest' } })
    await done
    expect(wifiScan.mock.calls.length).toBe(scans + 1) // the refresh after the join
    await vi.advanceTimersByTimeAsync(5000)
    expect(wifiScan.mock.calls.length).toBe(scans + 2) // the poll is back
  })
})

describe('a queue per printer, dropped with the card (KAN-7498)', () => {
  it("a destroyed card's queued join is dropped: never sent, nothing said", async () => {
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    const card = wrapper.vm as any
    wifiScan.mockReturnValueOnce(new Promise(() => {})) // a scan that hangs
    card.fetchDevices()
    card.selectedNetwork = { ssid: 'Guest', security: 'WPA2', in_use: false }
    card.password = 'correct horse'
    const done = card.connectToSelected()
    await vi.advanceTimersByTimeAsync(0)

    wrapper.destroy()
    await done
    await vi.advanceTimersByTimeAsync(100000)
    expect(wifiConnect).not.toHaveBeenCalled()
    expect(emit).not.toHaveBeenCalled()
  })

  it("another printer's card is not held behind this printer's hung call", async () => {
    wifiScan.mockReturnValueOnce(new Promise(() => {}))
    shallowMount(WifiManagerCard, { mocks: mocks() }) // printer A: its scan hangs
    await vi.advanceTimersByTimeAsync(0)
    expect(wifiScan).toHaveBeenCalledTimes(1)

    printerTransportBinding.remote = true
    const b = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    expect(wifiScan).toHaveBeenCalledTimes(2)
    expect((b.vm as any).sortedNetworks.map((n: any) => n.ssid)).toEqual(['Workshop', 'Guest'])
  })

  it('moving to another route drops the calls queued for the last one', async () => {
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    const card = wrapper.vm as any
    wifiScan.mockReturnValueOnce(new Promise(() => {}))
    card.fetchDevices()
    const forget = vi.fn().mockResolvedValue({})
    card.auxApi = { ...card.auxApi, wifi: { ...card.auxApi.wifi, wifiForgetWifiForgetDelete: forget } }
    const done = card.forget(NETWORKS[0])
    await vi.advanceTimersByTimeAsync(0)

    printerTransportBinding.remote = true
    await wrapper.vm.$nextTick()
    await done
    expect(forget).not.toHaveBeenCalled()
    expect(emit).not.toHaveBeenCalled()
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
    return { wrapper, card, done }
  }
  const connectError = () => expect(emit).not.toHaveBeenCalledWith(expect.stringContaining('app.wifi.msg.connect.error'), expect.anything())

  it('reports success when the printer answers on the new network', async () => {
    wifiConnect.mockRejectedValue(dropped())
    wifiCurrent.mockRejectedValueOnce(dropped()).mockResolvedValue({ data: { ssid: 'Guest', in_use: true } })
    const { card, done } = await join()
    await vi.advanceTimersByTimeAsync(6000)
    await done

    expect(emit).toHaveBeenCalledWith('app.wifi.msg.connect.success Guest', { type: 'success', timeout: 2000 })
    expect(card.joinCheck).toBeNull()
    connectError()
  })

  it('the old network, or none, before the deadline is still joining: nothing is said to have failed', async () => {
    wifiConnect.mockRejectedValue(dropped())
    wifiCurrent.mockResolvedValueOnce({ data: null }).mockResolvedValue({ data: { ssid: 'Workshop', in_use: true } })
    const { wrapper, card } = await join()
    await vi.advanceTimersByTimeAsync(45000)

    expect(card.joinCheck).toEqual({ ssid: 'Guest', previous: 'Workshop', phase: 'checking' })
    expect(wrapper.find('[data-tid=wifi-join-check]').attributes('data-phase')).toBe('checking')
    expect(wrapper.find('[data-tid=wifi-join-check-text]').text()).toBe('app.wifi.join.checking')
    expect(emit).not.toHaveBeenCalled()
  })

  it('pauses the 5 s rescan while it checks', async () => {
    wifiConnect.mockRejectedValue(dropped())
    wifiCurrent.mockRejectedValue(dropped())
    const { wrapper } = await join()
    const scans = wifiScan.mock.calls.length
    await vi.advanceTimersByTimeAsync(60000)
    expect(wifiScan.mock.calls.length).toBe(scans)
    ;(wrapper.vm as any).fetchDevices() // the Scan button too
    expect(wifiScan.mock.calls.length).toBe(scans)
  })

  it('says it did not join only when the printer answers on another network after the deadline', async () => {
    wifiConnect.mockRejectedValue(dropped())
    wifiCurrent.mockResolvedValue({ data: { ssid: 'Workshop', in_use: true } })
    const { card, done } = await join()
    await vi.advanceTimersByTimeAsync(80000)
    await done

    expect(emit).toHaveBeenCalledWith('app.wifi.msg.connect.not_joined', { type: 'error', timeout: 8000 })
    expect(card.joinCheck).toBeNull()
  })

  it('on no network after the deadline: did not join, and on none', async () => {
    wifiConnect.mockRejectedValue(dropped())
    wifiCurrent.mockResolvedValue({ data: null })
    const { done } = await join()
    await vi.advanceTimersByTimeAsync(80000)
    await done
    expect(emit).toHaveBeenCalledWith('app.wifi.msg.connect.not_joined_offline', { type: 'error', timeout: 8000 })
  })

  it('out of reach after the deadline: a warning that contact was lost, with steps to reconnect', async () => {
    wifiConnect.mockRejectedValue(status(504))
    wifiCurrent.mockRejectedValue(dropped())
    const { wrapper, card, done } = await join()
    wifiScan.mockRejectedValue(dropped()) // out of reach for the scan too
    await vi.advanceTimersByTimeAsync(80000)
    await done

    expect(card.joinCheck).toEqual({ ssid: 'Guest', previous: 'Workshop', phase: 'lost' })
    expect(wrapper.find('[data-tid=wifi-join-check-text]').text()).toBe('app.wifi.join.lost')
    expect(wrapper.findAll('[data-tid=wifi-join-steps] li').wrappers.map(w => w.text())).toEqual([
      'app.wifi.join.step_join', 'app.wifi.join.step_previous', 'app.wifi.join.step_other'
    ])
    expect(emit).not.toHaveBeenCalled()
  })

  it('with no previous network, says it goes back to its own hotspot', async () => {
    wifiScan.mockResolvedValue({ data: NETWORKS.map(n => ({ ...n, in_use: false })) })
    wifiConnect.mockRejectedValue(dropped())
    wifiCurrent.mockRejectedValue(dropped())
    const { wrapper, card, done } = await join()
    wifiScan.mockRejectedValue(dropped())
    await vi.advanceTimersByTimeAsync(80000)
    await done

    expect(card.joinCheck).toEqual({ ssid: 'Guest', previous: null, phase: 'lost' })
    expect(wrapper.find('[data-tid=wifi-join-check-text]').text()).toBe('app.wifi.join.lost_no_previous')
  })

  it('keeps the "lost" note mounted when it appears, even though scans still answer (KAN-556)', async () => {
    wifiConnect.mockRejectedValue(dropped())
    wifiCurrent.mockRejectedValue(dropped())
    const { wrapper, card, done } = await join()
    for (let i = 0; i < 90 && (card.joinCheck?.phase ?? 'checking') === 'checking'; i++) await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(0)
    await done
    expect(card.joinCheck?.phase).toBe('lost')
    expect(wrapper.find('[data-tid=wifi-join-check]').exists()).toBe(true)
  })

  it('a later scan that reaches the printer on the new network settles it', async () => {
    wifiConnect.mockRejectedValue(dropped())
    wifiCurrent.mockRejectedValue(dropped())
    const { card, done } = await join()
    wifiScan.mockRejectedValue(dropped())
    await vi.advanceTimersByTimeAsync(80000)
    await done
    expect(card.joinCheck?.phase).not.toBe('checking')
    expect(wifiCurrent.mock.calls.length).toBeLessThan(30)

    wifiScan.mockResolvedValue({ data: [{ ...NETWORKS[0], in_use: false }, { ...NETWORKS[1], in_use: true }] })
    await card.fetchDevices()
    expect(card.joinCheck).toBeNull()
    expect(emit).toHaveBeenCalledWith('app.wifi.msg.connect.success Guest', { type: 'success', timeout: 2000 })
  })

  it('a later scan that finds it on the old network says it did not join', async () => {
    wifiConnect.mockRejectedValue(dropped())
    wifiCurrent.mockRejectedValue(dropped())
    const { card, done } = await join()
    wifiScan.mockRejectedValue(dropped())
    await vi.advanceTimersByTimeAsync(80000)
    await done

    wifiScan.mockResolvedValue({ data: NETWORKS })
    await card.fetchDevices()
    expect(card.joinCheck).toBeNull()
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

describe('a cancelled secured join never reaches the next open join (review of 579)', () => {
  const open = async () => {
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    const card = wrapper.vm as any
    card.selectedNetwork = { ssid: 'Guest', security: 'WPA2', in_use: false }
    card.showPasswordDialog = true
    await wrapper.vm.$nextTick()
    return { wrapper, card }
  }

  it('keeps the Wi-Fi key outside account autofill', async () => {
    const { wrapper } = await open()
    const field = wrapper.get('[data-tid=wifi-key]')
    expect(field.attributes('label')).toBe('Wi-Fi key')
    expect(field.attributes('aria-label')).toBe('Wi-Fi key, hidden')
    expect(field.attributes('autocomplete')).toBe('off')
    expect(field.attributes('name')).toBeUndefined()
    expect(field.element.closest('form')).toBeNull()
  })

  it('Cancel, Esc and a click outside all set showPasswordDialog false: the password and the error are gone', async () => {
    const { wrapper, card } = await open()
    card.password = 'correct horse'
    card.passwordError = 'bad'
    await wrapper.find('[data-tid=wifi-password-cancel]').trigger('click')
    await wrapper.vm.$nextTick()
    expect(card.showPasswordDialog).toBe(false)
    expect(card.password).toBe('')
    expect(card.passwordError).toBeNull()

    card.showPasswordDialog = true // reopened: Esc or an outside click is v-model going false
    await wrapper.vm.$nextTick()
    card.password = 'correct horse 2'
    card.passwordError = 'bad'
    card.showPasswordDialog = false
    await wrapper.vm.$nextTick()
    expect(card.password).toBe('')
    expect(card.passwordError).toBeNull()
  })

  it('an open network sends no password, even if one is still in the field', async () => {
    wifiConnect.mockResolvedValue({ data: { status: 'connecting', ssid: 'Cafe' } })
    const { card } = await open()
    card.showPasswordDialog = false
    card.selectedNetwork = { ssid: 'Cafe', security: '', in_use: false }
    card.password = 'leaked from the last one'
    await card.connectToSelected()
    expect(wifiConnect).toHaveBeenCalledWith({ ssid: 'Cafe', password: undefined })
  })
})

describe('a join POST already sent, answered after the card is gone (review of 579)', () => {
  const sent = async () => {
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    const card = wrapper.vm as any
    card.selectedNetwork = { ssid: 'Guest', security: 'WPA2', in_use: false }
    card.password = 'correct horse'
    let answer!: (v: unknown) => void
    let fail!: (e: unknown) => void
    wifiConnect.mockReturnValue(new Promise((resolve, reject) => { answer = resolve; fail = reject }))
    const done = card.connectToSelected()
    await vi.advanceTimersByTimeAsync(0)
    expect(wifiConnect).toHaveBeenCalledTimes(1)
    return { wrapper, card, done, answer, fail }
  }

  it('says nothing and starts no polling after the answer', async () => {
    const { wrapper, done, answer } = await sent()
    wrapper.destroy()
    const scans = wifiScan.mock.calls.length
    answer({ data: { status: 'connecting', ssid: 'Guest' } })
    await done
    await vi.advanceTimersByTimeAsync(30000)
    expect(emit).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    expect(wifiScan.mock.calls.length).toBe(scans)
  })

  it('nor does a failure, or a dropped link, after it', async () => {
    const { wrapper, done, fail } = await sent()
    wrapper.destroy()
    fail(dropped())
    await done
    await vi.advanceTimersByTimeAsync(100000)
    expect(emit).not.toHaveBeenCalled()
    expect(wifiCurrent).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('an answer that arrives after a move to another printer is ignored too', async () => {
    const { wrapper, done, answer } = await sent()
    printerTransportBinding.remote = true
    await wrapper.vm.$nextTick()
    await vi.advanceTimersByTimeAsync(0)
    answer({ data: { status: 'connecting', ssid: 'Guest' } })
    await done
    expect(emit).not.toHaveBeenCalledWith('app.wifi.msg.connect.success Guest', expect.anything())
  })

  // KAN-556: the printer is told apart by its Aux base URL or its cloud printer, not by the settings
  // endpoint, so a move that keeps the same settings endpoint still counts as another printer.
  it('leaves "joining" and scans the new printer when the printer changes under the join (KAN-7726)', async () => {
    const { wrapper, card, answer, done } = await sent()
    expect(card.joining).toBe(true)
    const scans = wifiScan.mock.calls.length
    printerTransportBinding.remote = true
    await wrapper.vm.$nextTick()
    await vi.advanceTimersByTimeAsync(0)
    expect(card.joining).toBe(false)
    expect(wifiScan.mock.calls.length).toBeGreaterThan(scans)
    answer({ data: { status: 'connecting', ssid: 'Guest' } })
    await done
  })

  it('a join answered after the printer changed shows no toast and starts no check (KAN-7728)', async () => {
    const { wrapper, card, answer, done } = await sent()
    printerTransportBinding.remote = true
    await wrapper.vm.$nextTick()
    await vi.advanceTimersByTimeAsync(0)
    emit.mockClear()
    answer({ data: { status: 'connecting', ssid: 'Guest' } })
    await done
    await vi.advanceTimersByTimeAsync(2000)
    expect(emit).not.toHaveBeenCalled()
    expect(card.joinCheck).toBeNull()
    expect(wifiCurrent).not.toHaveBeenCalled()
  })
})

describe('the 75 s window and the requests under it (review of 579)', () => {
  const join = async () => {
    const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
    await vi.advanceTimersByTimeAsync(0)
    const card = wrapper.vm as any
    card.selectedNetwork = { ssid: 'Guest', security: 'WPA2', in_use: false }
    card.password = 'correct horse'
    return { card }
  }

  it('starts when the POST is sent, not when it was queued behind a slow scan', async () => {
    const { card } = await join()
    let finishScan!: (v: unknown) => void
    wifiScan.mockReturnValueOnce(new Promise(resolve => { finishScan = resolve }))
    card.fetchDevices()
    wifiConnect.mockRejectedValue(dropped())
    wifiCurrent.mockResolvedValue({ data: { ssid: 'Workshop', in_use: true } })
    const done = card.connectToSelected()
    await vi.advanceTimersByTimeAsync(60000) // the join waits a minute for the scan
    expect(wifiConnect).not.toHaveBeenCalled()
    finishScan({ data: NETWORKS })
    await vi.advanceTimersByTimeAsync(20000) // 80 s after it was asked for, 20 s after it was sent
    expect(emit).not.toHaveBeenCalled()
    expect(card.joinCheck?.phase).toBe('checking')

    await vi.advanceTimersByTimeAsync(60000)
    await done
    expect(emit).toHaveBeenCalledWith('app.wifi.msg.connect.not_joined', { type: 'error', timeout: 8000 })
  })

  it('starts again with each 409 retry', async () => {
    const { card } = await join()
    wifiConnect.mockRejectedValueOnce(busy()).mockRejectedValueOnce(busy()).mockRejectedValueOnce(busy()).mockRejectedValueOnce(busy()).mockRejectedValue(dropped())
    wifiCurrent.mockResolvedValue({ data: { ssid: 'Workshop', in_use: true } })
    const done = card.connectToSelected()
    await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000 + 8000) // the fifth ask is the one that drops
    await vi.advanceTimersByTimeAsync(70000) // 85 s from the first ask, 70 s from the last
    expect(emit).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(10000)
    await done
    expect(emit).toHaveBeenCalledWith('app.wifi.msg.connect.not_joined', { type: 'error', timeout: 8000 })
  })

  it('a join POST nobody answers is a dropped link after its limit, and is then checked', async () => {
    const { card } = await join()
    wifiConnect.mockReturnValue(new Promise(() => {}))
    wifiCurrent.mockResolvedValue({ data: { ssid: 'Guest', in_use: true } })
    const done = card.connectToSelected()
    await vi.advanceTimersByTimeAsync(64000)
    expect(card.joinCheck).toBeNull()
    await vi.advanceTimersByTimeAsync(10000)
    await done
    expect(emit).toHaveBeenCalledWith('app.wifi.msg.connect.success Guest', { type: 'success', timeout: 2000 })
  })

  it('a /wifi/current probe nobody answers does not leave the card on "checking"', async () => {
    const { card } = await join()
    wifiConnect.mockRejectedValue(dropped())
    wifiCurrent.mockReturnValue(new Promise(() => {}))
    const done = card.connectToSelected()
    await vi.advanceTimersByTimeAsync(150000)
    await done
    expect(card.joinCheck?.phase).not.toBe('checking')
    expect(wifiCurrent.mock.calls.length).toBeLessThan(30)
  })
})
