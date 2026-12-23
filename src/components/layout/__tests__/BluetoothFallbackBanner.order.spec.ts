/**
 * Today's order of ways for the automatic move (KAN-12771), pinned before it moves to the one plan in step 2. The real
 * banner and the real opener; only the leaves are stood in for, and each notes that it was tried, with its limit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import BluetoothFallbackBanner, { AUTO_DROP_GRACE_MS, AUTO_SETTLE_MS } from '../BluetoothFallbackBanner.vue'
import { cloudState } from '@/services/muon-cloud/state'
import { activateCloudPrinter } from '@/services/muon-cloud/activate'
import { stopUsingBluetoothFor, wantsBluetoothFor } from '@/services/muon-ble/link'
import { chooseRouteMode, noteRelayLost, noteUserOpen } from '@/services/muon-cloud/route-choice'
import { clearRelayChoice } from '@/services/secure-origin/hosted'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import { EID, fakePrinter } from '@/services/muon-ble/__tests__/fakes'

vi.mock('@/services/secure-origin/hosted', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/secure-origin/hosted')>(),
  mayTrySecureName: () => true
}))

const inPlace = vi.hoisted(() => vi.fn())
const probe = vi.hoisted(() => vi.fn())
vi.mock('@/services/muon-cloud/connect-in-place', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-cloud/connect-in-place')>(),
  connectInPlace: inPlace,
  probeSecureApi: probe
}))

vi.mock('@/services/muon-cloud/activate', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-cloud/activate')>(),
  activateCloudPrinter: vi.fn()
}))

vi.mock('@/services/muon-cloud/discovery', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-cloud/discovery')>(),
  discoverPrinters: vi.fn(async () => {})
}))

const NAME = 'abc.muonlan.net'
const tried: string[] = []
const given = { named: false, relay: false }

const store = { state: { socket: { open: false, apiConnected: false }, config: { apiUrl: '' }, printer: { printer: {} } }, getters: {}, dispatch: () => Promise.resolve() }

const printer = (o: { name?: boolean, online?: boolean, nearby?: boolean }) => ({
  key: 'k',
  name: 'Newt',
  saved: [],
  cloud: { id: EID, name: 'Newt', online: o.online ?? true, ...(o.name === false ? {} : { secure_name: NAME }) },
  ...(o.nearby ? { nearby: { deviceId: 'ble-1', endpointId: EID, device: fakePrinter().device, display: 'Newt' } } : {})
})

let wrapper: ReturnType<typeof mount> | null = null

function look (e: ReturnType<typeof printer>) {
  wrapper = mount(BluetoothFallbackBanner, { mocks: { $store: store, $filters: { prettyCase: (s: string) => s } } })
  const vm = wrapper.vm as any
  vm.entryFor = () => e
  vm.run = async (_key: string, work: () => Promise<boolean>) => {
    try { return await work() } catch { return false }
  }
  return vm
}

const after = (ms: number) => vi.advanceTimersByTimeAsync(ms)

/** The ways tried by the first move. */
async function firstMove (e: ReturnType<typeof printer>) {
  look(e)
  await after(AUTO_SETTLE_MS + 2000)
  return tried
}

beforeEach(() => {
  vi.useFakeTimers()
  tried.length = 0
  Object.assign(given, { named: false, relay: false })
  cloudState.activePrinterId = EID
  inPlace.mockImplementation(async (o: { name: string | null, headStart?: boolean }) => {
    tried.push(`secure-name ${o.name}${o.headStart ? ' head-start' : ''}`)
    return given.named ? { ok: true } : { ok: false, why: 'unreachable' }
  })
  probe.mockImplementation(async (_name: string, limit: number) => {
    tried.push(`ask ${limit}`)
    return given.named ? 'reached' : 'late'
  })
  vi.mocked(activateCloudPrinter).mockImplementation(async () => {
    if (wantsBluetoothFor(EID)) {
      tried.push('bluetooth')
      return
    }
    tried.push('muon3d')
    if (!given.relay) throw new Error('no relay')
  })
})

afterEach(() => {
  wrapper?.destroy()
  wrapper = null
  vi.useRealTimers()
  inPlace.mockReset()
  probe.mockReset()
  stopUsingBluetoothFor(EID)
  clearRelayChoice(EID)
  chooseRouteMode(EID, 'auto')
  cloudState.activePrinterId = null
  store.state.socket.open = false
  store.state.config.apiUrl = ''
})

describe('the automatic move with no session', () => {
  it('waits for the settle time before it tries anything', async () => {
    given.named = true
    look(printer({}))
    await after(AUTO_SETTLE_MS - 1000)
    expect(tried).toEqual([])
    await after(3000)
    expect(tried).toEqual([`secure-name ${NAME}`])
  })

  it('opens the secure name and nothing else when it answers', async () => {
    given.named = true
    given.relay = true
    expect(await firstMove(printer({ nearby: true }))).toEqual([`secure-name ${NAME}`])
  })

  it('goes from the secure name to Muon3D', async () => {
    given.relay = true
    expect(await firstMove(printer({ nearby: true }))).toEqual([`secure-name ${NAME}`, 'muon3d'])
  })

  it('goes on to Bluetooth when Muon3D fails too', async () => {
    expect(await firstMove(printer({ nearby: true }))).toEqual([`secure-name ${NAME}`, 'muon3d', 'bluetooth'])
  })

  it('goes from the secure name to Bluetooth for a printer listed offline', async () => {
    expect(await firstMove(printer({ online: false, nearby: true }))).toEqual([`secure-name ${NAME}`, 'bluetooth'])
  })

  it('stops at the secure name with no other way', async () => {
    expect(await firstMove(printer({ online: false }))).toEqual([`secure-name ${NAME}`])
  })

  it('starts at Muon3D with no secure name, and that move takes no other way', async () => {
    expect(await firstMove(printer({ name: false, nearby: true }))).toEqual(['muon3d'])
  })

  it('starts at Bluetooth with no secure name and the printer listed offline', async () => {
    expect(await firstMove(printer({ name: false, online: false, nearby: true }))).toEqual(['bluetooth'])
  })

  it('tries nothing with no secure name, not online and not heard', async () => {
    expect(await firstMove(printer({ name: false, online: false }))).toEqual([])
  })

  it.each(['lan', 'cloud', 'ble'] as const)('tries nothing while %s is held', async mode => {
    chooseRouteMode(EID, mode)
    expect(await firstMove(printer({ nearby: true }))).toEqual([])
  })
})

describe('the automatic move off a working Muon3D session', () => {
  beforeEach(() => {
    store.state.socket.open = true
    store.state.config.apiUrl = MANAGED_API_URL
    noteUserOpen(EID)
  })

  it('asks the secure name twice with the short limit, then opens it', async () => {
    given.named = true
    expect(await firstMove(printer({}))).toEqual(['ask 2000', 'ask 2000', `secure-name ${NAME}`])
  })

  it('stays where it is after one slow answer', async () => {
    expect(await firstMove(printer({ nearby: true }))).toEqual(['ask 2000'])
  })
})

describe('the automatic move after a session on this network drops', () => {
  it('holds for the grace time before it takes another way', async () => {
    given.relay = true
    store.state.socket.open = true
    store.state.config.apiUrl = `https://${NAME}`
    noteUserOpen(EID)
    look(printer({ name: false }))
    await after(2000)
    store.state.socket.open = false
    await after(AUTO_DROP_GRACE_MS - 2000)
    expect(tried).toEqual([])
    await after(5000)
    expect(tried).toEqual(['muon3d'])
  })
})

// Last: what it notes about the relay stays for the rest of the file.
describe('the automatic move just after the relay was lost', () => {
  it('passes over Muon3D for Bluetooth', async () => {
    noteRelayLost(EID)
    expect(await firstMove(printer({ name: false, nearby: true }))).toEqual(['bluetooth'])
  })
})
