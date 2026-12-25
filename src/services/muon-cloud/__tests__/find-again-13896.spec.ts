/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-13896: the search for a printer whose numeric address went silent runs with nobody pressing. Here with the real
 * activate.ts, which a stand-in would hide.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import type { InstanceConfig } from '@/store/config/types'

const init = vi.hoisted(() => ({ appInit: vi.fn() }))
vi.mock('@/init', () => init)
const stop = vi.hoisted(() => ({ running: false }))
vi.mock('@/services/control/stop-running', async original => ({
  ...await original<object>(),
  stopRunning: () => stop.running
}))
const store = vi.hoisted(() => ({
  default: {
    state: { config: { hostConfig: {}, apiUrl: '', instances: [] as unknown[] } },
    getters: {},
    dispatch: vi.fn()
  }
}))
vi.mock('@/store', () => store)
/** The service's nearby list. */
const service = vi.hoisted(() => ({ printers: [] as unknown[] }))
vi.mock('../api', () => ({ cloudApi: { nearby: async () => ({ printers: service.printers }) } }))
vi.mock('../centralLogin', () => ({ sessionUnknown: () => false }))
vi.mock('../iroh', () => ({ managedEndpointFactory: vi.fn() }))
vi.mock('../state', () => ({
  cloudState: { account: null, printers: [], status: {} },
  printerName: vi.fn(),
  requestAccess: vi.fn(),
  setActiveCloudPrinter: vi.fn()
}))
vi.mock('@/services/managed-transport', () => ({ createPrinterTransportForSelection: vi.fn() }))
vi.mock('@/services/managed-session/httpTransportBinding', () => ({ bindHttpClientToPrinterTransport: vi.fn() }))

const { activateLocalPrinter, activationState } = await import('../activate')
const { stillTheSamePrinter } = await import('../direct-address')
const { localSession } = await import('../local-session')
const { allowPlain, forgetPlainMemory } = await import('../plain-choice')
const { realWtDeps, wtTargetById } = await import('../wt-route')

const ID = 'cd13'.repeat(16)
const OTHER = 'ee12'.repeat(16)
const NAME = 'muon-ferret-80ed.local'
const IP = '192.168.2.3'
const OTHER_IP = '192.168.2.9'

const entry = (host: string, endpointId: string): InstanceConfig =>
  ({ name: 'Ferret', apiUrl: `http://${host}`, socketUrl: `ws://${host}/websocket`, active: true, endpointId })
const open: InstanceConfig = { ...entry(IP, ID), mdnsHost: NAME }

const socket = { close: vi.fn(), connect: vi.fn(), releaseTransportSocket: vi.fn() }
let asked: string[] = []
let clock = Date.now()

/** The numeric address is silent. The name says who it is; `reach` is whether the page can then open it. */
function network (o: { name?: boolean, reach?: boolean, other?: Promise<void> } = {}) {
  asked = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const { hostname, pathname } = new URL(url)
    asked.push(`${hostname}${pathname}`)
    if (hostname === OTHER_IP) await o.other
    const id = hostname === NAME && o.name !== false ? ID : hostname === OTHER_IP ? OTHER : null
    if (!id || (pathname === '/server/info' && o.reach === false)) throw new TypeError('Failed to fetch')
    return { ok: pathname === '/server/muon/identity', status: 200, json: async () => ({ result: { endpoint_id: id } }) } as unknown as Response
  }))
}

const dropped = () => stillTheSamePrinter(`ws://${IP}/websocket`, ID, 'Ferret')
const settle = () => new Promise(resolve => setTimeout(resolve, 80))
const askedName = () => asked.filter(a => a === `${NAME}/server/muon/identity`).length

beforeEach(() => {
  vi.clearAllMocks()
  // Past the gap between two searches.
  vi.spyOn(Date, 'now').mockReturnValue(clock += 60_000)
  vi.stubGlobal('navigator', {
    ...navigator,
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36',
    permissions: { query: vi.fn(async () => ({ state: 'granted' })) }
  })
  ;(Vue as unknown as { $socket: unknown }).$socket = socket
  init.appInit.mockResolvedValue({ apiConfig: { apiUrl: `http://${NAME}`, socketUrl: `ws://${NAME}/websocket` }, apiConnected: true, apiAuthenticated: true })
  forgetPlainMemory()
  sessionStorage.clear()
  localStorage.clear()
  allowPlain(ID)
  allowPlain(OTHER)
  stop.running = false
  service.printers = []
  activationState.error = null
  activationState.switching = null
  store.default.state.config.apiUrl = open.apiUrl
  store.default.state.config.instances = [open]
  localSession.instance = { ...open }
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the search after a drop', () => {
  it('opens the printer by its name when nothing else is under way', async () => {
    network()
    await dropped()
    await vi.waitFor(() => expect(socket.connect).toHaveBeenCalledWith(`ws://${NAME}/websocket`))
    expect(activationState.error).toBeNull()
  })

  it('does not replace a person\'s open that is in flight', async () => {
    let answer = () => {}
    network({ other: new Promise<void>(resolve => { answer = resolve }) })
    const pressed = activateLocalPrinter(entry(OTHER_IP, OTHER))
    await settle()
    await dropped()
    await settle()
    answer()
    await expect(pressed).resolves.toBe(true)
    expect(init.appInit).toHaveBeenCalledOnce()
  })

  it('a name that then cannot be reached keeps the open printer, and says nothing', async () => {
    network({ reach: false })
    await dropped()
    await vi.waitFor(() => expect(asked).toContain(`${NAME}/server/info`))
    await settle()
    expect(localSession.instance).toMatchObject({ apiUrl: open.apiUrl, endpointId: ID })
    expect(activationState.error).toBeNull()
    expect(init.appInit).not.toHaveBeenCalled()
  })

  it('dials no secure way, though the printer has one', async () => {
    vi.stubGlobal('WebTransport', class {})
    vi.spyOn(realWtDeps, 'available').mockResolvedValue(true)
    const dial = vi.spyOn(realWtDeps, 'dial').mockRejectedValue(new Error('not there'))
    service.printers = [{ printer_id: ID, name: 'Ferret', model: 'M1', linked: true, local_addrs: [IP], wt: { port: 4433, cert_hashes: [`${'A'.repeat(43)}=`] } }]
    network()
    await dropped()
    await vi.waitFor(() => expect(socket.connect).toHaveBeenCalled())
    expect(wtTargetById(ID)).not.toBeNull()
    expect(dial).not.toHaveBeenCalled()
  })

  it.each([
    ['does not load', false],
    ['refuses this page', true]
  ])('a printer that then %s is said so: the one that was open had to be let go of', async (_what, localRefusal) => {
    network()
    init.appInit.mockResolvedValue({ apiConfig: { apiUrl: `http://${NAME}`, socketUrl: `ws://${NAME}/websocket` }, apiConnected: false, apiAuthenticated: false, localRefusal })
    await dropped()
    await vi.waitFor(() => expect(activationState.error).toBe('Could not connect to Ferret.'))
  })

  it('does not start while a stop is running', async () => {
    network()
    stop.running = true
    await dropped()
    await settle()
    expect(askedName()).toBe(0)
  })

  it('does not start again within 10 s', async () => {
    network({ name: false })
    await dropped()
    await settle()
    await dropped()
    await settle()
    expect(askedName()).toBe(1)
  })
})
