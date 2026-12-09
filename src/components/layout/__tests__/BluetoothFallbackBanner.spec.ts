import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount as vueMount } from '@vue/test-utils'
import BluetoothFallbackBanner from '../BluetoothFallbackBanner.vue'
import { cloudState } from '@/services/muon-cloud/state'
import { bluetoothDropped, noteBluetoothDropped, noteBluetoothFellBack, stopUsingBluetoothFor, useBluetoothFor } from '@/services/muon-ble/link'
import { autoRetryDelay, chooseRouteMode, noteUserOpen, routeMode } from '@/services/muon-cloud/route-choice'
import { clearRelayChoice, relayChosen } from '@/services/secure-origin/hosted'
import { EID, fakePrinter } from '@/services/muon-ble/__tests__/fakes'

const hosted = vi.hoisted(() => ({ on: false }))
vi.mock('@/services/secure-origin/hosted', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/secure-origin/hosted')>(),
  mayTrySecureName: () => hosted.on
}))

vi.mock('@/services/muon-cloud/activate', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-cloud/activate')>(),
  activateCloudPrinter: vi.fn(async () => {})
}))

const OTHER = '9b1e44a0'.repeat(8)

const store = { state: { socket: { open: false }, config: { apiUrl: '' }, printer: { printer: {} } }, getters: new Proxy({}, { get: () => undefined }), dispatch: () => Promise.resolve() }
type Options = Parameters<typeof vueMount>[1]
const mount = (c: typeof BluetoothFallbackBanner, options: Options = {}) =>
  vueMount(c, { ...options, mocks: { $store: store, $filters: { prettyCase: (s: string) => s } } })

const ON_ACCOUNT = { id: EID, name: 'Walnut', model: 'M1', version: '1.0.0', linked_at: 1, last_seen: 1, online: true, online_since: 1, role: 'operator' } as unknown as (typeof cloudState.printers)[number]

afterEach(() => {
  cloudState.printers.splice(0)
  cloudState.account = null
  chooseRouteMode(EID, 'auto')
  stopUsingBluetoothFor(EID)
  cloudState.activePrinterId = null
})

describe('the Bluetooth fallback banner (KAN-1396)', () => {
  it('says plainly that Muon3D carries the session when Bluetooth did not connect', () => {
    cloudState.activePrinterId = EID
    useBluetoothFor(EID, fakePrinter().device)
    noteBluetoothFellBack(EID, 'The Bluetooth handshake timed out')
    const text = mount(BluetoothFallbackBanner, { stubs: { RouterLink: true } }).text()
    expect(text).toContain("Bluetooth didn't connect, using Muon3D instead")
    expect(text).toContain('The Bluetooth handshake timed out')
  })

  it('shows nothing when Bluetooth did connect, or for another printer', async () => {
    cloudState.activePrinterId = EID
    expect(mount(BluetoothFallbackBanner).text()).toBe('')
    useBluetoothFor(EID, fakePrinter().device)
    noteBluetoothFellBack(EID, 'x')
    cloudState.activePrinterId = 'other'
    expect(mount(BluetoothFallbackBanner).text()).toBe('')
  })

  it('says the chosen Bluetooth route dropped, and offers no silent switch (KAN-1913)', () => {
    cloudState.activePrinterId = EID
    useBluetoothFor(EID, fakePrinter().device)
    noteBluetoothDropped(EID, 'The Bluetooth link dropped.')
    const text = mount(BluetoothFallbackBanner, { stubs: { RouterLink: true } }).text()
    expect(text).toContain('Bluetooth dropped')
    expect(text).toContain('Choose how to connect')
    expect(text).not.toContain('using Muon3D instead')
  })

  it('offers no cloud for a printer that is not on the account, and keeps Try Bluetooth again (KAN-3592)', () => {
    cloudState.activePrinterId = EID
    useBluetoothFor(EID, fakePrinter().device)
    noteBluetoothDropped(EID, 'The Bluetooth link dropped.')
    const w = mount(BluetoothFallbackBanner)
    expect(w.find('[data-tid="bluetooth-dropped-cloud"]').exists()).toBe(false)
    expect(w.find('[data-tid="bluetooth-dropped-ble"]').text()).toBe('Try Bluetooth again')
  })

  it('offers the cloud and another try, and the local network only when it is reachable (KAN-2080)', () => {
    cloudState.account = { id: 'a', email: 'a@b.c', name: 'A', created_at: 1 }
    cloudState.printers.push(ON_ACCOUNT)
    // A chosen Bluetooth route: the sheet is for it (auto mode would move on to the cloud by itself).
    chooseRouteMode(EID, 'ble')
    cloudState.activePrinterId = EID
    useBluetoothFor(EID, fakePrinter().device)
    noteBluetoothDropped(EID, 'Nothing came over Bluetooth for 15 seconds.')
    const w = mount(BluetoothFallbackBanner)
    expect(w.find('[data-tid="bluetooth-dropped-cloud"]').text()).toBe('Connect via cloud')
    expect(w.find('[data-tid="bluetooth-dropped-ble"]').text()).toBe('Try Bluetooth again')
    expect(w.find('[data-tid="bluetooth-dropped-lan"]').exists()).toBe(false)
    expect(w.text()).toContain('Nothing came over Bluetooth for 15 seconds.')
  })

  it('keeps the sheet when the printer is no longer the open one, so a failed try never dead-ends', () => {
    useBluetoothFor(EID, fakePrinter().device)
    noteBluetoothDropped(EID, 'The Bluetooth link dropped.')
    cloudState.activePrinterId = null
    const w = mount(BluetoothFallbackBanner)
    expect(w.text()).toContain('Bluetooth dropped')
    expect(w.find('[data-tid="bluetooth-dropped-ble"]').exists()).toBe(true)
  })
  it('keeps looking after a printer in auto mode when its dead session cleared the open printer (KAN-1913)', () => {
    const w = mount(BluetoothFallbackBanner)
    const vm = w.vm as any
    vm.entryFor = () => ({ cloud: { id: EID, online: true } })
    cloudState.activePrinterId = EID
    expect(vm.autoId).toBe(EID)
    vm.autoTick()
    // The relay went away; the failed reopen cleared the open printer.
    cloudState.activePrinterId = null
    expect(vm.autoId).toBe(EID)
    // A printer chosen explicitly is never taken over, and another open printer ends the watch.
    chooseRouteMode(EID, 'cloud')
    expect(vm.autoId).toBeNull()
    chooseRouteMode(EID, 'auto')
    chooseRouteMode('other', 'ble')
    cloudState.activePrinterId = 'other'
    vm.autoTick()
    cloudState.activePrinterId = null
    expect(vm.autoId).toBeNull()
  })

  it('retries a dropped route by itself only for the open printer, never one the person left (#370 review)', () => {
    const vm = mount(BluetoothFallbackBanner).vm as any
    useBluetoothFor(EID, fakePrinter().device)
    noteBluetoothDropped(EID, 'The Bluetooth link dropped.')
    // Another printer is open: the dropped one is not dialled, and does not replace the open one.
    cloudState.activePrinterId = OTHER
    expect(vm.mayAutoRetry(EID)).toBe(false)
    // It is the open printer: it may be retried.
    cloudState.activePrinterId = EID
    expect(vm.mayAutoRetry(EID)).toBe(true)
  })

  it('forgets the dropped routes of other printers when the person opens a different printer', async () => {
    const w = mount(BluetoothFallbackBanner)
    useBluetoothFor(EID, fakePrinter().device)
    noteBluetoothDropped(EID, 'The Bluetooth link dropped.')
    cloudState.activePrinterId = null
    noteUserOpen(OTHER)
    await w.vm.$nextTick()
    expect(bluetoothDropped(EID)).toBeNull()
    expect(w.text()).not.toContain('Bluetooth dropped')
  })

  it('backs off automatic retries: 30 s, then longer after each failure, reset by a success', () => {
    expect(autoRetryDelay(1)).toBe(30_000)
    expect(autoRetryDelay(2)).toBe(60_000)
    expect(autoRetryDelay(3)).toBe(120_000)
    expect(autoRetryDelay(99)).toBe(600_000)
    const vm = mount(BluetoothFallbackBanner).vm as any
    cloudState.activePrinterId = EID
    const t0 = Date.now()
    vm.noteAutoRetry(EID, true)
    expect(vm.mayAutoRetry(EID, t0 + 29_000)).toBe(false)
    expect(vm.mayAutoRetry(EID, t0 + 31_000)).toBe(true)
    vm.noteAutoRetry(EID, true)
    expect(vm.mayAutoRetry(EID, t0 + 31_000)).toBe(false)
    expect(vm.mayAutoRetry(EID, t0 + 61_000)).toBe(true)
    vm.noteAutoRetry(EID, false)
    expect(vm.mayAutoRetry(EID, t0)).toBe(true)
  })

  it('an auto move to the relay records no held choice and keeps no relay choice (#370 review)', async () => {
    const vm = mount(BluetoothFallbackBanner).vm as any
    const e = { key: 'k', name: 'M1', cloud: { id: EID, online: true } }
    vm.run = (_key: string, work: () => Promise<boolean>) => work()
    clearRelayChoice(EID)
    chooseRouteMode(EID, 'auto')
    await vm.openAuto(e, 'relay')
    expect(routeMode(EID)).toBe('auto')
    expect(relayChosen(EID)).toBe(false)
    // The person's own choice still is held.
    await vm.connectCloud(e, 'relay')
    expect(routeMode(EID)).toBe('cloud')
    expect(relayChosen(EID)).toBe(true)
    clearRelayChoice(EID)
    chooseRouteMode(EID, 'auto')
  })
})

// KAN-9446: a dropped network made auto mode probe on every tick.
describe('auto mode probing while the network is gone (KAN-9446)', () => {
  const setup = () => {
    const vm = mount(BluetoothFallbackBanner).vm as any
    const connectLocal = vi.fn(() => Promise.resolve(false))
    vm.entryFor = () => ({ cloud: { id: EID, online: true } })
    vm.availability = () => ({ lan: true, cloud: false, ble: false })
    vm.connectLocal = connectLocal
    cloudState.activePrinterId = EID
    // Settled: the move has been wanted for long enough.
    const tick = () => {
      vm.pendingMove = { to: 'lan', since: 0 }
      vm.autoTick()
    }
    return { vm, connectLocal, tick }
  }

  it('makes one connect probe per backoff step, not one per tick', async () => {
    const { connectLocal, tick } = setup()
    tick()
    await Promise.resolve()
    tick()
    tick()
    expect(connectLocal).toHaveBeenCalledTimes(1)
  })

  it('waits out the doubled step after a failure', async () => {
    const { vm, connectLocal, tick } = setup()
    tick()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(vm.moveFailures[EID]).toBe(1)
    expect(vm.moveNotBefore[EID]).toBeGreaterThan(Date.now() + 25_000)
    tick()
    expect(connectLocal).toHaveBeenCalledTimes(1)
  })

  it('pauses entirely while the browser is offline, and starts again from the first step when it is back', async () => {
    const { vm, connectLocal, tick } = setup()
    window.dispatchEvent(new Event('offline'))
    tick()
    expect(connectLocal).not.toHaveBeenCalled()
    tick()
    await Promise.resolve()
    expect(connectLocal).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('online'))
    expect(vm.moveFailures).toEqual({})
    expect(vm.moveNotBefore).toEqual({})
    tick()
    expect(connectLocal).toHaveBeenCalledTimes(1)
  })

  it('resets the backoff when the network returns, even mid-wait', async () => {
    const { vm, connectLocal, tick } = setup()
    tick()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(vm.moveFailures[EID]).toBe(1)
    window.dispatchEvent(new Event('online'))
    tick()
    expect(connectLocal).toHaveBeenCalledTimes(2)
  })
})

// KAN-9451: on the hosted page, auto's "move to LAN" from a live Muon3D session re-opened Muon3D every few seconds.
describe('auto mode never re-opens the route a live session is already on (KAN-9451)', () => {
  const live = (hostedPage: boolean) => {
    hosted.on = hostedPage
    store.state.socket.open = true
    cloudState.activePrinterId = EID
    const vm = mount(BluetoothFallbackBanner).vm as any
    const connectLocal = vi.fn(() => Promise.resolve(true))
    const connectCloud = vi.fn(() => Promise.resolve(true))
    vm.entryFor = () => ({ cloud: { id: EID, online: true } })
    vm.availability = () => ({ lan: true, cloud: true, ble: false })
    vm.connectLocal = connectLocal
    vm.connectCloud = connectCloud
    return { vm, connectLocal, connectCloud }
  }
  const tenSeconds = async (vm: any) => {
    for (let i = 0; i < 10; i++) {
      vm.pendingMove = vm.pendingMove ? { ...vm.pendingMove, since: 0 } : null
      vm.autoTick()
      vm.pendingMove = vm.pendingMove ? { ...vm.pendingMove, since: 0 } : null
      await Promise.resolve()
      await Promise.resolve()
    }
  }
  afterEach(() => {
    hosted.on = false
    store.state.socket.open = false
  })

  it('a live Muon3D session on the hosted page, with the LAN in sight, is left alone', async () => {
    const { vm, connectLocal, connectCloud } = live(true)
    expect(vm.currentRoute(EID)).toBe('cloud')
    await tenSeconds(vm)
    expect(connectLocal).not.toHaveBeenCalled()
    expect(connectCloud).not.toHaveBeenCalled()
  })

  it('a live local session (no account session) reads as lan and is left alone', async () => {
    cloudState.activePrinterId = null
    store.state.socket.open = true
    const vm = mount(BluetoothFallbackBanner).vm as any
    expect(vm.currentRoute(EID)).toBe('lan')
    expect(vm.autoMoveTarget ?? null).toBeNull()
  })

  it('on a page that can dial the LAN, auto still moves a Muon3D session to the LAN exactly once', async () => {
    const { vm, connectLocal } = live(false)
    await tenSeconds(vm)
    expect(connectLocal).toHaveBeenCalledTimes(1)
  })
})
