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
    if (route === 'POST /muon-link/network/wifi/disconnect') return json({ status: 'disconnected' })()
    if (route === 'POST /muon-link/network/wifi/connect') { bodies.push(JSON.parse(String(init?.body))); return json({ status: 'connecting' })() }
    return json({ error: 'not_found' }, 404)()
  },
  openWebSocket: vi.fn(),
  close: vi.fn()
}

/** The printer's own report of its addresses, as the page last read it. */
let network: Record<string, unknown> | undefined
const mocks = () => ({
  $t: (key: string) => key,
  $store: { getters: { 'protection/isLocked': false, 'server/getSystemInfo': network && { network } }, state: { printer: { printer: { info: {} } } }, dispatch: vi.fn() }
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
  network = undefined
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

  // KAN-12957: "Not connected" was said of a printer that was on the office Wi-Fi, before anything had been read.
  describe('which network the printer is on', () => {
    const net = (ssid: string, in_use = false) => ({ ssid, signal: 60, security: 'WPA2', in_use })
    const pill = (w: ReturnType<typeof shallowMount>) => (w.vm as any).pillText as string
    const onNow = (w: ReturnType<typeof shallowMount>) => w.find('[data-tid=wifi-connected]').text()

    it('says the network at once, while the scan is still running', async () => {
      scan = never
      saved = json([{ name: 'Office net', uuid: '1', device: 'wlan0' }, { name: 'Home net', uuid: '2', device: null }])
      const wrapper = await open()
      expect(pill(wrapper)).toBe('Online')
      expect(wrapper.find('[data-tid=wifi-connected-name]').text()).toBe('Office net')
      expect(state(wrapper)).toBe('Looking for networks…')
    })

    it('says it is checking until the printer has answered, and never "not connected" for an answer that did not come', async () => {
      scan = never
      saved = never
      const wrapper = await open()
      expect(pill(wrapper)).toBe('Checking')
      expect(onNow(wrapper)).toBe('Checking which network the printer is on…')
      await vi.advanceTimersByTimeAsync(46_000)
      expect(pill(wrapper)).toBe('Not known')
      expect(onNow(wrapper)).toContain("Couldn't read which network the printer is on")
      expect(wrapper.text()).not.toMatch(/not connected|not on a wi-fi/i)
    })

    it('says it is on none when the printer says so', async () => {
      scan = json([net('Example net')])
      saved = json([{ name: 'Home net', uuid: '2', device: null }])
      const wrapper = await open()
      expect(pill(wrapper)).toBe('Not connected')
      expect(onNow(wrapper)).toContain('Not on a Wi-Fi network. Pick one from the list')
    })

    // MuonOS leaves one network out of both lists. The printer is on it all the same.
    it('never says "not connected" of a printer with a Wi-Fi address, whatever its lists say', async () => {
      network = { wlan0: { ip_addresses: [{ family: 'ipv4', address: '192.0.2.7' }] } }
      scan = json([net('Phone hotspot')])
      saved = json([{ name: 'Home net', uuid: '2', device: null }])
      const wrapper = await open()
      await vi.advanceTimersByTimeAsync(12_000)
      expect(pill(wrapper)).toBe('Online')
      expect(wrapper.find('[data-tid=wifi-connected-name]').text()).toBe('Connected to Wi-Fi')
      expect(wrapper.find('[data-tid=wifi-unnamed]').text()).toContain("doesn't share this network's name")
      expect(wrapper.text()).not.toMatch(/not connected|not on a wi-fi/i)
      expect(wrapper.find('[data-tid=wifi-disconnect]').exists()).toBe(false)
    })

    it('does not say that a name is kept back before the printer has listed its networks', async () => {
      network = { wlan0: { ip_addresses: [{ family: 'ipv4', address: '192.0.2.7' }] } }
      scan = never
      saved = never
      const wrapper = await open()
      expect(wrapper.find('[data-tid=wifi-connected-name]').text()).toBe('Connected to Wi-Fi')
      expect(wrapper.find('[data-tid=wifi-unnamed]').exists()).toBe(false)
      // Nor when that read is lost.
      await vi.advanceTimersByTimeAsync(46_000)
      expect(wrapper.find('[data-tid=wifi-unnamed]').exists()).toBe(false)
    })

    it('an address the printer had on the network this page took it off does not keep it "connected"', async () => {
      network = { wlan0: { ip_addresses: [{ family: 'ipv4', address: '192.0.2.7' }] } }
      scan = json([net('Office net', true), net('Guest net')])
      saved = json([{ name: 'Office net', uuid: '1', device: 'wlan0' }])
      const wrapper = await open()
      scan = json([net('Office net'), net('Guest net')])
      saved = json([{ name: 'Office net', uuid: '1', device: null }])
      const leaving = (wrapper.vm as any).disconnect()
      await vi.advanceTimersByTimeAsync(100)
      await leaving
      expect(asked).toContain('POST /muon-link/network/wifi/disconnect')
      expect(pill(wrapper)).toBe('Not connected')
    })

    it('a search somebody asks for lists what it found and nothing older', async () => {
      const rows = (w: ReturnType<typeof shallowMount>) => w.findAll('[data-ssid]').wrappers.map(x => x.attributes('data-ssid')).sort()
      const search = async (w: ReturnType<typeof shallowMount>) => { await w.find('[data-tid=wifi-search-again]').trigger('click'); await vi.advanceTimersByTimeAsync(100) }
      scan = json([net('First')])
      const wrapper = await open()
      scan = json([net('Second')])
      await vi.advanceTimersByTimeAsync(12_000)
      expect(rows(wrapper)).toEqual(['First', 'Second'])
      scan = json([net('Third')])
      await search(wrapper)
      expect(rows(wrapper)).toEqual(['Third'])
      scan = json([net('Fourth')])
      await search(wrapper)
      expect(rows(wrapper)).toEqual(['Fourth'])
    })

    it('a scan that heard only one network does not take the printer off its own, and is looked at once more', async () => {
      scan = json([net('Phone hotspot')])
      saved = json([{ name: 'Office net', uuid: '1', device: 'wlan0' }])
      const wrapper = await open()
      expect(wrapper.find('[data-tid=wifi-connected-name]').text()).toBe('Office net')
      scan = json([net('Office net', true), net('Guest net')])
      await vi.advanceTimersByTimeAsync(12_000)
      const rows = wrapper.findAll('[data-ssid]').wrappers.map(w => w.attributes('data-ssid')).sort()
      expect(rows).toEqual(['Guest net', 'Phone hotspot'])
      expect(wrapper.find('[data-tid=wifi-connected-name]').text()).toBe('Office net')
      const scans = asked.filter(a => a.endsWith('/wifi/scan')).length
      await vi.advanceTimersByTimeAsync(120_000)
      expect(asked.filter(a => a.endsWith('/wifi/scan'))).toHaveLength(scans)
    })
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
