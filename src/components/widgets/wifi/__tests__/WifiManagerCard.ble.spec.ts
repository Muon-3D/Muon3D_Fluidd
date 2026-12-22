import Vue from 'vue'
import axios from 'axios'
import { enableAutoDestroy, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import WifiManagerCard from '../WifiManagerCard.vue'
import { bindHttpClientToPrinterTransport } from '@/services/managed-session/httpTransportBinding'
import { resetNmcliQueue } from '@/services/wifi/nmcli-queue'
import { resetWifiProbe } from '@/services/wifi/saved-probe'

// KAN-12699: the Wi-Fi card over Bluetooth, through the real Aux client and transport binding, against a stand-in
// Bluetooth transport that carries what muon-link 8c995fef carries: no /wifi/device/status.

vi.mock('@/aux_api/useHotspotCheck', () => ({ useHotspotCheck: () => ({ onHotspot: { value: false } }) }))
vi.mock('@/eventBus', () => ({ EventBus: { $emit: vi.fn() } }))

type Answer = () => Promise<Response>
const json = (body: unknown, status = 200): Answer => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const never: Answer = () => new Promise<Response>(() => {})

const asked: string[] = []
const bodies: unknown[] = []
let scan: Answer
let saved: Answer
const transport = {
  fetch: (path: string, init?: RequestInit) => {
    const route = `${init?.method} ${path.split('?')[0]}`
    asked.push(route)
    if (route === 'GET /muon-link/network/wifi/scan') return path.includes('?') ? json({ error: 'bad_request' }, 400)() : scan()
    if (route === 'GET /muon-link/network/wifi/saved') return saved()
    if (route === 'POST /muon-link/network/wifi/connect') { bodies.push(JSON.parse(String(init?.body))); return json({ status: 'connecting' })() }
    return json({ error: 'not_found' }, 404)()
  },
  openWebSocket: vi.fn(),
  close: vi.fn()
}

const mocks = () => ({
  $t: (key: string) => key,
  $store: { getters: { 'protection/isLocked': false }, state: { printer: { printer: { info: {} } } }, dispatch: vi.fn() }
})

let release: () => void
enableAutoDestroy(afterEach)

beforeEach(() => {
  vi.useFakeTimers()
  resetWifiProbe()
  resetNmcliQueue()
  asked.length = 0
  bodies.length = 0
  saved = json([])
  Vue.$httpClient = axios.create()
  release = bindHttpClientToPrinterTransport(Vue.$httpClient, transport)
})

afterEach(() => {
  release()
  vi.useRealTimers()
})

const open = async () => {
  const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
  await vi.advanceTimersByTimeAsync(10)
  return wrapper
}
const state = (wrapper: ReturnType<typeof shallowMount>) => wrapper.find('[data-tid=wifi-list-state]').text()

describe('the Wi-Fi card over Bluetooth', () => {
  it('lists the networks though muon-link has no device status', async () => {
    scan = json([{ ssid: 'Example net', signal: 60, security: 'WPA2', in_use: false }])
    const wrapper = await open()
    expect(asked).toContain('GET /muon-link/network/wifi/device/status')
    expect(wrapper.find('[data-ssid="Example net"]').exists()).toBe(true)
    expect((wrapper.vm as any).powered).toBeNull()
  })

  it('a scan that never answers ends in a plain state with a retry that works', async () => {
    scan = never
    const wrapper = await open()
    expect(state(wrapper)).toBe('Looking for networks…')
    await vi.advanceTimersByTimeAsync(45_000)
    expect(state(wrapper)).toContain("Couldn't load the list of networks.")
    expect((wrapper.vm as any).fetching).toBe(false)

    scan = json([{ ssid: 'Example net', signal: 60, security: 'WPA2', in_use: false }])
    await wrapper.find('[data-tid=wifi-retry]').trigger('click')
    await vi.advanceTimersByTimeAsync(100)
    expect(wrapper.find('[data-ssid="Example net"]').exists()).toBe(true)
  })

  it.each([
    ['the printer\'s service is down', json({ error: 'aux_unavailable' }, 502)],
    ['muon-link has no such route', json({ error: 'not_found' }, 404)]
  ])('says so when %s', async (_, answer) => {
    scan = answer
    const wrapper = await open()
    expect(state(wrapper)).toContain("Couldn't load the list of networks.")
    expect(wrapper.find('[data-tid=wifi-retry]').exists()).toBe(true)
    expect(wrapper.find('[data-tid=wifi-manual]').exists()).toBe(true)
  })

  it('a poll after a failure leaves "Try again" where it is', async () => {
    scan = json({ error: 'aux_unavailable' }, 502)
    const wrapper = await open()
    const card = wrapper.vm as any
    scan = never
    card.fetchDevices()
    await vi.advanceTimersByTimeAsync(10)
    expect(card.scanState).toBe('failed')
    expect(wrapper.find('[data-tid=wifi-retry]').exists()).toBe(true)
  })

  it('an empty list is "No networks found", not a search that never ends', async () => {
    scan = json([])
    const wrapper = await open()
    expect(state(wrapper)).toContain('No networks found.')
  })

  it('lists the networks while the saved-networks read is lost, and gives that read up', async () => {
    scan = json([{ ssid: 'Example net', signal: 60, security: 'WPA2', in_use: false }])
    saved = never
    const wrapper = await open()
    expect(wrapper.find('[data-ssid="Example net"]').exists()).toBe(true)
    expect((wrapper.vm as any).fetching).toBe(true)
    await vi.advanceTimersByTimeAsync(15_000)
    expect((wrapper.vm as any).fetching).toBe(false)
  })

  it('a name typed by hand joins over Bluetooth, with no encryption question', async () => {
    scan = json({ error: 'aux_unavailable' }, 502)
    const wrapper = await open()
    const card = wrapper.vm as any
    card.openManualDialog()
    card.manualName = '  Typed net '
    card.useTypedName()
    await card.acceptWarning()
    expect(card.showPasswordDialog).toBe(true)
    card.password = 'example-passphrase'
    const done = card.connectWithPassword()
    await vi.advanceTimersByTimeAsync(100)
    await done
    expect(card.plainAsk).toBeNull()
    // With no list to find it in, it may be hidden.
    expect(bodies).toEqual([{ ssid: 'Typed net', password: 'example-passphrase', hidden: true }])
  })

  it('a typed name the scan did not list is joined as a hidden network', async () => {
    scan = json([{ ssid: 'Example net', signal: 60, security: 'WPA2', in_use: false }])
    const wrapper = await open()
    const card = wrapper.vm as any
    card.manualName = 'Quiet net'
    card.useTypedName()
    card.password = 'example-passphrase'
    const done = card.connectToSelected()
    await vi.advanceTimersByTimeAsync(100)
    await done
    expect(bodies).toEqual([{ ssid: 'Quiet net', password: 'example-passphrase', hidden: true }])
  })

  it('refuses a name no network can have', async () => {
    scan = json([])
    const card = (await open()).vm as any
    card.manualName = 'x'.repeat(33)
    card.useTypedName()
    expect(card.manualError).toBeTruthy()
    expect(card.showWarningDialog).toBe(false)
  })
})
