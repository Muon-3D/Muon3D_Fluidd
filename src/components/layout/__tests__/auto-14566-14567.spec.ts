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
import { appInit } from '@/init'
import store from '@/store'
import { EID, OTHER_EID } from '@/services/muon-ble/__tests__/fakes'
import { activateCloudPrinter, activationState } from '@/services/muon-cloud/activate'
import { discoverPrinters, instanceForHost } from '@/services/muon-cloud/discovery'
import { localSession } from '@/services/muon-cloud/local-session'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import { AutoRouteWaits, autoRetry, chooseRouteMode, noteUserOpen, routeMode } from '@/services/muon-cloud/route-choice'
import { borrowCloudPrinter, cloudState } from '@/services/muon-cloud/state'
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
  cloudDrops?: number
  fixedAt?: number
  power?: boolean
}
const TEN_MINUTES = 600_000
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

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(hour += 3_600_000)
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  start = Date.now()
  noteUserOpen(EID)
  chooseRouteMode(EID, 'auto')
  cloudState.activePrinterId = null
  activationState.error = null
  vi.mocked(discoverPrinters).mockClear()
  store.commit('config/setInitApiConfig', { apiUrl: '', socketUrl: '' })
  store.commit('socket/setReset')
  store.commit('socket/setApiConnected', false)
})

afterEach(async () => {
  wrapper?.destroy()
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
  const wires: Array<{ way: Way, at: number }> = []
  const powered = () => !run.power || elapsed() < OFF || elapsed() >= ON
  const searches: number[] = []
  vi.mocked(discoverPrinters).mockImplementation(async () => { searches.push(elapsed()) })

  let localOpens = 0
  class Wire extends EventTarget {
    readyState = 0
    constructor (readonly way: Way) {
      super()
      wires.push({ way, at: elapsed() })
      queueMicrotask(() => {
        if (this.readyState !== 0) return
        if (!powered()) return this.close()
        this.readyState = 1
        const duration = way === 'cloud' ? run.cloudDrops
          : run.drops.length && elapsed() < (run.fixedAt ?? Infinity) ? run.drops[localOpens++ % run.drops.length] : undefined
        if (duration) setTimeout(() => this.close(), duration)
        this.dispatchEvent(new Event('open'))
      })
    }

    send (data: string) {
      const { id, method } = JSON.parse(data)
      const result = method === 'server.muon.identity' ? { endpoint_id: EID } : { klippy_state: 'ready' }
      queueMicrotask(() => {
        if (this.readyState === 1) this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ jsonrpc: '2.0', result, id }) }))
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
    return new Response(JSON.stringify({ result: { endpoint_id: EID } }))
  })
  vi.spyOn(httpClientActions, 'accessOneshotTokenGet').mockImplementation(async () => {
    if (!powered()) throw new TypeError()
    return { data: { result: null } } as never
  })
  vi.mocked(borrowCloudPrinter).mockImplementation(async () => ({
    fetch: async () => new Response('{}'),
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
    url: local.socketUrl, reconnectEnabled: true, reconnectInterval: Globals.SOCKET_RETRY_DELAY,
    store: { state: store.state, dispatch } as never
  })
  Vue.$httpClient = { defaults: {} } as never
  vi.mocked(appInit).mockImplementation(async instance => {
    end()
    store.commit('config/setInitApiConfig', instance)
    return { apiConfig: instance, apiConnected: true, apiAuthenticated: true } as never
  })
  const entry = () => ({
    key: EID, name: 'M1', endpointId: EID, saved: [local],
    cloud: { id: EID, online: powered() },
    ...(run.advertised && powered() ? {
      host: location.host,
      lan: { endpointId: EID, host: location.host, aliases: [], health: { checkedAt: Date.now() } }
    } : {})
  })
  // The printer remains in the account even when its LAN advertisement disappears.
  const component = mount(Banner, {
    mocks: { $store: store, $filters: { prettyCase: (s: string) => s } },
    computed: { localOpenId: () => config.apiUrl === local.apiUrl ? EID : null }
  })
  wrapper = component
  const vm = component.vm as any
  vm.entryFor = entry
  cloudState.printersAsOf = Date.now()
  setInterval(() => { cloudState.printersAsOf = Date.now() }, 10_000)
  if (run.power) setTimeout(() => client.connection?.close(), OFF)
  if (run.start === 'cloud') await activateCloudPrinter(EID)
  else {
    store.commit('config/setInitApiConfig', local)
    await client.connect(local.socketUrl)
  }
  await advance(0)
  const report = () => {
    const from = run.power ? ON : 0
    const good = sessions.find(s => s.at >= from && (s.end ?? elapsed()) - s.at >= 15_000)
    const changes = sessions.filter((s, i) => i && sessions[i - 1].way !== s.way).length
    const recovered = run.fixedAt && sessions.find(s => s.way === 'lan' && s.at >= run.fixedAt!)?.at
    const summary = {
      working: good ? good.at - from : null, changes, searches: searches.length, recovered,
      local: wires.filter(w => w.way === 'lan').length, cloud: wires.filter(w => w.way === 'cloud').length
    }
    return summary
  }
  return { vm, client, sessions, searches, wires, report, entry, component }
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

describe('KAN-14566: where the 15 second grace starts again', () => {
  for (const how of ['one loss', 'two losses then a stable socket', 'Wi-Fi roam', 'sleep'] as const) {
    it(`KAN-14566: ${how} gets the full wait and no claim of repeated failure`, async () => {
      const { client, component, report } = await play({ drops: [] })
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
        if (how === 'sleep') vi.setSystemTime(Date.now() + 300_000)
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
