/**
 * KAN-14566 / KAN-14567. Ten minutes on the real Auto timer, socket client (including retry jitter),
 * route openers and activations. Fake only the printer, discovery, the account's transport and page load.
 * A wire made beside the page is never counted as a page connection.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import Vue from 'vue'
import Banner from '../BluetoothFallbackBanner.vue'
import { Globals } from '@/globals'
import { WebSocketClient } from '@/plugins/socketClient'
import { httpClientActions } from '@/api/httpClientActions'
import ReconnectMixin from '@/mixins/reconnect'
import PrinterOpening from '@/components/muon-cloud/PrinterOpening.vue'
import * as pages from '@/services/printer-pages'
import { connectInPlace, secureInstance } from '@/services/muon-cloud/connect-in-place'
import { noteAllPrinters, noteOpenStarted, currentPrinterGeneration } from '@/services/printer-pages/generation'
import { appInit } from '@/init'
import store from '@/store'
import { EID, OTHER_EID, fakePrinter } from '@/services/muon-ble/__tests__/fakes'
import * as activation from '@/services/muon-cloud/activate'
import { noteAction } from '@/services/http-actions'
import { tryLocalUpgrade } from '@/services/muon-cloud/auto-local'
import * as transports from '@/services/managed-transport'
import type { PrinterTransport } from '@/services/managed-transport/types'
import { activateCloudPrinter, activationState } from '@/services/muon-cloud/activate'
import { discoverPrinters, instanceForHost } from '@/services/muon-cloud/discovery'
import { localSession } from '@/services/muon-cloud/local-session'
import { MANAGED_API_URL, WT_API_URL } from '@/services/muon-cloud/origin'
import { AutoRouteWaits, autoRetry, openInFlight, noteRelayLost, chooseRouteMode, noteUserOpen, retryAuto, routeMode } from '@/services/muon-cloud/route-choice'
import { borrowCloudPrinter, cloudState } from '@/services/muon-cloud/state'
import { PRINTER_NAME_ZONES } from '@/services/secure-origin'
import * as hosted from '@/services/secure-origin/hosted'
import * as wt from '@/services/muon-cloud/wt-route'
import * as wtOpen from '@/services/muon-cloud/wt-open'
import * as relay from '@/services/muon-cloud/state'
import * as endpoint from '@/services/muon-cloud/endpoint-hooks'
import * as iroh from '@/services/muon-cloud/iroh'
import * as bluetooth from '@/services/muon-ble/link'
import { dismissStop, openPrinter, sendStop, useStopRoutes } from '@/services/control/emergency-stop'
import { cardStopTarget } from '@/services/control/card-stop'
import { running, stopRunning } from '@/services/control/stop-running'
import { stopRoutes } from '@/services/control/stop-ways'
import { nothingAnswers } from '../../../../tests/unit/nothing-answers'

nothingAnswers()
vi.mock('@/init', () => ({ appInit: vi.fn() }))
vi.mock('@/services/muon-cloud/discovery', async original => ({
  ...await original<object>(), discoverPrinters: vi.fn(async () => {})
}))
vi.mock('@/services/muon-cloud/state', async original => ({
  ...await original<object>(), borrowCloudPrinter: vi.fn()
}))

type Way = 'lan' | 'cloud'
interface Run {
  /** Duration of successive local connections, repeated. */
  drops: number[]
  advertised?: boolean
  start?: Way
  via?: 'secure' | 'wt'
  both?: boolean
  identity?: string
  changing?: (way: Way | 'ble') => Promise<void>
  badSocket?: 'silent' | 'stale' | 'error' | 'pending'
  cloudDrops?: number
  fixedAt?: number
  power?: boolean
}
const TEN_MINUTES = 600_000
const secureName = 'a'.repeat(20) + '.' + PRINTER_NAME_ZONES[0]
const OFF = 45_000
const ON = 168_500
const { config } = store.state
const local = instanceForHost(location.host, 'M1', EID)
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const originalSocket = Vue.$socket
const originalClient = Vue.$httpClient
let wrapper: ReturnType<typeof mount> | undefined
let hour = Date.now()
let start: number
const elapsed = () => Date.now() - start

function browserBrands (...brands: string[]) {
  Object.defineProperty(navigator, 'userAgentData', {
    configurable: true, value: brands.length ? { brands: brands.map(brand => ({ brand, version: '1' })) } : undefined
  })
}

beforeEach(() => {
  browserBrands('Not A Brand', 'Chromium')
  vi.useFakeTimers()
  vi.setSystemTime(hour += 3_600_000)
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  start = Date.now()
  noteUserOpen(EID)
  chooseRouteMode(EID, 'auto')
  cloudState.activePrinterId = null
  activationState.error = null
  // The saved entry in the directory is also what the stop sees during a change of transport.
  localStorage.removeItem(Globals.LOCAL_INSTANCES_STORAGE_KEY)
  store.commit('config/setSaveInstance', local)
  vi.mocked(discoverPrinters).mockClear()
  store.commit('config/setInitApiConfig', { apiUrl: '', socketUrl: '' })
  store.commit('socket/setReset')
  store.commit('socket/setApiConnected', false)
})

afterEach(async () => {
  Reflect.deleteProperty(navigator, 'userAgentData')
  cloudState.config = null
  useStopRoutes(null)
  dismissStop()
  wrapper?.destroy()
  bluetooth.stopUsingBluetoothFor(EID)
  wt.holdLanSession(null)
  relay.dropCloudConnection(EID)
  wrapper = undefined
  Vue.$socket?.releaseTransportSocket()
  await advance(0)
  Vue.$socket = originalSocket
  Vue.$httpClient = originalClient
  cloudState.activePrinterId = null
  localSession.instance = null
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function play (run: Run) {
  const sessions: Array<{ way: Way, at: number, end?: number }> = []
  const wires: Array<{ way: Way, at: number, socket: Wire }> = []
  const messages: Array<{ method: string, at: number, socket: Wire }> = []
  const checked = () => new Response(JSON.stringify({ result: { endpoint_id: run.identity ?? EID } }))
  const powered = () => !run.power || elapsed() < OFF || elapsed() >= ON
  const searches: number[] = []
  vi.mocked(discoverPrinters).mockImplementation(async () => { searches.push(elapsed()) })

  let localOpens = 0
  class Wire extends EventTarget {
    readyState = 0
    constructor (readonly way: Way) {
      super()
      wires.push({ way, at: elapsed(), socket: this })
      if (way === 'lan' && run.badSocket === 'pending') return
      queueMicrotask(() => {
        if (this.readyState !== 0) return
        if (!powered()) return this.close()
        this.readyState = 1
        const duration = way === 'cloud'
          ? run.cloudDrops
          : run.drops.length && elapsed() < (run.fixedAt ?? Infinity) ? run.drops[localOpens++ % run.drops.length] : undefined
        if (duration) setTimeout(() => this.close(), duration)
        this.dispatchEvent(new Event('open'))
      })
    }

    send (data: string) {
      const { id, method } = JSON.parse(data)
      messages.push({ method, at: elapsed(), socket: this })
      if (method === 'printer.emergency_stop') return // The page socket may not pre-empt the other ways.
      if (this.way === 'lan' && run.badSocket === 'silent') return
      const result = method === 'server.muon.identity' ? { endpoint_id: EID } : { klippy_state: 'ready' }
      queueMicrotask(() => {
        const reply = run.badSocket === 'error' ? { id, error: {} } : { id: run.badSocket === 'stale' ? 1 : id, result }
        if (this.readyState === 1) this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ jsonrpc: '2.0', ...reply }) }))
      })
    }

    close () {
      if (this.readyState === 3) return
      this.readyState = 3
      this.dispatchEvent(new Event('close'))
    }
  }
  vi.stubGlobal('WebSocket', class extends Wire { constructor () { super('lan') } })
  vi.stubGlobal('fetch', async () => {
    if (!powered()) throw new TypeError()
    return checked()
  })
  if (run.via) vi.spyOn(hosted, 'mayTrySecureName').mockReturnValue(true)
  if (run.via === 'wt' || run.both) {
    vi.spyOn(wt, 'wtTargetById').mockReturnValue({} as never)
    vi.spyOn(wtOpen, 'dialForOpen').mockImplementation(async () => ({
      fetch: vi.fn(async () => checked()),
      openWebSocket: async () => new Wire('lan'),
      close: vi.fn()
    } as never))
  }
  vi.spyOn(httpClientActions, 'accessOneshotTokenGet').mockImplementation(async () => {
    if (!powered()) throw new TypeError()
    return { data: { result: null } } as never
  })
  vi.mocked(borrowCloudPrinter).mockImplementation(async () => ({
    fetch: async () => Response.json({ result: { klippy_state: 'ready' } }),
    openWebSocket: async () => new Wire('cloud'),
    close: () => {}
  }))
  const end = () => {
    const last = sessions[sessions.length - 1]
    if (last) last.end ??= elapsed()
    store.commit('socket/setSocketOpen', false)
  }
  const dispatch = (action: string, value: boolean) => {
    if (action === 'socket/onSocketOpen') {
      sessions.push({ at: elapsed(), way: config.apiUrl === MANAGED_API_URL ? 'cloud' : 'lan' })
      store.commit('socket/setSocketOpen', true)
    }
    if (action === 'socket/onSocketClose') {
      end()
      store.commit('socket/setSocketConnecting', true)
    }
    if (action === 'socket/onSocketConnecting') store.commit('socket/setSocketConnecting', value)
    return Promise.resolve()
  }
  const client = Vue.$socket = new WebSocketClient({
    url: local.socketUrl,
    reconnectEnabled: true,
    reconnectInterval: Globals.SOCKET_RETRY_DELAY,
    store: { state: store.state, dispatch } as never
  })
  Vue.$httpClient = { defaults: {} } as never
  vi.mocked(appInit).mockImplementation(async instance => {
    end()
    if (!instance) throw new Error('Missing test instance')
    if (run.changing) {
      const managed = bluetooth.wantsBluetoothFor(EID) ? 'ble' : 'cloud'
      await run.changing(instance.apiUrl === MANAGED_API_URL ? managed : 'lan')
    }
    store.commit('config/setInitApiConfig', instance)
    return { apiConfig: instance, apiConnected: true, apiAuthenticated: true } as never
  })
  const entry = () => ({
    key: EID,
    name: 'M1',
    endpointId: EID,
    saved: [local],
    cloud: { id: EID, online: powered(), secure_name: run.via === 'secure' ? secureName : undefined },
    ...(run.advertised && powered()
      ? {
          host: location.host,
          lan: { endpointId: EID, host: location.host, aliases: [], health: { checkedAt: Date.now() } }
        }
      : {})
  })
  // The printer remains in the account even when its LAN advertisement disappears.
  const component = mount(Banner, {
    mocks: { $store: store, $filters: { prettyCase: (s: string) => s } },
    computed: { localOpenId: () => config.apiUrl && config.apiUrl !== MANAGED_API_URL ? EID : null }
  })
  wrapper = component
  const vm = component.vm as any
  vm.entryFor = entry
  cloudState.printersAsOf = Date.now()
  setInterval(() => { cloudState.printersAsOf = Date.now() }, 10_000)
  if (run.power) setTimeout(() => client.connection?.close(), OFF)
  if (run.start === 'cloud') await activateCloudPrinter(EID)
  else {
    const initial = run.via === 'secure' ? secureInstance(secureName, 'M1', EID)! : local
    localSession.instance = { ...initial, active: true }
    store.commit('config/setInitApiConfig', initial)
    await client.connect(initial.socketUrl)
  }
  await advance(0)
  const report = () => {
    const from = run.power ? ON : 0
    const good = sessions.find(s => s.at >= from && (s.end ?? elapsed()) - s.at >= 15_000)
    const changes = sessions.filter((s, i) => i && sessions[i - 1].way !== s.way).length
    const recovered = run.fixedAt && sessions.find(s => s.way === 'lan' && s.at >= run.fixedAt!)?.at
    const summary = {
      working: good ? good.at - from : null,
      changes,
      searches: searches.length,
      recovered,
      local: wires.filter(w => w.way === 'lan').length,
      cloud: wires.filter(w => w.way === 'cloud').length
    }
    return summary
  }
  return { vm, client, sessions, searches, wires, messages, report, entry, component }
}

describe('ten minutes of Auto', () => {
  for (const drops of [[50], [1000], [1100], [1500], [3000], [10_000], [50, 50, 1100]]) {
    it(`KAN-14566: LAN lasts ${drops.join(', ')} ms, then drops on every retry`, async () => {
      // With the shortest retry the third (longer) open straddles the first settle deadline.
      if (drops.length > 1) vi.mocked(Math.random).mockReturnValue(0)
      const { report, component } = await play({ drops })
      await advance(TEN_MINUTES)
      const result = report()
      console.info('LAN ' + drops.join('/'), JSON.stringify(result))
      expect(result.changes).toBe(1)
      expect(result.working).not.toBeNull()
      expect(result.working).toBeLessThanOrEqual(3 * Math.max(...drops) + 10_000)
      expect(result.searches).toBeLessThanOrEqual(22)
      expect(component.text()).toContain('cloud')
      expect(component.text()).toContain('dropping')
      expect(routeMode(EID)).toBe('auto')
    })
  }

  it('KAN-14567: LAN answers but keeps dropping, cloud stays up', async () => {
    const { report, sessions, wires } = await play({ start: 'cloud', advertised: true, drops: [50] })
    await advance(TEN_MINUTES)
    console.info('bad LAN', JSON.stringify(report()))
    expect(sessions).toHaveLength(1)
    expect(sessions[0]).toEqual({ way: 'cloud', at: 0 })
    const local = wires.filter(w => w.way === 'lan').map(w => w.at)
    expect(local.length).toBeGreaterThanOrEqual(4)
    expect(local.length).toBeLessThanOrEqual(6)
    for (let i = 1; i < local.length; i++) expect(local[i] - local[i - 1]).toBeGreaterThan(25_000 * 2 ** (i - 1))
    expect(report().searches).toBe(20)
  })

  it('KAN-14567: both ways open and die', async () => {
    const { report } = await play({ advertised: true, drops: [1100], cloudDrops: 1500 })
    await advance(TEN_MINUTES)
    const result = report()
    console.info('both bad', JSON.stringify(result))
    expect(result.working).toBeNull()
    expect(result.cloud).toBeGreaterThan(0)
    expect(result.changes).toBeLessThan(20)
    expect(result.searches).toBeLessThan(45)
  })

  it('KAN-14567: after five minutes LAN works again', async () => {
    const { report, sessions } = await play({ start: 'cloud', advertised: true, drops: [50], fixedAt: 300_000 })
    await advance(TEN_MINUTES)
    const result = report()
    console.info('fixed', JSON.stringify(result))
    expect(result.changes).toBe(1)
    expect(result.recovered).toBeGreaterThan(310_000)
    expect(result.recovered).toBeLessThan(550_000)
    expect(sessions[0].end).toBe(result.recovered)
    expect(result.searches).toBeLessThanOrEqual(20)
  })

  it('KAN-14566: the printer is switched off and back on', async () => {
    const { report, sessions } = await play({ advertised: true, drops: [], power: true })
    await advance(TEN_MINUTES)
    const result = report()
    console.info('power', JSON.stringify(result))
    expect(result.working).not.toBeNull()
    expect(result.working).toBeLessThanOrEqual(30_000)
    expect(sessions).toHaveLength(2)
    expect(result.changes).toBe(0)
    expect(result.searches).toBeLessThanOrEqual(6)
  })
})

describe('KAN-14567: LAN beside a live route', () => {
  for (const brand of ['Safari', 'Firefox', 'Unknown Chromium', ''] as const) {
    for (const via of [undefined, 'secure', 'wt'] as const) {
      it(`KAN-14567: ${brand || 'no hints'} leaves cloud alone over ${via ?? 'direct'} until a LAN press`, async () => {
        browserBrands(...(brand ? [brand] : []))
        const { sessions, vm, wires, entry, searches } = await play({ drops: [], advertised: true, start: 'cloud', via })
        await advance(65_000)
        expect(wires).toHaveLength(1)
        if (via === 'wt') expect(wtOpen.dialForOpen).not.toHaveBeenCalled()
        expect(searches).toHaveLength(3)
        expect(vm.routeWaits.waiting(EID, 'lan', Date.now())).toBe(false)
        expect(sessions).toEqual([{ way: 'cloud', at: 0 }])
        const opening = vm.preferCardRoute(entry(), 'lan')
        await advance(0)
        await opening
        expect(routeMode(EID)).toBe('lan')
        expect(sessions[1]).toEqual({ way: 'lan', at: 65_000 })
      })
    }
  }

  it('KAN-14567: a late name cannot reopen a held local session without Chromium', async () => {
    browserBrands()
    const { sessions, wires } = await play({ drops: [] })
    chooseRouteMode(EID, 'lan')
    vi.stubGlobal('fetch', vi.fn(globalThis.fetch).mockImplementationOnce(async () => {
      await new Promise(resolve => setTimeout(resolve, 1500))
      return new Response('{}')
    }))
    const answer = connectInPlace({ printerId: EID, label: 'M1', name: secureName, headStart: true })
    await advance(15_000)
    expect(await answer).toMatchObject({ ok: false, why: 'slow' })
    expect(wires).toHaveLength(1)
    expect(sessions).toEqual([{ at: 0, way: 'lan' }])
  })

  it('KAN-14567: missing hints block even a direct invocation of the separate probe', async () => {
    browserBrands()
    const { wires } = await play({ start: 'cloud', drops: [] })
    const move = new AbortController()
    const result = tryLocalUpgrade(EID, local, move, () => true, async () => true)
    await advance(0)
    move.abort()
    expect(await result).toBe(false)
    expect(wires).toHaveLength(1)
  })

  it('KAN-14567: a hosted upgrade cannot start even the initial pinned dial without Chromium', async () => {
    browserBrands()
    const { wires } = await play({ start: 'cloud', drops: [], via: 'wt' })
    const move = new AbortController()
    const result = connectInPlace({ name: null, label: 'M1', printerId: EID, upgrade: move, move })
    await advance(0)
    move.abort()
    expect(await result).toMatchObject({ ok: false })
    expect(wtOpen.dialForOpen).not.toHaveBeenCalled()
    expect(wires).toHaveLength(1)
  })

  it('KAN-14567: a live radio without Chromium can still upgrade to cloud with LAN listed', async () => {
    browserBrands()
    const { vm, wires } = await play({ start: 'cloud', drops: [], advertised: true })
    bluetooth.useBluetoothFor(EID, fakePrinter().device)
    const trial = relayTrial()
    trial.answer.release()
    await advance(5500)
    expect(wires.map(w => w.way)).toEqual(['cloud', 'cloud'])
    expect(vm.currentRoute(EID)).toBe('cloud')
  })

  it('KAN-14567: without hints LAN opens only after cloud loss even across short retries', async () => {
    browserBrands()
    const { sessions, wires } = await play({ start: 'cloud', drops: [], advertised: true, cloudDrops: 1500 })
    await advance(60_000)
    expect(sessions.at(-1)?.way).toBe('lan')
    expect(wires.filter(w => w.way === 'lan')).toHaveLength(1)
    expect(wires.find(w => w.way === 'lan')?.at).toBe(sessions.at(-1)?.at)
  })

  it('KAN-14567: after LAN recovers without hints cloud stays live until a press', async () => {
    browserBrands()
    const { sessions, report, entry, vm } = await play({ start: 'cloud', advertised: true, drops: [50], fixedAt: 300_000 })
    await advance(TEN_MINUTES)
    expect(report()).toMatchObject({ changes: 0, working: 0, local: 0, searches: 20 })
    expect(sessions).toEqual([{ way: 'cloud', at: 0 }])
    const press = vm.preferCardRoute(entry(), 'lan')
    await advance(0)
    await press
    expect(sessions[1]).toEqual({ way: 'lan', at: TEN_MINUTES })
  })

  it('KAN-14567: after repeated drops without hints the banner explains how to return', async () => {
    browserBrands()
    const { component } = await play({ drops: [1100] })
    await advance(20_000)
    expect(component.text()).toContain('Choose Local network')
    expect(component.text()).not.toContain('Auto will try it again')
  })
})

describe('KAN-14566: where the 15 second grace starts again', () => {
  for (const how of ['one loss', 'two losses then a stable socket', 'Wi-Fi roam', 'sleep', 'sleep while connected'] as const) {
    it(`KAN-14566: ${how} gets the full wait and no claim of repeated failure`, async () => {
      const { client, component, report, vm } = await play({ drops: [] })
      await advance(60_000)
      if (how !== 'one loss') {
        for (let n = 0; n < 2; n++) {
          client.connection?.close()
          await advance(4_000)
        }
        if (how === 'Wi-Fi roam') {
          window.dispatchEvent(new Event('offline'))
          await advance(2_000)
          window.dispatchEvent(new Event('online'))
        }
        if (how === 'sleep while connected') vi.setSystemTime(Date.now() + 300_000)
        if (how === 'sleep') {
          // KAN-14566: wake while still disconnected. The old grace must not be spent in sleep.
          client.reconnectEnabled = false
          client.connection?.close()
          await advance(0)
          vi.setSystemTime(Date.now() + 300_000)
          vm.autoTick()
          expect(autoRetry.current?.secondsLeft).toBe(15)
        }
        if (how === 'two losses then a stable socket') await advance(15_000)
      }
      client.reconnectEnabled = false
      client.connection?.close()
      await advance(1_000)
      expect(autoRetry.current).toMatchObject({ secondsLeft: 14, fallback: ['cloud'] })
      await advance(13_999)
      expect(report().changes).toBe(0)
      await advance(1)
      expect(report().changes).toBe(1)
      expect(component.text()).not.toContain('dropping')
    })
  }

  for (const lasts of [50, 1100, 10_000]) {
    it(`KAN-14566: a printer that still answers discovery after each ${lasts} ms drop can still fail over`, async () => {
      const { sessions, component } = await play({ advertised: true, drops: [lasts] })
      await advance(3 * lasts + 10_000)
      expect(sessions.some(s => s.way === 'cloud')).toBe(true)
      expect(component.text()).toContain('dropping')
    })
  }

  it('KAN-14566: eight seconds of healthy service between losses cannot renew grace forever', async () => {
    const { sessions, report } = await play({ drops: [8000] })
    await advance(30_000)
    expect(sessions.map(s => s.way)).toEqual(['lan', 'lan', 'lan', 'cloud'])
    expect(report().searches).toBe(2)
  })

  it('KAN-14566: a late alternative settles for three seconds and never replaces a live recovery', async () => {
    const { vm, sessions, entry, client } = await play({ drops: [1100], fixedAt: 8000 })
    vm.entryFor = () => ({ ...entry(), cloud: { id: EID, online: false } })
    await advance(7500)
    vm.entryFor = entry
    await advance(3499)
    expect(sessions.every(s => s.way === 'lan')).toBe(true)
    await advance(20_000)
    expect(client.connection?.readyState).toBe(1)
    expect(sessions.every(s => s.way === 'lan')).toBe(true)
  })
})

describe('KAN-14567: time off a failed way', () => {
  it('KAN-14567: a proven cloud or a different printer does not forgive LAN, and vice versa', () => {
    const waits = new AutoRouteWaits()
    const now = Date.now()
    for (const route of ['lan', 'cloud', 'ble'] as const) {
      expect(waits.failed(EID, route, now)).toBe(30_000)
      expect(waits.waiting(EID.toUpperCase(), route, now + 29_999)).toBe(true)
      expect(waits.waiting(EID, route, now + 30_000)).toBe(false)
      expect(waits.waiting(OTHER_EID, route, now)).toBe(false)
    }
    waits.clear(EID, 'cloud')
    waits.clear(OTHER_EID)
    expect(waits.failed(EID, 'lan', now + 30_000)).toBe(60_000)
    expect(waits.failed(EID, 'cloud', now + 30_000)).toBe(30_000)
    expect(waits.failed(EID, 'ble', now + 30_000)).toBe(60_000)
    waits.clear(EID.toUpperCase())
    expect(waits.waiting(EID, 'lan', now + 30_000)).toBe(false)
    expect(waits.failed(EID, 'ble', now + 30_000)).toBe(30_000)
  })

  it('KAN-14567: bounded spread at every step, even after the ten minute ceiling', () => {
    const waits = new AutoRouteWaits()
    for (const normal of [30, 60, 120, 240, 480, 600, 600]) {
      vi.mocked(Math.random).mockReturnValueOnce(0).mockReturnValueOnce(0.9999)
      const low = waits.failed(EID, 'lan', Date.now())
      const high = waits.failed(OTHER_EID, 'lan', Date.now())
      expect(low).toBe(normal * 900)
      expect(high).toBeGreaterThan(low)
      expect(high).toBeLessThanOrEqual(Math.min(600_000, normal * 1_100))
    }
  })

  it('KAN-14567: no immediate return to the advertising LAN that Auto just left', async () => {
    const { sessions, wires } = await play({ drops: [1100], advertised: true })
    await advance(140_000)
    const cloud = sessions.find(s => s.way === 'cloud')!
    expect(cloud).toBeDefined()
    expect(cloud.end).toBeUndefined()
    const probes = wires.filter(w => w.way === 'lan' && w.at > cloud.at)
    expect(probes.length).toBe(2)
    expect(probes[0].at - cloud.at).toBeGreaterThanOrEqual(30_000)
    expect(probes[1].at - probes[0].at).toBeGreaterThanOrEqual(60_000)
  })
})

describe('KAN-14567: only the socket can vouch for a local upgrade', () => {
  it('KAN-14567: a cloud retry loop also paces discovery without a local alternative', async () => {
    const { report, sessions } = await play({ start: 'cloud', drops: [], cloudDrops: 1500 })
    await advance(TEN_MINUTES)
    expect(sessions.length).toBeGreaterThan(3)
    expect(report().searches).toBeLessThanOrEqual(22)
  })

  for (const lasts of [50, 1000, 1100, 1500, 3000, 10_000]) {
    it(`KAN-14567: no page switch to a socket that closes at ${lasts} ms`, async () => {
      const { sessions, wires } = await play({ start: 'cloud', advertised: true, drops: [lasts] })
      await advance(60_000)
      expect(wires.filter(w => w.way === 'lan')).toHaveLength(2)
      expect(sessions).toEqual([{ at: 0, way: 'cloud' }])
    })
  }
})

describe('KAN-14567: what earns the move off cloud', () => {
  for (const via of [undefined, 'secure', 'wt'] as const) {
    it(`KAN-14567: ${via ?? 'direct'} waits for two answers on one live socket, then releases its probe`, async () => {
      const { sessions, wires, messages } = await play({ start: 'cloud', advertised: true, via, drops: [] })
      await advance(15_999)
      expect(sessions).toEqual([{ at: 0, way: 'cloud' }])
      const probe = wires.find(w => w.way === 'lan')!
      expect(probe).toBeDefined()
      expect(probe.socket.readyState).toBe(1)
      await advance(1)
      expect(messages.filter(m => m.socket === probe.socket).map(m => [m.at, m.method])).toEqual([
        [4000, 'server.info'], [16_000, 'server.info']
      ])
      expect(probe.socket.readyState).toBe(3)
      expect(sessions).toEqual([{ at: 0, end: 16_000, way: 'cloud' }, { at: 16_000, way: 'lan' }])
    })

    it(`KAN-14567: ${via ?? 'direct'} refuses another printer before sending anything on its socket`, async () => {
      const { wires, sessions } = await play({ start: 'cloud', advertised: true, via, drops: [], identity: OTHER_EID })
      await advance(30_000)
      expect(sessions).toEqual([{ at: 0, way: 'cloud' }])
      expect(wires).toHaveLength(1)
    })

    it(`KAN-14567: ${via ?? 'direct'} losing the probe leaves the original cloud session and the mode alone`, async () => {
      const { sessions, wires } = await play({ start: 'cloud', advertised: true, via, drops: [1100] })
      await advance(45_000)
      expect(wires.filter(w => w.way === 'lan')).toHaveLength(2)
      expect(sessions).toEqual([{ at: 0, way: 'cloud' }])
      expect(routeMode(EID)).toBe('auto')
    })
  }

  for (const badSocket of ['pending', 'silent', 'stale', 'error'] as const) {
    it(`KAN-14567: ${badSocket} socket cannot earn a handover or hang the next probe`, async () => {
      const { sessions, wires } = await play({ start: 'cloud', advertised: true, drops: [], badSocket })
      await advance(60_000)
      const local = wires.filter(w => w.way === 'lan')
      expect(local).toHaveLength(2)
      expect(local[0].socket.readyState).toBe(3)
      expect(sessions).toEqual([{ at: 0, way: 'cloud' }])
    })
  }
})

function barrier () {
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  return { wait, release }
}

/** A real press and the production fan-out. Only the transports at the very last step are fakes.
 * Hold every answer back until we see all the sends, at the time of the press, on this printer's key. */
async function pressStop (card?: Parameters<typeof cardStopTarget>[0], bound?: { lan: PrinterTransport, cloud: PrinterTransport }) {
  useStopRoutes(stopRoutes)
  const answer = barrier()
  const sends: unknown[] = []
  const sent = async (way: string, key: string | null | undefined, path: string) => {
    sends.push([way, key, path, elapsed()])
    await answer.wait
    return new Response(JSON.stringify({ result: 'ok' }))
  }
  const held = (id: string, way: string): PrinterTransport => ({
    fetch: async (path, init, _progress, sending) => {
      sending?.()
      return sent(init?.method === 'POST' ? way : 'wrong method', id, path)
    },
    openWebSocket: vi.fn(),
    close: vi.fn()
  })
  if (bound) {
    expect(wt.heldLanSession(EID)).toBe(bound.lan)
    expect(await relay.heldConnection(EID)).toBe(bound.cloud)
    bound.lan.fetch = held(EID, 'lan').fetch
    bound.cloud.fetch = held(EID, 'held').fetch
  } else vi.spyOn(relay, 'heldConnection').mockImplementation(id => id === EID ? Promise.resolve(held(id, 'held')) : null)
  vi.spyOn(endpoint, 'cloudRouteOpen').mockImplementation(key => key === EID)
  vi.spyOn(relay, 'accessForStop').mockImplementation(async id => ({ printer_id: id, relay_url: '' } as never))
  if (!bluetooth.wantsBluetoothFor(EID)) vi.spyOn(bluetooth, 'backgroundBluetoothFor').mockImplementation(key => key === EID)
  vi.spyOn(iroh, 'postOnce').mockImplementation(async (_, id, route, path, _signal, sending) => {
    sending?.()
    return sent(route, id, path)
  })
  if (!bound) vi.spyOn(wt, 'heldLanSession').mockImplementation(id => id === EID ? held(id, 'lan') : null)
  const at = elapsed()
  const target = card ? cardStopTarget(card, card.name, store) : openPrinter(store)
  expect(target?.id).toBe(EID)
  const real = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url === local.apiUrl + '/printer/emergency_stop' && init?.method === 'POST') return sent('address', target?.id, '/printer/emergency_stop')
    return real(url, init)
  })
  const outcome = sendStop(target)
  try {
    await advance(0)
    const ways = ['lan', 'cloud', 'bluetooth', 'held']
    if (target?.apiUrl === local.apiUrl) ways.push('address')
    expect(sends).toEqual(expect.arrayContaining(ways.map(way => [way, EID, '/printer/emergency_stop', at])))
  } finally {
    answer.release()
    await advance(0)
    vi.stubGlobal('fetch', real)
  }
  expect(await outcome).toBe('stopped')
}

describe('KAN-14566 and KAN-14567: a stop during Auto', () => {
  for (const [phase, at] of [['grace', 2500], ['settling', 3500], ['repeated drops', 7500], ['proving cloud', 9500]] as const) {
    it(`KAN-14566: stop at once on every bound way during ${phase}`, async () => {
      const { sessions, vm } = await play({ drops: [1100] })
      await advance(at)
      if (phase === 'proving cloud') expect(vm.trial?.to).toBe('cloud')
      else {
        expect(sessions[sessions.length - 1].way).toBe('lan')
        expect(vm.pendingMove?.to).toBe('cloud')
      }
      await pressStop()
    })
  }

  for (const [phase, at] of [['settling', 3000], ['local trial', 9500], ['proving LAN', 18_000]] as const) {
    it(`KAN-14567: stop at once on every bound way during ${phase}`, async () => {
      const { sessions, vm, wires } = await play({ start: 'cloud', advertised: true, drops: [] })
      await advance(at)
      if (phase === 'proving LAN') expect(vm.trial?.to).toBe('lan')
      if (phase === 'local trial') expect(wires[1].socket.readyState).toBe(1)
      await pressStop()
      if (phase === 'local trial') {
        expect(wires[1].socket.readyState).toBe(3)
        await advance(12_000)
        expect(sessions).toEqual([{ at: 0, way: 'cloud' }])
      }
    })
  }

  for (const at of [6000, 45_000, 115_000, 240_000, 480_000]) {
    it(`KAN-14567: stop at once on every bound way during backoff at ${at} ms`, async () => {
      const { vm } = await play({ start: 'cloud', advertised: true, drops: [1100] })
      await advance(at)
      expect(vm.routeWaits.waiting(EID, 'lan', Date.now())).toBe(true)
      await pressStop()
    })
  }

  for (const [to, surface] of [['cloud', 'page'], ['lan', 'page'], ['cloud', 'card'], ['lan', 'card'], ['ble', 'page'], ['ble', 'card']] as const) {
    it(`KAN-14567: stop at once on every bound way from the ${surface} inside the change to ${to}`, async () => {
      const hold = barrier()
      const changing = vi.fn(async (way: Way | 'ble') => { if (way === to) await hold.wait })
      const run: Run = to === 'lan' ? { start: 'cloud', advertised: true, drops: [] } : { drops: [1100] }
      const { vm } = await play({ ...run, changing })
      if (to === 'ble') {
        vi.spyOn(bluetooth, 'bluetoothDeviceFor').mockReturnValue(fakePrinter().device)
        vm.availability = () => ({ lan: false, cloud: false, ble: true })
      }
      try {
        await advance(to === 'lan' ? 16_100 : 8100)
        expect(changing).toHaveBeenCalledWith(to)
        expect(vm.moving?.to).toBe(to)
        await pressStop(surface === 'card' ? vm.entryFor(EID) : undefined)
      } finally {
        hold.release()
        await advance(0)
      }
      expect(vm.trial?.to).toBe(to)
    })
  }
})

describe('KAN-14567: the person has priority', () => {
  for (const way of ['lan', 'cloud', 'ble'] as const) {
    it(`KAN-14567: a held ${way} starts in the tick of the press, even under backoff`, async () => {
      const { entry, vm, sessions } = await play({ start: way === 'lan' ? 'cloud' : 'lan', advertised: true, drops: [] })
      vm.routeWaits.failed(EID, way, Date.now())
      vm.moveNotBefore[EID] = Date.now() + TEN_MINUTES
      const device = {}
      const used = vi.spyOn(bluetooth, 'useBluetoothFor').mockImplementation(() => {})
      vi.spyOn(relay, 'rememberBluetoothOnly').mockImplementation(() => {})
      const at = elapsed()
      const opening = vm.preferCardRoute({ ...entry(), nearby: { device } }, way)
      await advance(0)
      expect(routeMode(EID)).toBe(way)
      if (way === 'ble') expect(used).toHaveBeenCalledWith(EID, device)
      expect(sessions[1]).toMatchObject({ way: way === 'lan' ? 'lan' : 'cloud', at })
      await opening
      await advance(70_000)
      expect(sessions).toHaveLength(2)
    })
  }

  for (const change of ['choice', 'another open', 'account', 'network', 'destroy'] as const) {
    it(`KAN-14567: a ${change} cancels a trial, leaving the page and the new choice alone`, async () => {
      const { sessions, wires, component } = await play({ start: 'cloud', advertised: true, drops: [] })
      const generation = currentPrinterGeneration()
      await advance(7000)
      expect(currentPrinterGeneration()).toBe(generation)
      expect(wires[1].socket.readyState).toBe(1)
      const account = cloudState.account
      try {
        if (change === 'choice') chooseRouteMode(EID, 'cloud')
        if (change === 'another open') {
          noteOpenStarted()
          expect(wires[1].socket.readyState).toBe(3)
        }
        if (change === 'account') cloudState.account = { id: OTHER_EID } as never
        if (change === 'network') window.dispatchEvent(new Event('online'))
        if (change === 'destroy') component.destroy()
        await advance(1000)
        expect(wires[1].socket.readyState).toBe(3)
        await advance(8500)
        expect(sessions).toEqual([{ at: 0, way: 'cloud' }])
      } finally {
        cloudState.account = account
      }
    })
  }

  it('KAN-14567: a press on a different row during the trial frees both rows when it finishes', async () => {
    const { vm, sessions } = await play({ start: 'cloud', advertised: true, drops: [] })
    await advance(7000)
    expect(vm.busyKey).toBe(EID)
    const other = mount(Banner, { mocks: { $store: store } })
    try {
      await (other.vm as any).run(OTHER_EID, async () => true)
      await advance(1000)
      expect(vm.busyKey).toBeNull()
      expect((other.vm as any).busyKey).toBeNull()
      expect(sessions).toEqual([{ at: 0, way: 'cloud' }])
    } finally {
      other.destroy()
    }
  })

  for (const from of ['screen', 'opening', 'problem'] as const) {
    it(`KAN-14567: Try again on the ${from} clears only this printer's waits before opening`, async () => {
      const { vm, entry } = await play({ start: 'cloud', advertised: true, drops: [50] })
      await advance(7000)
      expect(vm.routeWaits.waiting(EID, 'lan', Date.now())).toBe(true)
      vm.routeWaits.failed(OTHER_EID, 'lan', Date.now())
      vm.moveNotBefore[EID] = Date.now() + TEN_MINUTES
      const opened = vi.fn(() => {
        expect(vm.routeWaits.waiting(EID, 'lan', Date.now())).toBe(false)
        expect(vm.moveNotBefore[EID]).toBeUndefined()
        return Promise.resolve(true)
      })
      if (from === 'screen') {
        const c = { activeInstance: local, $socket: { retryPending: true, retryNow: opened } }
        const options = (ReconnectMixin as unknown as { options: { methods: { tryNow: () => Promise<void> } } }).options
        await options.methods.tryNow.call(c)
      } else if (from === 'opening') {
        vi.spyOn(pages, 'openPrinterAt').mockImplementation(opened)
        const options = (PrinterOpening as unknown as { options: { methods: { retry: () => void } } }).options
        options.methods.retry.call({ wanted: { id: EID }, slug: '' })
      } else {
        vm.routeProblemEntry = entry()
        vm.routeProblem = { auto: true }
        vm.openEntry = opened
        await vm.onProblemChoice('retry')
      }
      expect(opened).toHaveBeenCalledOnce()
      expect(vm.routeWaits.waiting(OTHER_EID, 'lan', Date.now())).toBe(true)
      expect(routeMode(EID)).toBe('auto')
    })
  }

  it('KAN-14567: the late secure name worker leaves an established cloud to Auto', async () => {
    const { sessions, wires } = await play({ start: 'cloud', drops: [] })
    const real = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(real).mockImplementationOnce(async () => {
      await new Promise(resolve => setTimeout(resolve, 1500))
      return new Response('{}')
    }))
    const answer = connectInPlace({ printerId: EID, label: 'M1', name: secureName, headStart: true })
    await advance(15_000)
    expect(await answer).toMatchObject({ ok: false, why: 'slow' })
    expect(wires).toHaveLength(1)
    expect(sessions).toEqual([{ at: 0, way: 'cloud' }])
  })
})

describe('KAN-14566 and KAN-14567: boundaries between looks', () => {
  it('KAN-14566: even a stable socket lost just before the next look gets a full 15 seconds', async () => {
    const { client, report } = await play({ drops: [] })
    await advance(60_950)
    client.reconnectEnabled = false
    client.connection?.close()
    await advance(50)
    expect(autoRetry.current?.secondsLeft).toBe(15)
    await advance(14_949)
    expect(autoRetry.current?.secondsLeft).toBe(1)
    expect(report().changes).toBe(0)
    await advance(1000)
    expect(report().changes).toBe(1)
  })

  it('KAN-14566: a laptop sleeping during a deferred look wakes with fresh grace', async () => {
    const { client, vm, report } = await play({ drops: [700], fixedAt: 1000 })
    await advance(3100)
    expect(vm.lastLook?.deferredAt).toBeDefined()
    vi.setSystemTime(Date.now() + 60_000)
    client.reconnectEnabled = false
    client.connection?.close()
    await advance(14_999)
    expect(report().changes).toBe(0)
    await advance(1000)
    expect(report().changes).toBe(1)
  })

  it('KAN-14567: healthy LAN can replace a repeatedly dropping cloud', async () => {
    const { sessions } = await play({ start: 'cloud', advertised: true, drops: [], cloudDrops: 1500 })
    await advance(60_000)
    expect(sessions[sessions.length - 1].way).toBe('lan')
    expect(sessions.filter(s => s.way === 'lan')).toHaveLength(1)
  })

  it('KAN-14567: a stop releases a pending local handshake and does not count as a failed way', async () => {
    const { vm, wires } = await play({ start: 'cloud', advertised: true, drops: [], badSocket: 'pending' })
    await advance(5100)
    expect(wires[1].socket.readyState).toBe(0)
    await pressStop()
    expect(wires[1].socket.readyState).toBe(3)
    expect(vm.routeWaits.waiting(EID, 'lan', Date.now())).toBe(false)
  })

  it('KAN-14567: a stop also goes at once while the moved-to page awaits its own socket', async () => {
    const { vm } = await play({ drops: [], advertised: true, start: 'cloud' })
    await advance(15_500)
    const hold = barrier()
    vi.mocked(httpClientActions.accessOneshotTokenGet).mockImplementation(async () => {
      await hold.wait
      return { data: { result: null } } as never
    })
    try {
      await advance(1000)
      expect(vm.awaitingLive[EID]?.to).toBe('lan')
      await pressStop()
    } finally {
      hold.release()
      await advance(0)
    }
  })

  it('KAN-14567: a local trial cancelled by a new open leaves no new wait', async () => {
    const { vm } = await play({ start: 'cloud', advertised: true, drops: [] })
    await advance(9000)
    noteOpenStarted()
    await advance(1000)
    expect(vm.routeWaits.waiting(EID, 'lan', Date.now())).toBe(false)
    expect(vm.moveNotBefore[EID]).toBeUndefined()
  })
})

describe('KAN-14566: the clock phase and a persistent secure name', () => {
  for (const drops of [[50], [1000], [1100], [1500], [3000], [10_000], [50, 50, 1100]]) {
    for (const retry of [0, 0.999, 'varying'] as const) {
      it(`KAN-14566: secure LAN with ${drops.join('/')} ms drops and ${retry} jitter settles on cloud`, async () => {
        let seed = 14566
        vi.mocked(Math.random).mockImplementation(() => {
          seed = (seed * 16807) % 2147483647
          return retry === 'varying' ? seed / 2147483647 : retry
        })
        const { sessions, report } = await play({ drops, via: 'secure' })
        await advance(TEN_MINUTES)
        expect(sessions[sessions.length - 1].way).toBe('cloud')
        expect(report().working).toBeLessThanOrEqual(50_000)
        expect(report().changes).toBe(1)
        expect(report().searches).toBeLessThanOrEqual(22)
      })
    }
  }
})

describe('KAN-14567: the final decision still belongs to the normal opener', () => {
  for (const why of ['dropped', 'busy', 'different', 'manual', 'stop'] as const) {
    it(`KAN-14567: ${why} at the final identity check leaves cloud up`, async () => {
      const { wires, sessions } = await play({ start: 'cloud', advertised: true, drops: [] })
      await advance(15_500)
      const gate = barrier()
      const real = globalThis.fetch
      const identity = vi.fn(async () => {
        await gate.wait
        return new Response(JSON.stringify({ result: { endpoint_id: why === 'different' ? OTHER_EID : EID } }))
      })
      vi.stubGlobal('fetch', async (url: string, init: RequestInit) =>
        url.endsWith('/server/muon/identity') ? identity() : real(url, init))
      let busy = false
      try {
        await advance(600)
        expect(identity).toHaveBeenCalledOnce()
        if (why === 'dropped') wires[1].socket.close()
        if (why === 'busy') {
          noteAction(1)
          busy = true
        }
        if (why === 'manual') chooseRouteMode(EID, 'cloud')
        if (why === 'stop') await pressStop()
        gate.release()
        await advance(0)
        expect(wires[1].socket.readyState).toBe(3)
        expect(sessions).toEqual([{ at: 0, way: 'cloud' }])
      } finally {
        gate.release()
        if (busy) noteAction(-1)
      }
    })
  }

  it('KAN-14567: a changed address still goes through the normal mismatch handling without replacing the page', async () => {
    const different = vi.spyOn(activation, 'noteDifferentPrinter').mockImplementation(() => {})
    const { wires, sessions } = await play({ start: 'cloud', advertised: true, drops: [], identity: OTHER_EID })
    await advance(6000)
    expect(different).toHaveBeenCalledWith('M1', EID, location.hostname, OTHER_EID, null, true)
    expect(wires).toHaveLength(1)
    expect(sessions).toEqual([{ at: 0, way: 'cloud' }])
  })

  it('KAN-14567: no trial for mismatched origins, socket parameters or a plain address on a secure page', async () => {
    const { wires } = await play({ start: 'cloud', drops: [] })
    const take = vi.fn(async () => true)
    const check = (socketUrl: string) => tryLocalUpgrade(EID, { ...local, socketUrl }, new AbortController(), () => true, take)
    const secure = secureInstance(secureName, 'M1', EID)!
    expect(await check(secure.socketUrl)).toBe(false)
    expect(await check(local.socketUrl + '?x')).toBe(false)
    vi.stubGlobal('location', new URL(secure.apiUrl))
    expect(await check(local.socketUrl)).toBe(false)
    expect(take).not.toHaveBeenCalled()
    expect(wires).toHaveLength(1)
  })
})

describe('KAN-14567: answering the page matters even when a secure name stays listed', () => {
  for (const failed of ['name', 'socket'] as const) {
    it(`KAN-14567: an unanswered ${failed} does not keep taking the next turn ahead of cloud`, async () => {
      const { sessions, client } = await play({ via: 'secure', drops: [] })
      await advance(60_000)
      client.reconnectEnabled = false
      client.connection?.close()
      if (failed === 'name') {
        vi.stubGlobal('fetch', async () => { throw new TypeError() })
      } else {
        vi.stubGlobal('WebSocket', class extends EventTarget {
          readyState = 0
          close () { this.readyState = 3 }
        })
      }
      await advance(failed === 'name' ? 25_000 : 40_000)
      expect(sessions.map(s => s.way)).toEqual(['lan', 'cloud'])
      await advance(20_000)
      expect(sessions[1].end).toBeUndefined()
    })
  }
})

describe('KAN-14567: pressing Prefer on a selected route', () => {
  for (const way of ['lan', 'cloud'] as const) {
    it(`KAN-14567: choosing ${way} again during its own reconnect starts immediately`, async () => {
      const { client, vm, entry, sessions } = await play({ start: way, advertised: false, drops: [] })
      const selected = { ...entry(), active: way === 'lan' ? 'local' : 'cloud', host: location.host }
      await advance(30_000)
      client.connection?.close()
      await advance(500)
      vm.routeWaits.failed(EID, way, Date.now())
      const at = elapsed()
      const opening = vm.preferCardRoute(selected, way)
      await advance(0)
      expect(routeMode(EID)).toBe(way)
      expect(sessions[1]).toMatchObject({ way, at })
      await opening
      await vm.preferCardRoute(selected, way)
      await advance(5000)
      expect(sessions).toHaveLength(2)
    })
  }

  it('KAN-14567: a LAN press takes over a live trial and no later timer reopens it', async () => {
    const { vm, entry, sessions, wires } = await play({ start: 'cloud', advertised: true, drops: [] })
    await advance(6500)
    const opening = vm.preferCardRoute(entry(), 'lan')
    await advance(0)
    expect(routeMode(EID)).toBe('lan')
    expect(sessions[1]).toMatchObject({ way: 'lan', at: 6500 })
    expect(wires[1].socket.readyState).toBe(3)
    await opening
    await advance(60_000)
    expect(sessions).toHaveLength(2)
    expect(sessions[1].end).toBeUndefined()
  })
})

describe.each(['success', 'failure'])('KAN-14567: a late cloud %s after a newer decision', outcome => {
  for (const change of ['retry', 'choice', 'network', 'account'] as const) {
    it(`KAN-14567: changing ${change} during a cloud dial cannot inherit its late failure`, async () => {
      const { vm } = await play({ drops: [1100] })
      const gate = barrier()
      const account = cloudState.account
      const borrow = vi.mocked(borrowCloudPrinter).getMockImplementation()!
      const close = vi.fn()
      vi.mocked(borrowCloudPrinter).mockImplementationOnce(async id => {
        await gate.wait
        if (outcome === 'failure') throw new Error('grant failed')
        return { ...await borrow(id), close }
      })
      try {
        await advance(8100)
        expect(vm.moving?.to).toBe('cloud')
        if (change === 'retry') retryAuto(EID)
        if (change === 'choice') chooseRouteMode(EID, 'lan')
        if (change === 'network') window.dispatchEvent(new Event('online'))
        if (change === 'account') cloudState.account = { id: OTHER_EID } as never
        await Vue.nextTick()
        await advance(0)
        expect.soft(openInFlight()).toBe(false)
        expect.soft(activationState.switching).toBeNull()
        gate.release()
        await advance(0)
        if (outcome === 'success') expect(close).toHaveBeenCalled()
        expect(config.apiUrl).not.toBe(MANAGED_API_URL)
        expect(vm.routeWaits.waiting(EID, 'cloud', Date.now())).toBe(false)
        expect(vm.moveNotBefore[EID]).toBeUndefined()
      } finally {
        gate.release()
        cloudState.account = account
      }
    })
  }
})

describe('KAN-14566 and KAN-14567: a press while the local way is still unbound', () => {
  for (const via of [undefined, 'secure'] as const) {
    it(`KAN-14567: stop during the first identity read over ${via ?? 'direct'} cancels the late trial`, async () => {
      const { vm, sessions, wires, messages } = await play({ start: 'cloud', advertised: true, via, drops: [] })
      const gate = barrier()
      const real = globalThis.fetch
      const read = vi.fn(async () => {
        await gate.wait
        return new Response(JSON.stringify({ result: { endpoint_id: EID } }))
      })
      vi.stubGlobal('fetch', async (url: string, init: RequestInit) =>
        url.endsWith('/server/muon/identity') ? read() : real(url, init))
      let afterPress = 0
      try {
        await advance(4100)
        expect(read).toHaveBeenCalledOnce()
        expect(vm.moving?.to).toBe('lan')
        expect(wires).toHaveLength(1)
        await pressStop()
        // The stop may start its own connection while the identity answer is withheld.
        afterPress = wires.length
      } finally {
        gate.release()
        await advance(0)
      }
      expect(wires).toHaveLength(afterPress)
      expect(messages.map(m => m.method)).not.toContain('server.info')
      expect(sessions).toEqual([{ way: 'cloud', at: 0 }])
      expect(vm.routeWaits.waiting(EID, 'lan', Date.now())).toBe(false)
    })
  }

  for (const [badSocket, at] of [['silent', 4100], ['stale', 16_100]] as const) {
    it(`KAN-14567: a stop does not wait for a ${badSocket} answer to server.info`, async () => {
      const { messages, wires, vm } = await play({ start: 'cloud', advertised: true, drops: [], badSocket })
      await advance(at)
      const probe = wires[1].socket
      expect(probe.readyState).toBe(1)
      await pressStop()
      expect(probe.readyState).toBe(3)
      expect(messages.filter(m => m.socket === probe).map(m => m.method)).toEqual(
        badSocket === 'silent' ? ['server.info'] : ['server.info', 'server.info'])
      expect(vm.routeWaits.waiting(EID, 'lan', Date.now())).toBe(false)
    })
  }

  for (const via of ['wt', 'secure'] as const) {
    it(`KAN-14567: during ${via} proof the stop uses every bound way and never the trial`, async () => {
      const { messages, wires, sessions } = await play({ start: 'cloud', advertised: true, via, drops: [] })
      // KAN-14567: install the previous transports before proof. Read the production registries at dispatch.
      const make = () => ({ fetch: vi.fn(), openWebSocket: vi.fn(), close: vi.fn() })
      const lan = make()
      wt.holdLanSession(EID, lan)
      vi.spyOn(transports, 'createPrinterTransportForSelection').mockResolvedValueOnce(make())
      const cloud = await relay.cloudPrinterConnection(EID)
      const binding = vi.spyOn(wt, 'holdLanSession')
      const drop = vi.spyOn(relay, 'dropCloudConnection')
      await advance(7000)
      expect(binding).not.toHaveBeenCalled()
      expect(drop).not.toHaveBeenCalled()
      const trial = wires[1].socket
      expect(wt.heldLanSession(EID)).toBe(lan)
      expect(cloud.close).not.toHaveBeenCalled()
      expect(trial.readyState).toBe(1)
      await pressStop(undefined, { lan, cloud })
      expect(trial.readyState).toBe(3)
      if (via === 'wt') {
        const candidate = await vi.mocked(wtOpen.dialForOpen).mock.results[0].value
        expect(candidate.fetch).toHaveBeenCalledTimes(1)
        expect(candidate.fetch).toHaveBeenCalledWith('/server/muon/identity')
        expect(candidate.close).toHaveBeenCalled()
      }
      expect(messages.filter(m => m.socket === trial).map(m => m.method)).toEqual(['server.info'])
      expect(sessions).toEqual([{ way: 'cloud', at: 0 }])
    })
  }

  it('KAN-14566: a stop goes out during the extra chance for the current address', async () => {
    const { client, vm } = await play({ advertised: true, drops: [] })
    await advance(60_000)
    const retry = barrier()
    vi.mocked(httpClientActions.accessOneshotTokenGet).mockImplementation(async () => {
      await retry.wait
      return { data: { result: null } } as never
    })
    try {
      client.connection?.close()
      await advance(2000)
      expect(vm.hereSince).toBeGreaterThan(0)
      await pressStop()
    } finally {
      retry.release()
      await advance(0)
    }
  })

  it('KAN-14567: a stop goes out during the hold after the cloud failed to answer', async () => {
    const { vm } = await play({ drops: [1100] })
    vm.openAuto = vi.fn(async () => false)
    await advance(8100)
    expect(vm.routeWaits.waiting(EID, 'cloud', Date.now())).toBe(true)
    expect(vm.moveNotBefore[EID]).toBeGreaterThan(Date.now())
    await pressStop()
  })
})

describe('KAN-14567: interruptions before a takeover', () => {
  for (const phase of ['quick', 'probe', 'dial'] as const) {
    for (const change of ['network', 'destroy', 'account', 'printer', 'page', 'retry'] as const) {
      it(`KAN-14567: ${change} frees the hosted ${phase} without waiting for its answer`, async () => {
        const { vm, component, wires } = await play({ start: 'cloud', via: phase === 'dial' ? 'wt' : 'secure', advertised: true, drops: [] })
        const gate = barrier()
        const close = vi.fn()
        const original = globalThis.fetch
        const account = cloudState.account
        let signal: AbortSignal | null | undefined
        let calls = 0
        if (phase === 'dial') {
          vi.mocked(wtOpen.dialForOpen).mockImplementationOnce(async () => {
            calls++
            await gate.wait
            return { close } as never
          })
        } else {
          vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
            if (++calls === (phase === 'quick' ? 1 : 3)) {
              signal = init.signal
              await gate.wait
            }
            return original(url, init)
          })
        }
        try {
          await advance(4100)
          expect(openInFlight()).toBe(true)
          expect(calls).toBe(phase === 'probe' ? 3 : 1)
          if (change === 'network') window.dispatchEvent(new Event('online'))
          if (change === 'destroy') component.destroy()
          if (change === 'account') cloudState.account = { id: OTHER_EID } as never
          if (change === 'printer') noteOpenStarted()
          if (change === 'page') noteAllPrinters()
          if (change === 'retry') retryAuto(EID)
          if (change === 'network') expect.soft(openInFlight()).toBe(false)
          await advance(0)
          expect.soft(openInFlight()).toBe(false)
          expect.soft(vm.busyKey).toBeNull()
          if (phase !== 'dial') expect.soft(signal?.aborted).toBe(true)
          gate.release()
          await advance(0)
          if (phase === 'dial') expect(close).toHaveBeenCalledOnce()
          expect(calls).toBe(phase === 'probe' ? 3 : 1)
          expect(wires).toHaveLength(1)
        } finally {
          gate.release()
          cloudState.account = account
          await advance(0)
        }
      })
    }
  }

  it('KAN-14567: a hosted LAN press takes the row from Auto in the same tick', async () => {
    const { vm, sessions, wires, entry } = await play({ start: 'cloud', via: 'secure', advertised: true, drops: [] })
    await advance(6500)
    expect(vm.busyKey).toBe(EID)
    const opening = vm.preferCardRoute(entry(), 'lan')
    await advance(0)
    expect(routeMode(EID)).toBe('lan')
    expect(sessions[1]).toMatchObject({ way: 'lan', at: 6500 })
    expect(wires[1].socket.readyState).toBe(3)
    await opening
    await advance(60_000)
    expect(sessions).toHaveLength(2)
    expect(sessions[1].end).toBeUndefined()
  })

  for (const to of ['cloud', 'ble'] as const) {
    for (const work of ['pause', 'start', 'upload', 'console', 'stop'] as const) {
      it(`KAN-14567: ${work} during the ${to} grant keeps the recovered page`, async () => {
        const { vm, client, sessions } = await play({ drops: [1100] })
        if (to === 'ble') {
          vi.spyOn(bluetooth, 'bluetoothDeviceFor').mockReturnValue(fakePrinter().device)
          vm.availability = () => ({ lan: false, cloud: false, ble: true })
        }
        const gate = barrier()
        const borrow = vi.mocked(borrowCloudPrinter).getMockImplementation()!
        vi.mocked(borrowCloudPrinter).mockImplementationOnce(async id => {
          await gate.wait
          return borrow(id)
        })
        try {
          await advance(8100)
          expect(vm.moving?.to).toBe(to)
          if (work === 'stop') await pressStop()
          if (work === 'upload') store.commit('files/setUpdateFileUpload', { filepath: 'test' })
          if (work === 'start') store.commit('wait/setAddWait', 'printStart')
          if (work === 'console' || work === 'pause') client.requests.push({ method: work === 'pause' ? 'printer.print.pause' : 'printer.gcode.script' } as never)
          gate.release()
          await advance(0)
          expect(sessions.every(s => s.way === 'lan')).toBe(true)
          expect(config.apiUrl).toBe(local.apiUrl)
          expect(vm.routeWaits.waiting(EID, to, Date.now())).toBe(false)
        } finally {
          gate.release()
          client.requests = []
          if (work === 'upload') store.commit('files/setRemoveFileUpload', 'test')
          if (work === 'start') store.commit('wait/setRemoveWait', 'printStart')
          await advance(0)
        }
      })
    }
  }
})

describe('KAN-14566 and KAN-14567: choosing a working way', () => {
  for (const from of ['lan', 'cloud'] as const) {
    it(`KAN-14567: losing ${from} makes the other way eligible despite a ten minute wait`, async () => {
      const { client, vm, sessions } = await play({ start: from, drops: [], advertised: from === 'cloud' })
      await advance(2000)
      const other = from === 'cloud' ? 'lan' : 'cloud'
      for (let i = 0; i < 6; i++) vm.routeWaits.failed(EID, other, Date.now())
      client.reconnectEnabled = false
      client.connection?.close()
      await advance(30_000)
      expect(sessions.at(-1)?.way).toBe(other)
      expect(sessions.at(-1)?.end).toBeUndefined()
    })
  }

  for (const from of ['cloud', 'plain', 'wt'] as const) {
    it(`KAN-14567: the late name worker cannot bypass Auto on ${from}`, async () => {
      const { vm, client, wires } = await play({ start: from === 'cloud' ? 'cloud' : 'lan', drops: [] })
      if (from === 'wt') store.commit('config/setInitApiConfig', { ...local, apiUrl: WT_API_URL })
      vm.routeWaits.failed(EID, 'lan', Date.now())
      const real = globalThis.fetch
      vi.stubGlobal('fetch', vi.fn(real).mockImplementationOnce(async () => {
        await new Promise(resolve => setTimeout(resolve, 1500))
        return new Response('{}')
      }))
      const answer = connectInPlace({ printerId: EID, label: 'M1', name: secureName, headStart: true })
      if (from === 'cloud') {
        client.reconnectEnabled = false
        client.connection?.close()
        // Managed sockets have their own retry callback. Keep this one between retries.
        client.releaseTransportSocket()
      }
      await advance(14_000)
      expect(await answer).toMatchObject({ ok: false, why: 'slow' })
      expect(wires).toHaveLength(1)
    })
  }

  it('KAN-14567: the named socket fails but pinned WebTransport proves itself beside cloud', async () => {
    const { sessions, wires } = await play({ start: 'cloud', via: 'secure', both: true, advertised: true, drops: [50], fixedAt: 4050 })
    await advance(16_049)
    expect(wires[1].socket.readyState).toBe(3)
    expect(wtOpen.dialForOpen).toHaveBeenCalledOnce()
    expect(sessions).toEqual([{ at: 0, way: 'cloud' }])
    await advance(1)
    expect(config.apiUrl).toBe(WT_API_URL)
    expect(sessions[1]).toMatchObject({ at: 16_050, way: 'lan' })
  })

  it('KAN-14566: repeated cloud losses give Bluetooth its turn and leave it up', async () => {
    const run = { start: 'cloud', cloudDrops: 3000, drops: [] } as Run
    const { vm } = await play(run)
    const borrow = vi.mocked(borrowCloudPrinter).getMockImplementation()!
    vi.mocked(borrowCloudPrinter).mockImplementation(async id => {
      if (bluetooth.wantsBluetoothFor(id)) run.cloudDrops = undefined
      return borrow(id)
    })
    vi.spyOn(bluetooth, 'bluetoothDeviceFor').mockReturnValue(fakePrinter().device)
    const opened = vi.spyOn(vm, 'openAuto')
    await advance(18_000)
    expect(opened).toHaveBeenCalledOnce()
    expect(vm.currentRoute(EID)).toBe('ble')
    expect(vm.routeWaits.waiting(EID, 'cloud', Date.now())).toBe(true)
    await pressStop()
  })

  it('KAN-14567: a backward step preserves only the remaining wait and discovery interval', async () => {
    const { vm, searches, wires } = await play({ start: 'cloud', drops: [], advertised: true })
    await advance(2000)
    vm.routeWaits.failed(EID, 'lan', Date.now())
    vm.noteAutoRetry(EID, true)
    noteRelayLost(EID)
    await advance(5000)
    vi.setSystemTime(Date.now() - 3600_000)
    vm.autoTick()
    await advance(24_000)
    expect(vm.routeWaits.waiting(EID, 'lan', Date.now())).toBe(true)
    await advance(5000)
    expect(vm.mayAutoRetry(EID)).toBe(true)
    expect(vm.availability(EID).cloud).toBe(true)
    expect(wires).toHaveLength(2)
    expect(searches).toHaveLength(2)
  })

  for (const phase of ['trial', 'awaiting', 'recovery'] as const) {
    it(`KAN-14567: the ${phase} deadline survives a backward step`, async () => {
      const { vm, client } = await play({ drops: [] })
      await advance(2000)
      const now = Date.now()
      if (phase === 'trial') vm.trial = { key: EID, to: 'lan', since: now }
      else {
        client.reconnectEnabled = false
        client.connection?.close()
        await advance(0)
        if (phase === 'awaiting') {
          Vue.set(vm.awaitingLive, EID, { to: 'lan', at: now })
          Vue.set(vm.moveNotBefore, EID, now + 30_000)
        } else vm.noteMoveResult(EID, 'lan', false, true)
      }
      vi.setSystemTime(now - 3600_000)
      await advance(33_000)
      if (phase === 'recovery') expect(vm.trial?.to).toBe('cloud')
      else expect(vm.trial).toBeNull()
      expect(vm.awaitingLive[EID]).toBeUndefined()
      if (phase === 'recovery') expect(vm.currentRoute(EID)).toBe('cloud')
    })
  }

  for (const via of ['card', 'action', 'sheet'] as const) {
    it(`KAN-14567: Use Auto from the ${via} clears this printer's waits`, async () => {
      const { vm, entry } = await play({ start: 'cloud', drops: [] })
      chooseRouteMode(EID, 'cloud')
      vm.routeWaits.failed(EID, 'lan', Date.now())
      vm.routeWaits.failed(OTHER_EID, 'lan', Date.now())
      if (via === 'card') vm.preferCardRoute(entry(), 'auto')
      if (via === 'action') await vm.onAction({ ...entry(), active: 'cloud' }, 'connect-auto')
      if (via === 'sheet') {
        vm.heldLost = { id: EID, route: 'cloud' }
        await vm.chooseAfterLoss('auto')
      }
      expect(routeMode(EID)).toBe('auto')
      expect(vm.routeWaits.waiting(EID, 'lan', Date.now())).toBe(false)
      expect(vm.routeWaits.waiting(OTHER_EID, 'lan', Date.now())).toBe(true)
    })
  }
})

/** Keep the real pin, page, Auto and stop registries. Fake the named Iroh dial below the HTTP adapter. */
function relayTrial (fault = '') {
  cloudState.config = { relay_url: location.origin, authority_key: '', orchestrator_id: '' }
  const answer = barrier()
  const dial = barrier()
  if (fault !== 'late dial') dial.release()
  const close = vi.fn()
  const fetch = vi.fn(async () => {
    await answer.wait
    if (fault === 'denied') throw Object.assign(new Error('denied'), { kind: 'refused' })
    const result = fault === 'invalid' ? {} : { klippy_state: 'ready', endpoint_id: fault === 'wrong answer' ? OTHER_EID : EID }
    return { status: fault === 'refused' ? 403 : 200, headers: [], body: new TextEncoder().encode(JSON.stringify({ result })) }
  })
  const connect = vi.fn(async () => {
    await dial.wait
    return {
      printerId: () => fault === 'wrong key' ? OTHER_EID : EID,
      currentPath: fault === 'legacy' ? undefined : () => fault === 'pinned' || (fault === 'path lost' && fetch.mock.calls.length) ? 'bluetooth' : 'cloud',
      fetch,
      close
    }
  })
  vi.spyOn(iroh, 'browserEndpoint').mockResolvedValue({ connect } as never)
  vi.spyOn(endpoint, 'cloudRouteOpen').mockReturnValue(true)
  const grant = { printer_id: fault === 'wrong grant' ? OTHER_EID : EID, relay_url: location.origin } as never
  const ask = vi.spyOn(relay, 'requestAccess').mockResolvedValue(grant)
  return { answer, dial, close, fetch, connect, ask, grant }
}

describe('KAN-14567: prove the relay beside Bluetooth', () => {
  it('KAN-14567: without a relay config the grant cannot start a trial beside Bluetooth', async () => {
    const { vm, client } = await play({ start: 'cloud', drops: [] })
    bluetooth.useBluetoothFor(EID, fakePrinter().device)
    const old = client.connection
    const trial = relayTrial()
    cloudState.config = null
    trial.answer.release()
    await advance(4500)
    expect(trial.ask).toHaveBeenCalledOnce()
    expect(iroh.browserEndpoint).not.toHaveBeenCalled()
    expect(trial.connect).not.toHaveBeenCalled()
    expect(client.connection).toBe(old)
    expect(vm.currentRoute(EID)).toBe('ble')
  })

  for (const fault of ['silent', 'late', 'late dial', 'denied', 'refused', 'wrong key', 'wrong grant', 'wrong answer', 'invalid', 'pinned', 'legacy', 'path lost']) {
    it(`KAN-14567: ${fault} relay leaves the radio open and earns the cloud wait`, async () => {
      const { vm, client, sessions } = await play({ start: 'cloud', drops: [] })
      bluetooth.useBluetoothFor(EID, fakePrinter().device)
      const old = client.connection
      const trial = relayTrial(fault)
      const drop = vi.spyOn(relay, 'dropCloudConnection')
      await advance(4500)
      expect(trial.ask).toHaveBeenCalledOnce()
      expect(client.connection).toBe(old)
      expect(bluetooth.wantsBluetoothFor(EID)).toBe(true)
      if (['silent', 'late', 'late dial'].includes(fault)) {
        expect(vm.moving?.to).toBe('cloud')
        await advance(activation.REMOTE_OPEN_TIMEOUT_MS)
        expect(openInFlight()).toBe(false)
        if (fault !== 'late dial') expect(trial.close).toHaveBeenCalledOnce()
      }
      trial.dial.release()
      if (fault !== 'silent') trial.answer.release()
      await advance(0)
      if (fault === 'wrong grant') expect(trial.connect).not.toHaveBeenCalled()
      else expect(trial.close).toHaveBeenCalledOnce()
      if (fault === 'wrong key' || fault === 'late dial') expect(trial.fetch).not.toHaveBeenCalled()
      expect(drop).not.toHaveBeenCalled()
      expect(old?.readyState).toBe(1)
      expect(vm.currentRoute(EID)).toBe('ble')
      expect(vm.routeWaits.waiting(EID, 'cloud', Date.now())).toBe(true)
      expect(activationState.error).toBeNull()
      expect(vm.routeProblem).toBeFalsy()
      expect(sessions).toEqual([{ way: 'cloud', at: 0 }])
    })
  }

  for (const change of ['pause', 'start', 'upload', 'page', 'printer', 'account', 'stop', 'success', 'lost radio']) {
    it(`KAN-14567: ${change} during the unbound relay read`, async () => {
      const { vm, client, sessions, messages } = await play({ start: 'cloud', drops: [] })
      bluetooth.useBluetoothFor(EID, fakePrinter().device)
      const account = cloudState.account
      const old = client.connection
      const trial = relayTrial()
      const make = () => ({ fetch: vi.fn(), openWebSocket: vi.fn(), close: vi.fn() })
      const lan = make()
      wt.holdLanSession(EID, lan)
      vi.spyOn(transports, 'createPrinterTransportForSelection').mockResolvedValueOnce(make())
      const cloud = await relay.cloudPrinterConnection(EID)
      try {
        await advance(4500)
        expect(trial.connect).toHaveBeenCalledWith(EID, 'cloud')
        expect(trial.fetch.mock.calls.map(c => c.slice(0, 2))).toEqual([['GET', '/server/info']])
        expect(client.connection).toBe(old)
        expect(vm.currentRoute(EID)).toBe('ble')
        expect(await relay.heldConnection(EID)).toBe(cloud)
        if (change === 'pause') client.requests.push({ method: 'printer.print.pause' } as never)
        if (change === 'start') store.commit('wait/setAddWait', 'printStart')
        if (change === 'upload') store.commit('files/setUpdateFileUpload', { filepath: 'test' })
        if (change === 'page') noteAllPrinters()
        if (change === 'printer') cloudState.activePrinterId = OTHER_EID
        if (change === 'account') cloudState.account = { id: OTHER_EID } as never
        if (change === 'lost radio') bluetooth.noteBluetoothDropped(EID, 'lost')
        if (change === 'stop') {
          const at = elapsed()
          await pressStop(undefined, { lan, cloud })
          expect(messages.some(m => m.method === 'printer.emergency_stop' && m.at === at && m.socket === old)).toBe(true)
        }
        if (['page', 'account', 'printer', 'stop'].includes(change)) {
          await advance(0)
          expect(openInFlight()).toBe(false)
          expect(trial.close).toHaveBeenCalledOnce()
        }
        trial.answer.release()
        await advance(0)
        expect(trial.close).toHaveBeenCalledOnce()
        expect(trial.fetch).toHaveBeenCalledOnce()
        expect(activationState.switching).toBeNull()
        expect(openInFlight()).toBe(false)
        if (change === 'success' || change === 'lost radio') {
          expect(vm.currentRoute(EID)).toBe('cloud')
          expect(sessions).toHaveLength(2)
          expect(cloud.close).toHaveBeenCalledOnce()
        } else {
          expect(client.connection).toBe(old)
          expect(old?.readyState).toBe(1)
          expect(cloud.close).not.toHaveBeenCalled()
          expect(bluetooth.wantsBluetoothFor(EID)).toBe(true)
          expect(vm.routeWaits.waiting(EID, 'cloud', Date.now())).toBe(false)
        }
      } finally {
        cloudState.account = account
        client.requests = []
        if (change === 'upload') store.commit('files/setRemoveFileUpload', 'test')
        if (change === 'start') store.commit('wait/setRemoveWait', 'printStart')
        trial.answer.release()
        await advance(0)
      }
    })
  }

  it('KAN-14567: a person choosing cloud skips the Auto proof', async () => {
    const { vm, entry } = await play({ start: 'cloud', drops: [] })
    bluetooth.useBluetoothFor(EID, fakePrinter().device)
    const trial = relayTrial()
    const opening = vm.connectCloud(entry(), 'relay')
    await advance(0)
    expect(vm.currentRoute(EID)).toBe('cloud')
    expect(trial.connect).not.toHaveBeenCalled()
    expect(await opening).toBe(true)
  })
})

describe('KAN-14567: the live radio during a relay upgrade', () => {
  for (const change of ['pause', 'choice', 'destroy', 'stop', 'answer'] as const) {
    it(`KAN-14567: ${change} while Bluetooth still owns the page and its grant is pending`, async () => {
      const { vm, entry, component, sessions, client } = await play({ start: 'cloud', drops: [] })
      const device = fakePrinter().device
      bluetooth.useBluetoothFor(EID, device)
      const gate = barrier()
      vi.spyOn(endpoint, 'cloudRouteOpen').mockReturnValue(true)
      const trial = relayTrial()
      trial.answer.release()
      const ask = trial.ask.mockImplementation(async () => {
        await gate.wait
        return trial.grant
      })
      const drop = vi.spyOn(relay, 'dropCloudConnection')
      try {
        await advance(4500)
        expect(ask).toHaveBeenCalledOnce()
        expect(vm.currentRoute(EID)).toBe('ble')
        if (change === 'pause') client.requests.push({ method: 'printer.print.pause' } as never)
        if (change === 'choice') vm.preferCardRoute({ ...entry(), active: 'cloud', nearby: { device } }, 'ble')
        if (change === 'destroy') component.destroy()
        if (change === 'stop') await pressStop()
        gate.release()
        await advance(0)
        if (change === 'answer') {
          expect(vm.currentRoute(EID)).toBe('cloud')
          expect(sessions).toHaveLength(2)
        } else {
          expect(drop).not.toHaveBeenCalled()
          expect(vm.currentRoute(EID)).toBe('ble')
          expect(sessions).toEqual([{ way: 'cloud', at: 0 }])
        }
      } finally {
        client.requests = []
        gate.release()
        await advance(0)
      }
    })
  }
})

describe('KAN-14567: other automatic radio openings', () => {
  for (const how of ['return', 'remake'] as const) {
    it(`KAN-14567: an upload during a radio ${how} leaves the page alone`, async () => {
      const { vm, sessions } = await play({ start: 'cloud', drops: [] })
      bluetooth.useBluetoothFor(EID, fakePrinter().device)
      chooseRouteMode(EID, 'ble')
      await Vue.nextTick()
      const gate = barrier()
      const borrow = vi.mocked(borrowCloudPrinter).getMockImplementation()!
      vi.mocked(borrowCloudPrinter).mockImplementationOnce(async id => {
        await gate.wait
        return borrow(id)
      })
      bluetooth.noteBluetoothDropped(EID, 'lost')
      vm.mayRemake = () => how === 'remake'
      try {
        if (how === 'return') vm.tryBluetoothAgain(EID, true)
        await advance(500)
        expect(vm.busyKey).toBe(EID)
        store.commit('files/setUpdateFileUpload', { filepath: 'test' })
        gate.release()
        await advance(0)
        expect(sessions).toEqual([{ way: 'cloud', at: 0 }])
        expect(openInFlight()).toBe(false)
      } finally {
        gate.release()
        store.commit('files/setRemoveFileUpload', 'test')
        await advance(0)
      }
    })
  }
})

describe('KAN-14567: the last check belongs to activation', () => {
  for (const to of ['cloud', 'ble'] as const) {
    it(`KAN-14567: a pause after the ${to} grant keeps the LAN socket that recovered`, async () => {
      const { vm, sessions, client } = await play({ drops: [1100], fixedAt: 8100 })
      if (to === 'ble') {
        vi.spyOn(bluetooth, 'bluetoothDeviceFor').mockReturnValue(fakePrinter().device)
        vm.availability = () => ({ lan: false, cloud: false, ble: true })
      }
      const gate = barrier()
      const fetch = vi.fn(async () => {
        await gate.wait
        return Response.json({ result: { klippy_state: 'ready' } })
      })
      const borrow = vi.mocked(borrowCloudPrinter).getMockImplementation()!
      vi.mocked(borrowCloudPrinter).mockImplementationOnce(async id => ({ ...await borrow(id), fetch }))
      try {
        await advance(11_000)
        expect(fetch).toHaveBeenCalledWith('/server/info')
        const recovered = client.connection!
        expect(recovered.readyState).toBe(1)
        const pause = { method: 'printer.print.pause' } as never
        client.requests.push(pause)
        gate.release()
        await advance(0)
        expect(client.connection).toBe(recovered)
        expect(client.requests).toContain(pause)
        expect(sessions.at(-1)?.end).toBeUndefined()
        expect(bluetooth.wantsBluetoothFor(EID)).toBe(false)
      } finally {
        gate.release()
        client.requests = []
        await advance(0)
      }
    })
  }

  it('KAN-14567: an online event during page load still judges the installed LAN socket', async () => {
    const gate = barrier()
    const changing = async (way: Way | 'ble') => { if (way === 'lan') await gate.wait }
    const { vm } = await play({ start: 'cloud', advertised: true, drops: [], changing })
    await advance(16_100)
    window.dispatchEvent(new Event('online'))
    gate.release()
    await advance(0)
    expect(vm.trial?.to).toBe('lan')
  })

  it('KAN-14567: destruction during the last pinned identity read releases the trial and its activation', async () => {
    const { wires, component } = await play({ start: 'cloud', via: 'wt', advertised: true, drops: [] })
    const gate = barrier()
    await advance(5000)
    const candidate = await vi.mocked(wtOpen.dialForOpen).mock.results[0].value
    candidate.fetch.mockImplementationOnce(async () => {
      await gate.wait
      return new Response(JSON.stringify({ result: { endpoint_id: EID } }))
    })
    try {
      await advance(11_100)
      expect(activation.openUnderWay()).toBe(true)
      component.destroy()
      await advance(0)
      expect(activation.openUnderWay()).toBe(false)
      expect(wires[1].socket.readyState).toBe(3)
      expect(candidate.close).toHaveBeenCalled()
    } finally {
      gate.release()
      await advance(0)
    }
    expect(config.apiUrl).toBe(MANAGED_API_URL)
  })
})

describe('KAN-14567: interrupted Bluetooth retries', () => {
  it.each(['leaving', 'stop'])('KAN-14567: %s during a silent radio answer clears the silence watch', async change => {
    const { vm, component } = await play({ start: 'cloud', drops: [] })
    const gate = barrier()
    const borrow = vi.mocked(borrowCloudPrinter).getMockImplementation()!
    vi.mocked(borrowCloudPrinter).mockImplementationOnce(async id => ({
      ...await borrow(id),
      fetch: async () => { await gate.wait; return new Response('{}') }
    }))
    bluetooth.useBluetoothFor(EID, fakePrinter().device)
    chooseRouteMode(EID, 'ble')
    await Vue.nextTick()
    const start = vi.spyOn(globalThis, 'setInterval')
    const clear = vi.spyOn(globalThis, 'clearInterval')
    try {
      vm.tryBluetoothAgain(EID, true)
      await advance(100)
      const watch = start.mock.calls.findIndex(call => call[1] === 250)
      expect(watch).toBeGreaterThanOrEqual(0)
      if (change === 'leaving') component.destroy()
      else await pressStop()
      await advance(0)
      expect(clear).toHaveBeenCalledWith(start.mock.results[watch].value)
      expect(activationState.switching).toBeNull()
    } finally {
      gate.release()
      await advance(0)
    }
  })

  it('KAN-14567: another page ends the wait between Bluetooth retries', async () => {
    const { vm } = await play({ start: 'cloud', drops: [] })
    bluetooth.useBluetoothFor(EID, fakePrinter().device)
    chooseRouteMode(EID, 'ble')
    await Vue.nextTick()
    vm.mayRemake = () => true
    const call = vi.spyOn(vm, 'connectCloud').mockResolvedValue(false)
    bluetooth.noteBluetoothDropped(EID, 'lost')
    await advance(100)
    expect(call).toHaveBeenCalledOnce()
    expect(vm.remaking).not.toBeNull()
    await pressStop()
    expect(vm.remaking).not.toBeNull()
    noteAllPrinters()
    await advance(0)
    expect(vm.remaking).toBeNull()
    await advance(8000)
    expect(call).toHaveBeenCalledOnce()
  })

  it('KAN-14567: Connect on local network on the hosted dropped sheet supersedes Auto', async () => {
    const { vm, client, sessions } = await play({ start: 'cloud', drops: [], via: 'secure', advertised: true })
    vm.availability = () => ({ lan: true, cloud: false, ble: false })
    bluetooth.useBluetoothFor(EID, fakePrinter().device)
    bluetooth.noteBluetoothDropped(EID, 'lost')
    client.connection?.close()
    client.releaseTransportSocket()
    const gate = barrier()
    const original = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(original).mockImplementationOnce(async () => {
      await gate.wait
      return new Response('{}')
    }))
    try {
      await advance(4500)
      expect(vm.droppedSheet?.choices[0].id).toBe('lan')
      expect(vm.busyKey).toBe(EID)
      const opening = vm.choose('lan')
      await advance(0)
      expect(routeMode(EID)).toBe('lan')
      expect(sessions.at(-1)).toMatchObject({ way: 'lan', at: 4500 })
      await opening
    } finally {
      gate.release()
      await advance(0)
    }
  })
})

describe('KAN-14567: recovered sessions during automatic fallback', () => {
  for (const to of ['cloud', 'ble'] as const) {
    it.each(['refused', 'denied', 'invalid', 'wrong key'])(`KAN-14567: %s ${to} answer cannot replace recovered LAN`, async fault => {
      const { vm, client } = await play({ drops: [1100], fixedAt: 8100 })
      if (to === 'ble') {
        vi.spyOn(bluetooth, 'bluetoothDeviceFor').mockReturnValue(fakePrinter().device)
        vm.availability = () => ({ lan: false, cloud: false, ble: true })
      }
      const gate = barrier()
      const fetch = vi.fn(async () => {
        await gate.wait
        if (fault === 'denied') throw Object.assign(new Error('denied'), { kind: 'refused' })
        if (fault === 'wrong key') return Response.json({ result: { klippy_state: 'ready', endpoint_id: OTHER_EID } })
        return new Response('{}', { status: fault === 'refused' ? 403 : 200 })
      })
      const borrow = vi.mocked(borrowCloudPrinter).getMockImplementation()!
      vi.mocked(borrowCloudPrinter).mockImplementationOnce(async id => ({ ...await borrow(id), fetch }))
      await advance(11_000)
      expect(fetch).toHaveBeenCalledWith('/server/info')
      const recovered = client.connection!
      expect(recovered.readyState).toBe(1)
      gate.release()
      await advance(0)
      expect(recovered.readyState).toBe(1)
      expect(client.connection).toBe(recovered)
      expect(vm.currentRoute(EID)).toBe('lan')
    })
  }

  it('KAN-14567: cloud recovery during Bluetooth preparation keeps its shared transport', async () => {
    const { vm, client, entry } = await play({ start: 'cloud', drops: [] })
    const gate = barrier()
    const held = { fetch: vi.fn(), openWebSocket: vi.fn(), close: vi.fn() }
    vi.spyOn(transports, 'createPrinterTransportForSelection').mockResolvedValueOnce(held)
    await relay.cloudPrinterConnection(EID)
    const release = vi.spyOn(bluetooth, 'releaseBluetoothLink').mockReturnValueOnce(gate.wait)
    client.connection!.close()
    await advance(0)
    const { move, finish } = vm.startMove(EID, 'ble')
    try {
      const opening = vm.connectCloud(entry(), fakePrinter().device, true, false, move.controller)
      await advance(0)
      expect(release).toHaveBeenCalledOnce()
      await advance(2500)
      const recovered = client.connection!
      expect(recovered.readyState).toBe(1)
      gate.release()
      await advance(0)
      await opening
      expect(held.close).not.toHaveBeenCalled()
      expect(client.connection).toBe(recovered)
      expect(vm.currentRoute(EID)).toBe('cloud')
    } finally {
      gate.release()
      finish()
    }
  })
})

// KAN-14835: work can begin after the background trial's first successful answer. A print is not such work (KAN-14760, below):
// it runs in the printer, and no connection carries it.
it.each(['upload', 'stop'])('KAN-14835: a %s during the named trial keeps its cloud socket', async work => {
  const { sessions, wires } = await play({ start: 'cloud', advertised: true, drops: [], via: 'secure' })
  await advance(6000)
  expect(wires[1].socket.readyState).toBe(1)
  try {
    if (work === 'upload') store.commit('files/setUpdateFileUpload', { filepath: 'test' })
    if (work === 'stop') {
      // The default wire never acknowledges stops. It is deliberately closed by
      // the stop itself. Here the session answers, like the other ways.
      const socket = wires[0].socket
      const send = socket.send.bind(socket)
      vi.spyOn(socket, 'send').mockImplementation(data => {
        send(data)
        const { method, id } = JSON.parse(data)
        if (method === 'printer.emergency_stop') {
          setTimeout(() => {
            socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ jsonrpc: '2.0', id, result: 'ok' }) }))
          }, 0)
        }
      })
      await pressStop()
    }
    await advance(11000)
    expect(sessions).toHaveLength(1)
    expect(sessions[0]).toMatchObject({ way: 'cloud' })
    expect(sessions[0].end).toBeUndefined()
    expect(wires[1].socket.readyState).toBe(3)
  } finally {
    if (work === 'upload') store.commit('files/setRemoveFileUpload', 'test')
  }
})

// KAN-14835: a silent session is retired by the stop itself. Its replacement is the relay again. The next trial comes beside
// that one when it did before (KAN-14760): the press has ended by then, and one that has not holds it off (below).
it('KAN-14835: a silent stop socket reconnects to the relay, and the next trial costs it nothing', async () => {
  const { sessions, wires } = await play({ start: 'cloud', advertised: true, drops: [], via: 'secure' })
  await advance(6000)
  await pressStop()
  expect(stopRunning()).toBe(false)
  await advance(9500)
  expect(sessions.map(s => s.way)).toEqual(['cloud', 'cloud'])
  expect(wires.filter(w => w.way === 'lan' && w.at > 6000).map(w => w.at)).toEqual([10_000])
})

// KAN-14760: a relay that has just answered says nothing of the name. The lost local connection keeps its whole grace, as
// before: a short gap in the Wi-Fi is no reason to leave it, and Safari and Firefox don't come back by themselves.
it.each(['relay', 'old', 'bluetooth'])('KAN-14835: a dropped name and a %s answer on the open page', async evidence => {
  const { sessions, client } = await play({ drops: [], via: 'secure' })
  await advance(2000)
  const previous = cloudState.status[EID]
  try {
    client.connection?.close()
    await advance(1)
    cloudState.status[EID] = {
      reachable: true,
      via: evidence === 'bluetooth' ? 'bluetooth' : 'relay',
      updatedAt: Date.now() - (evidence === 'old' ? 2000 : 0)
    }
    await advance(1000)
    expect(sessions.map(s => s.way)).toEqual(['lan'])
    // It comes back by itself, in its grace.
    await advance(19_000)
    expect(sessions.map(s => s.way)).toEqual(['lan', 'lan'])
  } finally {
    if (previous) cloudState.status[EID] = previous
    else delete cloudState.status[EID]
  }
})

// KAN-14760: Auto changes over exactly as it did before a print was looked at. The browser cases' mock printer always prints; the
// simulation above never did, so a hold on a printing page was red there and green here.
describe.each(['standby', 'printing', 'paused'])('KAN-14760: a printer that says %s changes nothing about Auto', state => {
  let before: unknown
  const say = (payload: unknown) => store.commit('printer/setSocketNotify', { key: 'print_stats', payload })
  beforeEach(() => {
    before = store.state.printer.printer.print_stats
    say({ ...before as object, state })
  })
  afterEach(() => { say(before) })

  it('KAN-14760: LAN proves itself beside the relay and takes the page over at the same moment', async () => {
    const { sessions, wires } = await play({ start: 'cloud', advertised: true, via: 'secure', drops: [] })
    await advance(16_000)
    expect(wires.filter(w => w.way === 'lan').map(w => w.at)).toEqual([4000, 16_000])
    expect(sessions).toEqual([{ at: 0, end: 16_000, way: 'cloud' }, { at: 16_000, way: 'lan' }])
  })

  it('KAN-14760: a LAN that keeps dropping is tried again on the same times, and never costs the relay', async () => {
    const { sessions, wires } = await play({ start: 'cloud', advertised: true, drops: [1100] })
    await advance(45_000)
    expect(wires.filter(w => w.way === 'lan').map(w => w.at)).toEqual([4000, 39_000])
    expect(sessions).toEqual([{ at: 0, way: 'cloud' }])
  })

  it('KAN-14760: Bluetooth goes back to the relay when that is there again', async () => {
    const { vm, sessions } = await play({ start: 'cloud', drops: [] })
    bluetooth.useBluetoothFor(EID, fakePrinter().device)
    const trial = relayTrial()
    trial.answer.release()
    await advance(5500)
    expect(trial.ask).toHaveBeenCalledOnce()
    expect(vm.currentRoute(EID)).toBe('cloud')
    expect(sessions).toHaveLength(2)
  })

  it('KAN-14760: a stop ends the trial in its own turn, goes every way at once, and the next trial comes when it did', async () => {
    const { sessions, wires } = await play({ start: 'cloud', advertised: true, drops: [], badSocket: 'pending' })
    await advance(5100)
    const trial = wires[1].socket
    expect(trial.readyState).toBe(0)
    await pressStop()
    expect(trial.readyState).toBe(3)
    await advance(12_000)
    // Not the socket the stop may open for itself in the tick of the press.
    expect(wires.filter(w => w.way === 'lan' && w.at !== 5100).map(w => w.at)).toEqual([4000, 10_000])
    expect(sessions.filter(s => s.way === 'lan')).toEqual([])
  })
})

it('KAN-14760: a print begun during the trial does not keep the page on the relay', async () => {
  const { sessions } = await play({ start: 'cloud', advertised: true, drops: [], via: 'secure' })
  await advance(6000)
  const stats = store.state.printer.printer.print_stats
  store.commit('printer/setSocketNotify', { key: 'print_stats', payload: { ...stats, state: 'printing' } })
  try {
    await advance(10_000)
    expect(sessions).toEqual([{ at: 0, end: 16_000, way: 'cloud' }, { at: 16_000, way: 'lan' }])
  } finally { store.commit('printer/setSocketNotify', { key: 'print_stats', payload: stats }) }
})

// What holds a working route while a stop is being sent is the running press itself, for as long as it runs.
it('KAN-14760: no trial starts beside a stop that is still being sent, and one starts once it has ended', async () => {
  const { sessions, wires } = await play({ start: 'cloud', advertised: true, drops: [] })
  const press = {}
  running.add(press)
  try {
    await advance(12_000)
    expect(wires.filter(w => w.way === 'lan')).toEqual([])
    expect(sessions).toEqual([{ at: 0, way: 'cloud' }])
  } finally { running.delete(press) }
  await advance(4000)
  expect(wires.filter(w => w.way === 'lan')).toHaveLength(1)
})
