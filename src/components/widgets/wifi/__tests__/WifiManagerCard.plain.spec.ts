import { enableAutoDestroy, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import WifiManagerCard from '../WifiManagerCard.vue'
import { resetNmcliQueue } from '@/services/wifi/nmcli-queue'
import { resetWifiProbe } from '@/services/wifi/saved-probe'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'

// KAN-12698: a Wi-Fi password over a connection that is not encrypted is asked about, not refused. The yes covers one
// send to the printer the question was about, and is never kept.

const PASSWORD = 'example-passphrase'
const wifiConnect = vi.fn()
const basePath = vi.fn()

vi.mock('@/aux_api/useAuxApi', () => ({
  useAuxApi: () => ({
    wifi: {
      wifiScanWifiScanGet: vi.fn(async () => ({ data: [{ ssid: 'Example net', signal: 60, security: 'WPA2', in_use: false }] })),
      wifiSavedWifiSavedGet: vi.fn(async () => ({ data: [] })),
      wifiStatusWifiDeviceStatusGet: vi.fn(async () => ({ data: { state: 'connected' } })),
      wifiConnectWifiConnectPost: wifiConnect,
      wifiCurrentWifiCurrentGet: vi.fn()
    },
    ap: {},
    openapi: vi.fn(),
    basePath
  })
}))
vi.mock('@/aux_api/useHotspotCheck', () => ({ useHotspotCheck: () => ({ onHotspot: { value: false } }) }))

const identity = vi.hoisted(() => vi.fn())
vi.mock('@/services/muon-cloud/identity-check', () => ({
  DIFFERENT_PRINTER_LINE: 'This address now reaches a different printer.',
  verifyLocalIdentity: identity
}))

const emit = vi.fn()
vi.mock('@/eventBus', () => ({ EventBus: { $emit: (...args: unknown[]) => emit(...args) } }))

const mocks = () => ({
  $t: (key: string) => key,
  $store: {
    getters: { 'protection/isLocked': false, 'config/getCurrentInstance': { name: 'Example printer', endpointId: 'aa11' } },
    state: { printer: { printer: { info: {} } } },
    dispatch: vi.fn()
  }
})

const fetched = vi.fn()

enableAutoDestroy(afterEach)

beforeEach(() => {
  vi.clearAllMocks()
  resetWifiProbe()
  resetNmcliQueue()
  printerTransportBinding.remote = false
  vi.stubGlobal('location', new URL('https://control.example.test/'))
  vi.stubGlobal('fetch', fetched)
  fetched.mockImplementation(async () => new Response(JSON.stringify({ result: { status: 'connecting' } })))
  wifiConnect.mockResolvedValue({ data: {} })
  identity.mockResolvedValue({ verdict: 'match' })
  basePath.mockReturnValue('http://192.0.2.10/server/aux')
})

afterEach(() => {
  printerTransportBinding.remote = false
  vi.unstubAllGlobals()
})

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

async function join (security = 'WPA2', password = PASSWORD) {
  const wrapper = shallowMount(WifiManagerCard, { mocks: mocks() })
  await settle()
  const card = wrapper.vm as any
  card.selectedNetwork = { ssid: 'Example net', security }
  card.password = password
  await card.connectToSelected()
  return { wrapper, card }
}

describe('a Wi-Fi password over a connection that is not encrypted', () => {
  it('cannot restore a pending password confirmation after leaving during the identity check', async () => {
    const { card } = await join()
    card.plainAsk = null
    card.password = PASSWORD
    const checking = card.connectToSelected()
    window.dispatchEvent(new Event('pagehide'))
    await checking
    expect(card.plainAsk).toBeNull()
    expect(card.password).toBe('')
  })

  it('asks first and sends nothing', async () => {
    const { card } = await join()
    expect(card.plainAsk).toMatchObject({ blocked: false, url: 'http://192.0.2.10/server/aux/wifi/connect' })
    expect(card.printerLabel).toBe('Example printer')
    expect(fetched).not.toHaveBeenCalled()
    expect(wifiConnect).not.toHaveBeenCalled()
  })

  it('"Send anyway" sends once, with no sign-in and no redirect, to the printer asked about', async () => {
    const { card } = await join()
    await Promise.all([card.sendPlainly(), card.sendPlainly()])
    expect(fetched).toHaveBeenCalledTimes(1)
    const [url, init] = fetched.mock.calls[0]
    expect(url).toBe('http://192.0.2.10/server/aux/wifi/connect')
    expect(url).not.toContain(PASSWORD)
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', targetAddressSpace: 'local' })
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(init.body)).toEqual({ ssid: 'Example net', password: PASSWORD })
    expect(identity).toHaveBeenCalledWith('http://192.0.2.10', ['aa11'])
    expect(identity).toHaveBeenCalledTimes(2)
    expect(wifiConnect).not.toHaveBeenCalled()
    expect(JSON.stringify(emit.mock.calls)).not.toContain(PASSWORD)
  })

  it('a busy printer is not sent the password a second time', async () => {
    fetched.mockImplementation(async () => new Response('{}', { status: 409 }))
    const { card } = await join()
    await card.sendPlainly()
    expect(fetched).toHaveBeenCalledTimes(1)
  })

  it('"Cancel" sends nothing, and the next try asks again', async () => {
    const { card } = await join()
    card.plainAsk = null
    await card.sendPlainly()
    card.password = PASSWORD
    await card.connectToSelected()
    expect(card.plainAsk).not.toBeNull()
    expect(fetched).not.toHaveBeenCalled()
    expect(wifiConnect).not.toHaveBeenCalled()
  })

  it('a yes is not remembered: the join after it asks again', async () => {
    const { card } = await join()
    await card.sendPlainly()
    card.password = PASSWORD
    await card.connectToSelected()
    expect(card.plainAsk).not.toBeNull()
    expect(fetched).toHaveBeenCalledTimes(1)
  })

  it.each(['mismatch', 'refused'])('asks nothing when the address already answers as "%s"', async verdict => {
    identity.mockResolvedValue({ verdict })
    const { card } = await join()
    expect(card.plainAsk).toBeNull()
    expect(fetched).not.toHaveBeenCalled()
    expect(emit.mock.calls[0][0]).toContain('The password was not sent.')
  })

  it('says before the yes that the printer could not be confirmed', async () => {
    identity.mockResolvedValue({ verdict: 'unknown' })
    const { card } = await join()
    expect(card.plainAsk.unconfirmed).toBe(true)
    await card.sendPlainly()
    expect(fetched).toHaveBeenCalledTimes(1)
  })

  it.each(['mismatch', 'unknown'])('sends nothing when it answers as "%s" right before the send', async verdict => {
    const { card } = await join()
    expect(card.plainAsk.unconfirmed).toBe(false)
    identity.mockResolvedValue({ verdict })
    await card.sendPlainly()
    expect(fetched).not.toHaveBeenCalled()
    expect(emit.mock.calls[0][0]).toContain('The password was not sent.')
  })

  it('sends nothing when Control has moved to another printer meanwhile', async () => {
    const { card } = await join()
    basePath.mockReturnValue('http://192.0.2.99/server/aux')
    await card.sendPlainly()
    expect(fetched).not.toHaveBeenCalled()
  })

  it("asks on the printer's own http page too", async () => {
    vi.stubGlobal('location', new URL('http://printer.example.test/'))
    basePath.mockReturnValue('http://printer.example.test/server/aux')
    const { card } = await join()
    expect(card.plainAsk).toMatchObject({ unconfirmed: false })
    expect(wifiConnect).not.toHaveBeenCalled()
  })

  it("stops on the printer's own http page too when another printer answers there", async () => {
    vi.stubGlobal('location', new URL('http://printer.example.test/'))
    basePath.mockReturnValue('http://printer.example.test/server/aux')
    identity.mockResolvedValue({ verdict: 'mismatch' })
    const { card } = await join()
    expect(card.plainAsk).toBeNull()
    expect(fetched).not.toHaveBeenCalled()
  })

  it('a network with no password needs no question', async () => {
    const { card } = await join('', '')
    expect(card.plainAsk).toBeNull()
    expect(wifiConnect).toHaveBeenCalledWith({ ssid: 'Example net', password: undefined })
  })

  it.each([
    ['an encrypted address', 'https://printer.example.test/server/aux', false],
    ['Bluetooth, whatever address is left over', 'http://192.0.2.10/server/aux', true]
  ])('%s: no question', async (_, base, remote) => {
    basePath.mockReturnValue(base)
    printerTransportBinding.remote = remote
    const { card } = await join()
    expect(card.plainAsk).toBeNull()
    expect(wifiConnect).toHaveBeenCalledTimes(1)
  })

  it('Safari from an https page: says it cannot, and there is nothing to send anyway', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15' })
    const { card } = await join()
    expect(card.plainAsk.blocked).toBe(true)
    await card.sendPlainly()
    expect(fetched).not.toHaveBeenCalled()
  })
})
