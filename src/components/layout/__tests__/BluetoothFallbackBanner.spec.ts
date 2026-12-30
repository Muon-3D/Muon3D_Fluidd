import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import { enableAutoDestroy, mount as vueMount } from '@vue/test-utils'
import BluetoothFallbackBanner, { AUTO_DROP_GRACE_MS, AUTO_MOVE_PROVEN_MS } from '../BluetoothFallbackBanner.vue'
import { cloudState } from '@/services/muon-cloud/state'
import * as discovery from '@/services/muon-cloud/discovery'
import { bluetoothDropped, noteBluetoothDropped, noteBluetoothFellBack, stopUsingBluetoothFor, useBluetoothFor } from '@/services/muon-ble/link'
import { autoRetry, autoRetryDelay, chooseRouteMode, noteUserOpen, relayLostAt, routeMode, beginOpen, endOpen, openUnderWay } from '@/services/muon-cloud/route-choice'
import { clearRelayChoice, relayChosen } from '@/services/secure-origin/hosted'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import { noteOpenStarted } from '@/services/printer-pages/generation'
import { EID, fakePrinter } from '@/services/muon-ble/__tests__/fakes'
import { awaitPrinter, awaitPrinterOver, hostPower, printerAwaited } from '@/services/system/restart'
import { nothingAnswers } from '../../../../tests/unit/nothing-answers'

// Nothing on a network answers here unless a test says so (KAN-13965).
nothingAnswers()

const hosted = vi.hoisted(() => ({ on: false }))
vi.mock('@/services/secure-origin/hosted', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/secure-origin/hosted')>(),
  mayTrySecureName: () => hosted.on
}))

const inPlace = vi.hoisted(() => vi.fn())
/** What the secure name does when asked: a working session is left only for two quick answers (KAN-9748). */
const probe = vi.hoisted(() => vi.fn(async () => 'reached'))
vi.mock('@/services/muon-cloud/connect-in-place', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-cloud/connect-in-place')>(),
  connectInPlace: inPlace,
  probeSecureApi: probe
}))

vi.mock('@/services/muon-cloud/activate', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-cloud/activate')>(),
  activateCloudPrinter: vi.fn(async () => {})
}))

const OTHER = '9b1e44a0'.repeat(8)

const auth = { on: false }
const store = { state: { socket: { open: false, apiConnected: false }, config: { apiUrl: '' }, printer: { printer: {} } }, getters: new Proxy({}, { get: (_t, key) => key === 'auth/getAuthenticated' ? auth.on : undefined }), dispatch: () => Promise.resolve() }
type Options = Parameters<typeof vueMount>[1]
const mount = (c: typeof BluetoothFallbackBanner, options: Options = {}) =>
  vueMount(c, { ...options, mocks: { $store: store, $filters: { prettyCase: (s: string) => s } } })

const ON_ACCOUNT = { id: EID, name: 'Walnut', model: 'M1', version: '1.0.0', linked_at: 1, last_seen: 1, online: true, online_since: 1, role: 'operator' } as unknown as (typeof cloudState.printers)[number]

// The upgrade and cancellation scenarios below exercise the Chromium path (KAN-14567).
beforeEach(() => {
  vi.useFakeTimers()
  Object.defineProperty(navigator, 'userAgentData', { configurable: true, value: { brands: [{ brand: 'Chromium' }] } })
})

afterEach(() => {
  vi.useRealTimers()
  Reflect.deleteProperty(navigator, 'userAgentData')
  cloudState.printers.splice(0)
  cloudState.account = null
  chooseRouteMode(EID, 'auto')
  stopUsingBluetoothFor(EID)
  cloudState.activePrinterId = null
})

// Each mount starts a one-second interval. Destroy it before restoring the clock
// so a previous banner cannot publish a loss or countdown for the next test.
enableAutoDestroy(afterEach)

describe('the Bluetooth fallback banner (KAN-1396)', () => {
  it('KAN-14566: only the test clock ticks the banner and teardown retires it', async ({ onTestFinished }) => {
    const { vm } = mount(BluetoothFallbackBanner)
    const destroyed = vi.fn()
    vm.$once('hook:destroyed', destroyed)
    onTestFinished(() => { expect(destroyed).toHaveBeenCalledTimes(1) })

    const tick = vi.spyOn(vm as any, 'autoTick')
    await vi.advanceTimersByTimeAsync(1000)
    expect(tick).toHaveBeenCalledTimes(1)
  })

  it('says plainly that Muon3D carries the session when Bluetooth did not connect', () => {
    cloudState.activePrinterId = EID
    useBluetoothFor(EID, fakePrinter().device)
    noteBluetoothFellBack(EID, 'The Bluetooth handshake timed out')
    const text = mount(BluetoothFallbackBanner, { stubs: { RouterLink: true } }).text()
    expect(text).toContain("Bluetooth didn't connect, using the cloud instead")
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
    expect(text).not.toContain('using the cloud instead')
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
      vm.pendingMove = { id: EID, to: 'lan', since: 0 }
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
    await vi.advanceTimersByTimeAsync(0)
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
    await vi.advanceTimersByTimeAsync(0)
    expect(vm.moveFailures[EID]).toBe(1)
    window.dispatchEvent(new Event('online'))
    tick()
    expect(connectLocal).toHaveBeenCalledTimes(2)
  })
})

// KAN-9451: the loop Jack saw on control.muon3d.com: "Could not connect to Newt" every few seconds, then recovery.
// openLocalPrinter writes that line, so the loop re-opened the same LAN route. Run on the real 1 s timer, 10+ s of fake time.
describe('auto mode never re-opens the route a live session is already on (KAN-9451)', () => {
  const LAN_URL = 'https://abc.muonlan.net'
  const entry = { key: 'k', name: 'Newt', cloud: { id: EID, online: true } }

  const setup = (o: { hostedPage: boolean, apiUrl: string, active: string | null, open: boolean, lan?: boolean, cloud?: boolean }) => {
    hosted.on = o.hostedPage
    store.state.socket.open = o.open
    store.state.config.apiUrl = o.apiUrl
    cloudState.activePrinterId = o.active
    const vm = mount(BluetoothFallbackBanner).vm as any
    vm.entryFor = () => entry
    vm.availability = () => ({ lan: o.lan ?? true, cloud: o.cloud ?? false, ble: false })
    vm.localRouteFor = () => ({ kind: 'secure', name: 'abc.muonlan.net' })
    const connectCloud = vi.fn(() => Promise.resolve(true))
    vm.connectCloud = connectCloud
    return { vm, connectCloud }
  }
  const seconds = async (n: number) => {
    for (let i = 0; i < n; i++) await vi.advanceTimersByTimeAsync(1000)
  }
  afterEach(() => {
    hosted.on = false
    store.state.socket.open = false
    store.state.config.apiUrl = ''
    store.state.socket.apiConnected = false
    auth.on = false
    inPlace.mockReset()
    probe.mockClear()
    probe.mockResolvedValue('reached')
  })

  it('an in-place LAN session whose socket blips for 5 s while it reconnects itself is never re-activated', async () => {
    const { vm, connectCloud } = setup({ hostedPage: true, apiUrl: LAN_URL, active: null, open: true })
    // An in-place session has no active account printer: auto mode looks after the printer it last saw.
    vm.autoSeen = EID
    noteUserOpen(EID)
    const connectLocal = vi.spyOn(vm, 'connectLocal')
    await seconds(4)
    store.state.socket.open = false
    await seconds(5)
    store.state.socket.open = true
    await seconds(8)
    expect(connectLocal).not.toHaveBeenCalled()
    expect(inPlace).not.toHaveBeenCalled()
    expect(connectCloud).not.toHaveBeenCalled()
  })

  it('publishes the remaining LAN grace for this printer and clears it on recovery', async () => {
    const { vm } = setup({ hostedPage: true, apiUrl: LAN_URL, active: EID, open: true, cloud: true })
    vm.availability = () => ({ lan: false, cloud: true, ble: true })
    await seconds(2)
    store.state.socket.open = false
    await seconds(12)
    expect(autoRetry.current).toEqual({ id: EID, route: 'lan', secondsLeft: 3, fallback: ['cloud', 'ble'] })
    await seconds(1)
    expect(autoRetry.current?.secondsLeft).toBe(2)
    store.state.socket.open = true
    await seconds(1)
    expect(autoRetry.current).toBeNull()
  })

  for (const delay of [15, 24]) {
    it(`counts down to the actual cloud dial after LAN loss (${delay}s including backoff)`, async () => {
      const { vm, connectCloud } = setup({ hostedPage: true, apiUrl: LAN_URL, active: EID, open: true, lan: false, cloud: true })
      await seconds(2)
      store.state.socket.open = false
      if (delay > 15) vm.moveNotBefore[EID] = Date.now() + delay * 1000
      for (let left = delay - 1; left > 0; left--) {
        await seconds(1)
        expect(autoRetry.current).toMatchObject({ route: 'lan', secondsLeft: left, fallback: ['cloud'] })
        expect(connectCloud).not.toHaveBeenCalled()
      }
      await seconds(1)
      expect(connectCloud).toHaveBeenCalledTimes(1)
      expect(autoRetry.current).toBeNull()
    })
  }

  it('keeps Cloud available across the socket gap of a deliberate LAN upgrade', async () => {
    const { vm } = setup({ hostedPage: true, apiUrl: MANAGED_API_URL, active: EID, open: true, lan: false, cloud: true })
    await seconds(1)
    const previous = relayLostAt(EID)
    vm.openingRoute = 'lan'
    store.state.socket.open = false
    await seconds(1)
    expect(relayLostAt(EID)).toBe(previous)
  })

  it('waits for a late fallback to settle even when grace expires first', async () => {
    const { vm, connectCloud } = setup({ hostedPage: true, apiUrl: LAN_URL, active: EID, open: true, lan: false })
    await seconds(1)
    store.state.socket.open = false
    await seconds(13)
    vm.availability = () => ({ lan: false, cloud: true, ble: false })
    await seconds(2)
    expect(autoRetry.current?.secondsLeft).toBe(2)
    expect(connectCloud).not.toHaveBeenCalled()
    await seconds(2)
    expect(connectCloud).toHaveBeenCalledTimes(1)
  })

  it('counts the shorter settle period when a better route is ready', async () => {
    const { vm } = setup({ hostedPage: true, apiUrl: MANAGED_API_URL, active: EID, open: true, lan: false, cloud: true })
    await seconds(2)
    store.state.socket.open = false
    vm.availability = () => ({ lan: true, cloud: false, ble: false })
    await seconds(1)
    expect(autoRetry.current).toMatchObject({ route: 'cloud', secondsLeft: 3, fallback: ['lan'] })
    await seconds(1)
    expect(autoRetry.current?.secondsLeft).toBe(2)
  })

  it('a stale activePrinterId with a live LAN socket still reads as lan, and nothing is re-activated', async () => {
    const { vm, connectCloud } = setup({ hostedPage: true, apiUrl: LAN_URL, active: EID, open: true, cloud: true })
    const connectLocal = vi.spyOn(vm, 'connectLocal')
    expect(vm.currentRoute(EID)).toBe('lan')
    await seconds(12)
    expect(connectLocal).not.toHaveBeenCalled()
    expect(inPlace).not.toHaveBeenCalled()
    expect(connectCloud).not.toHaveBeenCalled()
  })

  it('a live local session (no account session) reads as lan and is left alone', async () => {
    const { vm, connectCloud } = setup({ hostedPage: false, apiUrl: 'http://192.168.1.20', active: null, open: true })
    const connectLocal = vi.spyOn(vm, 'connectLocal')
    expect(vm.currentRoute(EID)).toBe('lan')
    await seconds(12)
    expect(connectLocal).not.toHaveBeenCalled()
    expect(connectCloud).not.toHaveBeenCalled()
  })

  // KAN-14835: neither a service flag nor another printer's failure permits a check.
  it('KAN-14835: wait for this relay and this name, then stay on the relay throughout DNS expiry', async () => {
    const { cloudApi } = await import('@/services/muon-cloud/api')
    const { noteNameTry, forgetTries } = await import('@/services/muon-cloud/secure-tries')
    const name = 'abcdefghijklmnopqrst.muonlan.net'
    const send = vi.spyOn(cloudApi, 'addressCheck').mockResolvedValue({ result: 'asked' })
    const { vm } = setup({ hostedPage: true, apiUrl: MANAGED_API_URL, active: EID, open: true, cloud: true })
    vm.localRouteFor = () => ({ kind: 'secure', name })
    cloudState.printers.push({ ...ON_ACCOUNT, secure_name: name })
    cloudState.account = { id: 'a' } as never
    try {
      noteNameTry(EID, Promise.resolve('unreachable'), name)
      await seconds(1)
      expect(send).not.toHaveBeenCalled()
      Object.assign(store.state.socket, { ready: true })
      noteNameTry(EID, Promise.resolve('blocked'), name)
      noteNameTry(OTHER, Promise.resolve('late'), name)
      await seconds(1)
      expect(send).not.toHaveBeenCalled()
      noteNameTry(EID, Promise.resolve('late'), name)
      await seconds(1)
      expect(send).toHaveBeenCalledTimes(1)
      expect(send).toHaveBeenCalledWith(EID)
      await seconds(59)
      expect(probe).not.toHaveBeenCalled()
      expect(inPlace).not.toHaveBeenCalled()
      await seconds(6)
      expect(inPlace).toHaveBeenCalledTimes(1)
      expect(send).toHaveBeenCalledTimes(1)
    } finally {
      forgetTries()
      send.mockRestore()
      Reflect.deleteProperty(store.state.socket, 'ready')
    }
  })

  // KAN-14760: the minute is for a page the relay carries. One that lost it falls back as it always did.
  it('KAN-14760: the relay lost in the minute after an address check leaves the local network to fall back on', async () => {
    const { cloudApi } = await import('@/services/muon-cloud/api')
    const { noteNameTry, forgetTries } = await import('@/services/muon-cloud/secure-tries')
    const name = 'abcdefghijklmnopqrst.muonlan.net'
    const send = vi.spyOn(cloudApi, 'addressCheck').mockResolvedValue({ result: 'asked' })
    const { vm } = setup({ hostedPage: true, apiUrl: MANAGED_API_URL, active: EID, open: true, cloud: true })
    vm.localRouteFor = () => ({ kind: 'secure', name })
    cloudState.printers.push({ ...ON_ACCOUNT, secure_name: name })
    cloudState.account = { id: 'a' } as never
    try {
      Object.assign(store.state.socket, { ready: true })
      noteNameTry(EID, Promise.resolve('late'), name)
      await seconds(5)
      expect(send).toHaveBeenCalledTimes(1)
      // The relay is open and the check waits: no change-over, and the page stays connected.
      await seconds(12)
      expect(inPlace).not.toHaveBeenCalled()
      store.state.socket.open = false
      // Lost: the usual settle time, and nothing more for the check.
      await seconds(2)
      expect(inPlace).not.toHaveBeenCalled()
      await seconds(3)
      expect(inPlace).toHaveBeenCalledTimes(1)
    } finally {
      forgetTries()
      send.mockRestore()
      Reflect.deleteProperty(store.state.socket, 'ready')
    }
  })

  // KAN-14760: a name still being asked holds nothing. Beside it there may be a pinned address that answers at once. The minute
  // after an address check is what the name gets left alone for (above).
  it('KAN-14835: an outstanding name probe on the relay does not hold the trial up', async () => {
    const { noteNameTry, forgetTries } = await import('@/services/muon-cloud/secure-tries')
    const { vm } = setup({ hostedPage: true, apiUrl: MANAGED_API_URL, active: EID, open: true, cloud: true })
    const name = 'abcdefghijklmnopqrst.muonlan.net'
    vm.localRouteFor = () => ({ kind: 'secure', name })
    try {
      noteNameTry(EID, new Promise(() => {}), name)
      await seconds(6)
      expect(inPlace).toHaveBeenCalledTimes(1)
    } finally { forgetTries() }
  })

  // KAN-14760: the relay carries the page, not the job. A page that waited for the end of a print stayed on it for hours.
  it.each(['standby', 'printing', 'paused'])('KAN-14760: Auto makes a live upgrade while %s at the usual time', async state => {
    setup({ hostedPage: true, apiUrl: MANAGED_API_URL, active: EID, open: true, cloud: true })
    Object.assign(store.state.printer.printer, { print_stats: { state } })
    try {
      await seconds(6)
      expect(inPlace).toHaveBeenCalledTimes(1)
    } finally { Reflect.deleteProperty(store.state.printer.printer, 'print_stats') }
  })

  it('a relay session with the secure name reachable moves to the LAN exactly once, in place, never over the cloud', async () => {
    const { vm, connectCloud } = setup({ hostedPage: true, apiUrl: MANAGED_API_URL, active: EID, open: true, cloud: true })
    inPlace.mockImplementation(async () => {
      // What an in-place open does: the session is now on the printer's own name, no account printer is active.
      store.state.config.apiUrl = LAN_URL
      cloudState.activePrinterId = null
      return { ok: true }
    })
    expect(vm.currentRoute(EID)).toBe('cloud')
    await seconds(12)
    expect(inPlace).toHaveBeenCalledTimes(1)
    expect(probe).toHaveBeenCalledTimes(2)
    expect(connectCloud).not.toHaveBeenCalled()
  })

  it('a relay session is not left for a name that answers too slowly (KAN-9748)', async () => {
    const { connectCloud } = setup({ hostedPage: true, apiUrl: MANAGED_API_URL, active: EID, open: true, cloud: true })
    probe.mockResolvedValue('late')
    await seconds(20)
    expect(probe).toHaveBeenCalled()
    expect(inPlace).not.toHaveBeenCalled()
    expect(connectCloud).not.toHaveBeenCalled()
  })

  it('a move is dropped when another open begins while the name is asked (KAN-9748)', async () => {
    setup({ hostedPage: true, apiUrl: MANAGED_API_URL, active: EID, open: true, cloud: true })
    probe.mockImplementation(async () => {
      noteOpenStarted()
      return 'reached'
    })
    await seconds(12)
    expect(probe).toHaveBeenCalled()
    expect(inPlace).not.toHaveBeenCalled()
  })

  it('nothing is moved while an open is running elsewhere, and it is once that ends (KAN-12763)', async () => {
    setup({ hostedPage: true, apiUrl: MANAGED_API_URL, active: EID, open: true, cloud: true })
    inPlace.mockResolvedValue({ ok: true })
    beginOpen()
    await seconds(20)
    expect(probe).not.toHaveBeenCalled()
    expect(inPlace).not.toHaveBeenCalled()
    endOpen()
    await seconds(12)
    expect(inPlace).toHaveBeenCalled()
  })

  it('on a page that cannot dial the LAN, auto still moves a Muon3D session to the LAN exactly once', async () => {
    const { vm } = setup({ hostedPage: false, apiUrl: MANAGED_API_URL, active: EID, open: true, cloud: true })
    vm.connectLocal = vi.fn(() => {
      store.state.config.apiUrl = 'http://192.168.1.20'
      cloudState.activePrinterId = null
      return Promise.resolve(true)
    })
    await seconds(12)
    expect(vm.connectLocal).toHaveBeenCalledTimes(1)
  })

  it('a real drop (the socket gone and not coming back) is recovered within 30 s', async () => {
    const { vm } = setup({ hostedPage: false, apiUrl: 'http://192.168.1.20', active: EID, open: true })
    vm.connectLocal = vi.fn(() => {
      store.state.socket.open = true
      return Promise.resolve(true)
    })
    await seconds(3)
    store.state.socket.open = false
    await seconds(30)
    expect(vm.connectLocal).toHaveBeenCalledTimes(1)
  })

  it('HTTP answers but the socket never opens: the move is not a success, and nothing re-opens in 20 s', async () => {
    const { vm } = setup({ hostedPage: false, apiUrl: 'http://192.168.1.20', active: EID, open: false })
    // openLocalPrinter returns true once HTTP answers; the socket stays closed.
    vm.connectLocal = vi.fn(() => Promise.resolve(true))
    await seconds(20)
    expect(vm.connectLocal).toHaveBeenCalledTimes(1)
    // And it waits like a failure afterwards, not like a success.
    expect(vm.moveFailures[EID]).toBeGreaterThanOrEqual(1)
  })

  it('a route whose login is pending (HTTP up, not signed in) is never re-opened while the person types', async () => {
    const { vm } = setup({ hostedPage: false, apiUrl: 'http://192.168.1.20', active: EID, open: false })
    store.state.socket.apiConnected = true
    vm.connectLocal = vi.fn(() => Promise.resolve(true))
    await seconds(20)
    expect(vm.connectLocal).not.toHaveBeenCalled()
  })

  it('the network coming back holds the route the session was on, so nothing re-opens on top of the socket retry', async () => {
    const { vm } = setup({ hostedPage: false, apiUrl: 'http://192.168.1.20', active: EID, open: true })
    vm.connectLocal = vi.fn(() => Promise.resolve(true))
    await seconds(2)
    store.state.socket.open = false
    window.dispatchEvent(new Event('offline'))
    await seconds(40)
    window.dispatchEvent(new Event('online'))
    await seconds(10)
    expect(vm.connectLocal).not.toHaveBeenCalled()
  })

  it('re-opening the same route backs off, but never past the cap after a real drop', async () => {
    const { vm } = setup({ hostedPage: false, apiUrl: 'http://192.168.1.20', active: EID, open: false })
    vm.connectLocal = vi.fn(() => Promise.resolve(false))
    await seconds(60)
    // Down the whole time: a try, then 30 s later the next (never the 60 s step of a live session's backoff).
    expect(vm.connectLocal.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(vm.moveNotBefore[EID] - Date.now()).toBeLessThanOrEqual(30_000)
  })
})

describe('a way auto mode moved to that drops before a look saw it (KAN-13917)', () => {
  const plain = store.state.socket
  /** Resolve pending opens before destroying the banner. */
  const unanswered: Array<(ok: boolean) => void> = []
  afterEach(async () => {
    for (const end of unanswered.splice(0)) end(false)
    await vi.advanceTimersByTimeAsync(0)
    store.state.socket = plain
    store.state.config.apiUrl = ''
  })

  const seconds = async (n: number) => {
    for (let i = 0; i < n; i++) await vi.advanceTimersByTimeAsync(1000)
  }
  const socket = async (open: boolean) => {
    store.state.socket.open = open
    await Vue.nextTick()
  }

  /** On the relay, with the local network there: auto mode moves, and the relay's socket is let go. */
  const moveToLan = async () => {
    store.state.socket = Vue.observable({ open: true, apiConnected: false })
    store.state.config.apiUrl = MANAGED_API_URL
    cloudState.activePrinterId = EID
    const vm = mount(BluetoothFallbackBanner).vm as any
    vm.entryFor = () => ({ key: 'k', name: 'Newt', cloud: { id: EID, online: true } })
    vm.availability = () => ({ lan: true, cloud: true, ble: false })
    let opened: (ok: boolean) => void = () => {}
    const connectLocal = vi.fn(() => {
      store.state.socket.open = false
      store.state.config.apiUrl = 'http://192.168.1.20'
      cloudState.activePrinterId = null
      return new Promise<boolean>(resolve => {
        opened = resolve
        unanswered.push(resolve)
      })
    })
    vm.connectLocal = connectLocal
    for (let i = 0; i < 10 && !connectLocal.mock.calls.length; i++) await seconds(1)
    expect(connectLocal).toHaveBeenCalledTimes(1)
    const answer = async () => {
      opened(true)
      await vi.advanceTimersByTimeAsync(0)
    }
    /** Seconds until auto mode dials again. */
    const untilNextDial = async () => {
      const before = connectLocal.mock.calls.length
      let waited = 0
      for (; connectLocal.mock.calls.length === before && waited < 60; waited++) await seconds(1)
      return waited
    }
    /** The way opens, lives `lived` seconds and drops. */
    const openAndDrop = async (lived: number) => {
      await answer()
      await socket(true)
      await seconds(lived)
      await socket(false)
    }
    return { vm, connectLocal, answer, untilNextDial, openAndDrop }
  }
  const lost = { id: EID, route: 'lan', fallback: ['cloud'] }

  describe('short socket retries', () => {
    afterEach(() => { vi.restoreAllMocks() })

    const start = async (by: 'person' | 'Auto') => {
      const searches: number[] = []
      vi.spyOn(discovery, 'discoverPrinters').mockImplementation(async () => { searches.push(Date.now()) })
      let vm
      if (by === 'Auto') {
        const move = await moveToLan()
        await move.answer()
        vm = move.vm
      } else {
        store.state.socket = Vue.observable({ open: false, apiConnected: false })
        store.state.config.apiUrl = location.origin
        vm = mount(BluetoothFallbackBanner, { computed: { localOpenId: () => EID } }).vm as any
        vm.entryFor = () => ({ cloud: ON_ACCOUNT })
      }
      searches.length = 0
      vm.availability = () => ({ lan: false, cloud: true, ble: false })
      const began = Date.now()
      const dials: number[] = []
      vm.openAuto = vi.fn(async () => {
        dials.push(Date.now() - began)
        return false
      })
      const drop = async (ms: number) => {
        await socket(true)
        await vi.advanceTimersByTimeAsync(ms)
        await socket(false)
      }
      return { vm, began, searches, dials, drop }
    }

    for (const by of ['person', 'Auto'] as const) {
      for (const ms of [20, 50, 100, 200, 600]) {
        it(`KAN-14549: LAN opened by ${by} keeps dropping after ${ms} ms, searches once and takes the cloud`, async () => {
          const { vm, searches, dials, drop } = await start(by)
          // The socket retries one second after each close. Some opens straddle a look.
          const limit = by === 'Auto' ? 16_000 : 4_000
          for (let elapsed = 0; elapsed < limit; elapsed += ms + 1000) {
            await drop(ms)
            await seconds(1)
          }
          expect(vm.openAuto).toHaveBeenCalledWith(expect.anything(), 'relay')
          expect(dials).toHaveLength(1)
          expect(dials[0]).toBeGreaterThanOrEqual(by === 'Auto' ? 15_000 : 4_000)
          expect(dials[0]).toBeLessThanOrEqual(limit)
          expect(searches).toHaveLength(1)
        })
      }

      it(`KAN-14549: LAN opened by ${by} recovers, stays open and gets a fresh countdown at its next loss`, async () => {
        const { searches, dials, drop } = await start(by)
        await drop(50)
        await seconds(1)
        await drop(50)
        await seconds(1)
        await socket(true)
        await seconds(40)
        expect(autoRetry.current).toBeNull()
        expect(dials).toEqual([])
        expect(searches).toHaveLength(1)
        await socket(false)
        await seconds(1)
        expect(autoRetry.current).toMatchObject({ ...lost, secondsLeft: 14 })
        expect(searches).toHaveLength(2)
      })
    }

    it('KAN-14549: retries keep the backoff and search at the first loss and every 30 seconds', async () => {
      const { vm, began, searches, dials, drop } = await start('Auto')
      await drop(50)
      expect(vm.moveFailures[EID]).toBe(1)
      vm.moveNotBefore[EID] = began + 65_000
      for (let i = 1; i <= 65; i++) {
        await vi.advanceTimersByTimeAsync(950)
        if (i < 65) await drop(50)
      }
      expect(searches.map(at => at - began)).toEqual([1000, 31_000, 61_000])
      expect(dials).toEqual([65_000])
      await seconds(29)
      expect(dials).toEqual([65_000])
    })

    it('KAN-14549: when every look catches a brief retry, the cloud waits for a close and still takes over', async () => {
      const { searches, dials, drop } = await start('Auto')
      await vi.advanceTimersByTimeAsync(980)
      for (let i = 0; i < 16; i++) {
        await drop(50)
        await vi.advanceTimersByTimeAsync(950)
      }
      expect(dials).toEqual([16_030])
      expect(searches).toHaveLength(1)
    })

    it('KAN-14549: one full second of recovery earns a fresh wait even if it ends before the next look', async () => {
      const { searches, dials, drop } = await start('person')
      await drop(50)
      await seconds(1)
      await drop(1100)
      await seconds(3)
      expect(dials).toEqual([])
      expect(autoRetry.current).toMatchObject({ ...lost, secondsLeft: 12 })
      expect(searches).toHaveLength(2)
      await drop(50)
      await seconds(1)
      expect(autoRetry.current).toMatchObject({ ...lost, secondsLeft: 11 })
      expect(searches).toHaveLength(2)
    })

    it('KAN-14549: a computer clock set back during a session does not hold the cloud back after a loss', async () => {
      const { dials } = await start('person')
      await socket(true)
      await seconds(5)
      vi.setSystemTime(Date.now() - 300_000)
      await seconds(3)
      await socket(false)
      await seconds(17)
      expect(dials).toHaveLength(1)
    })

    it("KAN-14549: brief opens before the device's own network came back do not shorten the wait after it", async () => {
      const { dials, drop } = await start('person')
      await drop(50)
      await seconds(1)
      await drop(50)
      window.dispatchEvent(new Event('offline'))
      await seconds(5)
      window.dispatchEvent(new Event('online'))
      await seconds(13)
      expect(dials).toEqual([])
      await seconds(3)
      expect(dials).toHaveLength(1)
    })

    it('KAN-14549: a local answer before the first close cannot reopen the lost printer', async () => {
      const { vm, began, dials, drop } = await start('person')
      vm.availability = () => ({ lan: true, cloud: true, ble: false })
      vm.localRouteFor = () => ({ kind: 'lan' })
      vm.entryFor = () => ({ lan: { endpointId: EID, health: { checkedAt: began + 10 } }, cloud: ON_ACCOUNT })
      vm.connectLocal = vi.fn(async () => false)
      await drop(50)
      await seconds(16)
      expect(vm.connectLocal).not.toHaveBeenCalled()
      expect(dials).toEqual([15_000])
    })

    it('KAN-14549: a typed address without an id never records a session for the previous printer', async () => {
      const { vm, answer } = await moveToLan()
      await answer()
      await socket(true)
      await seconds(2)
      const previous = vm.lastLive.at
      await socket(false)
      await vi.advanceTimersByTimeAsync(100)
      noteUserOpen(null, `address:${location.origin}`)
      store.state.config.apiUrl = location.origin
      try {
        await socket(true)
        expect(vm.lastLive?.at).toBe(previous)
        expect(vm.autoId).toBeNull()
        await socket(false)
        await seconds(1)
        expect(autoRetry.current).toBeNull()
      } finally {
        noteUserOpen(EID)
      }
    })
  })

  it('counts down a LAN loss between looks after the person chooses Auto (KAN-14549)', async () => {
    store.state.socket = Vue.observable({ open: false, apiConnected: false })
    store.state.config.apiUrl = location.origin
    const vm = mount(BluetoothFallbackBanner, { computed: { localOpenId: () => EID } }).vm as any
    vm.availability = () => ({ lan: false, cloud: true, ble: true })
    // The person's open has no pending automatic move. The socket lives for less than one look.
    await socket(true)
    await socket(false)
    await seconds(1)
    expect(autoRetry.current).toEqual({ ...lost, secondsLeft: 14, fallback: ['cloud', 'ble'] })
    await seconds(1)
    expect(autoRetry.current?.secondsLeft).toBe(13)
    await socket(true)
    await seconds(1)
    expect(autoRetry.current).toBeNull()
  })

  it('says the loss at the next look, and goes on by its usual wait', async () => {
    const { connectLocal, answer } = await moveToLan()
    await answer()
    await socket(true)
    await socket(false)
    await seconds(1)
    expect(autoRetry.current).toMatchObject(lost)
    expect(connectLocal).toHaveBeenCalledTimes(1)
    await seconds(10)
    expect(connectLocal).toHaveBeenCalledTimes(1)
    await seconds(8)
    expect(connectLocal).toHaveBeenCalledTimes(2)
  })

  it('does not take the relay it left itself for lost (KAN-13944)', async () => {
    const { answer } = await moveToLan()
    const before = relayLostAt(EID)
    await answer()
    await socket(true)
    await socket(false)
    await seconds(2)
    expect(relayLostAt(EID)).toBe(before)
  })

  it('waits longer for a way that keeps opening and dropping, after a first retry as soon as usual', async () => {
    const { vm, untilNextDial, openAndDrop } = await moveToLan()
    const waits: number[] = []
    for (let i = 0; i < 3; i++) {
      await openAndDrop(1)
      expect(vm.moveFailures[EID]).toBe(i + 1)
      waits.push(await untilNextDial())
    }
    expect(waits[0]).toBeLessThanOrEqual(AUTO_DROP_GRACE_MS / 1000)
    expect(waits[1]).toBeGreaterThanOrEqual(29)
    expect(waits[2]).toBeGreaterThanOrEqual(29)
    expect(waits[2]).toBeLessThanOrEqual(31)
  })

  it('counts a move as worked once its session has lived a while, and starts the waits afresh', async () => {
    const { vm, answer, untilNextDial, openAndDrop } = await moveToLan()
    await openAndDrop(1)
    await untilNextDial()
    await answer()
    await socket(true)
    await seconds(AUTO_MOVE_PROVEN_MS / 1000 - 2)
    expect(vm.moveFailures[EID]).toBe(1)
    await seconds(3)
    expect(vm.moveFailures[EID]).toBeUndefined()
    expect(vm.moveNotBefore[EID]).toBeUndefined()
  })

  it('fails a way that dies during a long open, however long it had lived', async () => {
    const { vm, answer } = await moveToLan()
    await socket(true)
    await seconds(AUTO_MOVE_PROVEN_MS / 1000 + 2)
    await socket(false)
    await answer()
    await seconds(1)
    expect(vm.moveFailures[EID]).toBe(1)
    expect(autoRetry.current).toMatchObject(lost)
  })

  it('fails a way that is gone when judged late, though the socket never closed', async () => {
    const { vm, answer } = await moveToLan()
    await answer()
    await socket(true)
    // Another open holds the looks off while the session goes to another way.
    beginOpen()
    store.state.config.apiUrl = MANAGED_API_URL
    cloudState.activePrinterId = EID
    await seconds(AUTO_MOVE_PROVEN_MS / 1000 + 1)
    endOpen()
    await seconds(1)
    expect(vm.moveFailures[EID]).toBe(1)
  })

  it('stops awaiting once Auto is off, but not for the same printer written another way', async () => {
    const { vm, answer } = await moveToLan()
    await answer()
    vm.autoSeen = EID.toUpperCase()
    await Vue.nextTick()
    expect(openUnderWay()).toBe(true)
    chooseRouteMode(EID, 'lan')
    await Vue.nextTick()
    expect(openUnderWay()).toBe(false)
  })

  it('lets the time a move may take run out while the looks are held off', async () => {
    const { vm, answer } = await moveToLan()
    await answer()
    vm.retrying = true
    await seconds(AUTO_DROP_GRACE_MS / 1000 + 1)
    expect(openUnderWay()).toBe(false)
  })

  it('keeps the earlier wait when another open takes the session', async () => {
    const { vm, answer, untilNextDial, openAndDrop } = await moveToLan()
    await openAndDrop(1)
    await untilNextDial()
    await openAndDrop(1)
    const earlier = vm.moveNotBefore[EID]
    expect(earlier).toBeGreaterThan(Date.now())
    await untilNextDial()
    await answer()
    await socket(true)
    beginOpen()
    await socket(false)
    expect(vm.moveNotBefore[EID]).toBe(earlier)
    expect(vm.moveFailures[EID]).toBe(2)
    endOpen()
  })

  it('forgets a move once it is over, and leaves a newer one in place', async () => {
    const first = await moveToLan()
    await first.answer()
    expect(first.vm.moving).toBeNull()
    await first.openAndDrop(1)
    await first.untilNextDial()
    const newer = { key: EID, to: 'cloud', liveAt: 0 }
    first.vm.moving = newer
    const held = first.vm.moving
    await first.answer()
    expect(first.vm.moving).toBe(held)
  })

  it('says it too when the new way opened and closed before the open returned', async () => {
    const { answer } = await moveToLan()
    await socket(true)
    await socket(false)
    await answer()
    await seconds(1)
    expect(autoRetry.current).toMatchObject(lost)
  })

  it('shows no loss in the gap before the new way has opened', async () => {
    const { connectLocal, answer } = await moveToLan()
    await answer()
    expect(openUnderWay()).toBe(true)
    for (let i = 0; i < 10; i++) {
      await seconds(1)
      expect(autoRetry.current).toBeNull()
    }
    await socket(true)
    await seconds(1)
    expect(autoRetry.current).toBeNull()
    expect(openUnderWay()).toBe(false)
    expect(connectLocal).toHaveBeenCalledTimes(1)
  })

  it('says the loss once the time a move may take is over, and clears it when the way opens late', async () => {
    const { answer } = await moveToLan()
    await answer()
    await seconds(AUTO_DROP_GRACE_MS / 1000 - 2)
    expect(autoRetry.current).toBeNull()
    await seconds(3)
    expect(autoRetry.current).toMatchObject(lost)
    await socket(true)
    await seconds(1)
    expect(autoRetry.current).toBeNull()
  })
})

describe('after a loss the open printer is opened anew only where it has been heard since (KAN-14142)', () => {
  const AT = 'http://192.168.1.20'
  /** Where the printer was heard last, and when. */
  let lan: { host: string, aliases: string[], endpointId: string, health: { state: string, checkedAt: number } }
  const heard = (host: string) => { lan = { host, aliases: [host], endpointId: EID, health: { state: 'ready', checkedAt: Date.now() } } }
  const socket = { retryNow: vi.fn() }
  const real = (Vue as any).$socket

  const setup = async () => {
    store.state.socket.open = true
    store.state.config.apiUrl = AT
    cloudState.activePrinterId = EID
    ;(Vue as any).$socket = socket
    heard('192.168.1.20')
    const vm = mount(BluetoothFallbackBanner).vm as any
    vm.entryFor = () => ({ key: 'k', name: 'Newt', endpointId: EID, host: lan.host, lan })
    vm.localRouteFor = () => ({ kind: 'lan' })
    vm.connectLocal = vi.fn(() => Promise.resolve(true))
    await vi.advanceTimersByTimeAsync(3_000)
    // A last sighting while it is still open, and then the loss.
    heard('192.168.1.20')
    await vi.advanceTimersByTimeAsync(1_000)
    store.state.socket.open = false
    ;(store.state.socket as any).connecting = true
    return vm
  }
  afterEach(() => {
    (Vue as any).$socket = real
    socket.retryNow.mockReset()
    store.state.socket.open = false
    delete (store.state.socket as any).connecting
    store.state.config.apiUrl = ''
    hostPower.awaited = null
  })

  it('KAN-14142: one that is away and was last seen before the loss is not opened', async () => {
    const vm = await setup()
    await vi.advanceTimersByTimeAsync(200_000)
    expect(vm.connectLocal).not.toHaveBeenCalled()
    expect(socket.retryNow).not.toHaveBeenCalled()
  })

  it('KAN-14142: back at the address the page still tries, the page is kept: its own reconnecting goes on at once', async () => {
    const vm = await setup()
    await vi.advanceTimersByTimeAsync(60_000)
    heard('192.168.1.20')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(socket.retryNow).toHaveBeenCalledTimes(1)
    expect(vm.connectLocal).not.toHaveBeenCalled()
  })

  it('KAN-14142: heard there, but its socket never opens: another way is taken, not the same one anew', async () => {
    const vm = await setup()
    vm.entryFor = () => ({ key: 'k', name: 'Newt', endpointId: EID, host: lan.host, lan, cloud: { id: EID, online: true } })
    vm.openAuto = vi.fn(() => Promise.resolve(true))
    // The relay is trusted, whatever an earlier test said of it.
    vm.availability = () => ({ lan: true, cloud: true, ble: false })
    // Heard again and again, more often than the page's own try is given.
    for (let i = 0; i < 10; i++) { await vi.advanceTimersByTimeAsync(3_000); heard('192.168.1.20') }
    expect(vm.connectLocal).not.toHaveBeenCalled()
    expect(vm.openAuto).toHaveBeenCalledWith(expect.anything(), 'relay')
  })

  it('KAN-14142: a page that no longer tries by itself is opened anew at that address', async () => {
    const vm = await setup()
    ;(store.state.socket as any).connecting = false
    await vi.advanceTimersByTimeAsync(1_000)
    heard('192.168.1.20')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(vm.connectLocal).toHaveBeenCalledTimes(1)
  })

  it('KAN-14142: back at a new address, it is opened there', async () => {
    const vm = await setup()
    await vi.advanceTimersByTimeAsync(60_000)
    heard('192.168.1.99')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(vm.connectLocal).toHaveBeenCalledTimes(1)
  })

  it('KAN-14142: it is still looked for when the search has let go of it and no entry is left that has its id', async () => {
    const vm = await setup()
    cloudState.activePrinterId = null
    vm.autoSeen = EID
    vm.entryFor = () => null
    await vi.advanceTimersByTimeAsync(40_000)
    expect(vm.autoId).toBe(EID)
    heard('192.168.1.99')
    vm.entryFor = () => ({ key: 'k', name: 'Newt', endpointId: EID, host: lan.host, lan })
    await vi.advanceTimersByTimeAsync(5_000)
    expect(vm.connectLocal).toHaveBeenCalledTimes(1)
    // Another address is open now: this is not that printer's page any more.
    vm.entryFor = () => null
    store.state.config.apiUrl = 'http://192.168.1.77'
    await vi.advanceTimersByTimeAsync(1_000)
    expect(vm.autoId).toBeNull()
  })

  it('KAN-14142: nothing opens it anew while its restart is waited for, and it is opened once that is over', async () => {
    const vm = await setup()
    awaitPrinter(AT, Date.now() + 300_000)
    await vi.advanceTimersByTimeAsync(60_000)
    heard('192.168.1.99')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(vm.connectLocal).not.toHaveBeenCalled()
    awaitPrinterOver()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(vm.connectLocal).toHaveBeenCalledTimes(1)
  })
})

describe('a restart that is waited for (KAN-14142)', () => {
  afterEach(() => { hostPower.awaited = null })

  it('lasts while the printer goes away and comes back, for that printer alone', () => {
    awaitPrinter('http://a', 1_000)
    expect(printerAwaited('http://a', true, 0)).toBe(true)
    expect(printerAwaited('http://b', false, 0)).toBe(false)
    expect(printerAwaited('http://a', false, 10)).toBe(true)
    expect(printerAwaited('http://a', true, 20)).toBe(false)
    expect(printerAwaited('http://a', false, 30)).toBe(false)
  })

  it('is over after its time', () => {
    awaitPrinter('http://a', 1_000)
    expect(printerAwaited('http://a', false, 1_001)).toBe(false)
  })
})
