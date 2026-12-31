import Vue from 'vue'
import { enableAutoDestroy, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import BluetoothFallbackBanner from '../BluetoothFallbackBanner.vue'
import SetupWifiSteps from '@/components/muon-setup/SetupWifiSteps.vue'
import SetupStepCard from '@/components/muon-setup/SetupStepCard.vue'
import { setupHolds } from '@/services/muon-setup/connection'
import SetupStop from '@/components/muon-setup/SetupStop.vue'
import network from '@/services/muon-setup/__tests__/fixtures/state.02-network-phone-driver.json'
import networks from '@/services/muon-setup/__tests__/fixtures/networks.eu-unit.json'
import * as setup from '@/services/muon-setup/state'
import * as activation from '@/services/muon-cloud/activate'
import * as discovery from '@/services/muon-cloud/discovery'
import * as identity from '@/services/muon-cloud/identity-check'
import { fakePrinter } from '@/services/muon-ble/__tests__/fakes'
import { noteBluetoothDropped, stopUsingBluetoothFor, useBluetoothFor } from '@/services/muon-ble/link'
import { chooseRouteMode } from '@/services/muon-cloud/route-choice'
import { localSession } from '@/services/muon-cloud/local-session'
import { cloudState } from '@/services/muon-cloud/state'
import { MANAGED_API_URL } from '@/services/muon-cloud/origin'
import { WebSocketClient } from '@/plugins/socketClient'
import { appInit } from '@/init'
import router from '@/router'
import { nothingAnswers } from '../../../../tests/unit/nothing-answers'

nothingAnswers()
enableAutoDestroy(afterEach)
vi.mock('@/init', () => ({
  appInit: vi.fn(async apiConfig => {
    setup.resetSetupState()
    return { apiConfig, apiConnected: true }
  })
}))

const id = 'ab'.repeat(32)
const printer = { name: 'Maple', endpointId: id, active: true, apiUrl: 'http://192.168.1.8', socketUrl: 'ws://192.168.1.8/websocket' }
const entry = { key: id, endpointId: id, name: printer.name, saved: [printer] }
const route = { name: 'new-printer', path: '/printers/new/8987', params: {} }
const socket = Vue.$socket

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(router, 'currentRoute', 'get').mockReturnValue(route as never)
  Object.assign(route, { name: 'new-printer', path: '/printers/new/8987', params: { id: '8987' } })
  setup.resetSetupState()
  setup.setupState.local.clientId = network.driver.client_id
  setup.setupState.state = JSON.parse(JSON.stringify(network))
  vi.spyOn(setup, 'resetSetupState')
  vi.spyOn(activation, 'activateLocalPrinter')
  vi.spyOn(discovery, 'discoverPrinters').mockResolvedValue(undefined)
  vi.spyOn(discovery, 'pageReach').mockResolvedValue('reached')
  vi.spyOn(identity, 'verifyLocalIdentity').mockResolvedValue({ verdict: 'match' })
  Vue.$socket = { close: vi.fn() } as never
})

afterEach(() => {
  Vue.$socket = socket
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.useRealTimers()
  setup.resetSetupState()
  stopUsingBluetoothFor(id)
  chooseRouteMode(id, 'auto')
  cloudState.activePrinterId = null
  localSession.instance = null
})

function banner (saved: boolean, connected = false) {
  const state = Vue.observable({
    config: { instances: saved ? [printer] : [], apiUrl: connected ? MANAGED_API_URL : printer.apiUrl },
    socket: { open: connected },
    printer: { printer: {} }
  })
  if (connected) cloudState.activePrinterId = id
  const vm = shallowMount(BluetoothFallbackBanner, {
    mocks: { $store: { state, getters: {} }, $filters: { prettyCase: String } },
    // An address the printer serves can be known by discovery alone.
    computed: {
      allEntries: () => [{
        ...entry,
        active: connected ? 'cloud' : 'local',
        section: saved ? 'local' : 'found',
        saved: state.config.instances,
        host: saved ? null : '192.168.1.8'
      }],
      lanTrials: () => true
    }
  }).vm as any
  vm.availability = () => ({ lan: true, cloud: false, ble: false })
  vm.localRouteFor = () => ({ kind: 'lan' })
  return vm
}

async function typing () {
  const steps = shallowMount(SetupWifiSteps, {
    propsData: { client: { options: async () => ({}), networks: async () => networks } },
    stubs: {
      SetupStepCard,
      PlainSendDialog: true,
      VTextField: {
        props: ['value'],
        template: '<input :value="value" @input="$emit(\'input\', $event.target.value)">'
      }
    },
    mocks: { $t: (key: string) => key }
  })
  await vi.advanceTimersByTimeAsync(0)
  await steps.find('[data-tid="wifi-HomeWiFi"]').trigger('click')
  const field = () => steps.find('[data-tid="wifi-password"]')
  await field().setValue('half')
  const input = field().element as HTMLInputElement
  return () => {
    expect(field().element).toBe(input)
    expect(input.value).toBe('half')
  }
}

it.each([true, false])('KAN-15312: 95 seconds typing on a new printer, another printer saved = %s', async saved => {
  banner(saved)
  const stillTyping = await typing()
  await vi.advanceTimersByTimeAsync(95000)
  expect(activation.activateLocalPrinter).not.toHaveBeenCalled()
  expect(appInit).not.toHaveBeenCalled()
  expect(setup.resetSetupState).not.toHaveBeenCalled()
  expect(discovery.discoverPrinters).not.toHaveBeenCalled()
  stillTyping()

  Object.assign(route, { name: 'Printers', path: '/', params: {} })
  await vi.advanceTimersByTimeAsync(1000)
  expect(discovery.discoverPrinters).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(5000)
  expect(activation.activateLocalPrinter).toHaveBeenCalledOnce()
  expect(appInit).toHaveBeenCalledOnce()
  expect(setup.resetSetupState).toHaveBeenCalledOnce()
})

it('KAN-15312: on /setup only a press opens the printer', async () => {
  Object.assign(route, { name: 'setup', path: '/setup', params: {} })
  const vm = banner(true)
  await vi.advanceTimersByTimeAsync(95000)
  expect(activation.activateLocalPrinter).not.toHaveBeenCalled()
  await vm.connectLocal(entry)
  expect(activation.activateLocalPrinter).toHaveBeenCalledOnce()
  expect(appInit).toHaveBeenCalledOnce()
  expect(setup.resetSetupState).toHaveBeenCalledOnce()
})

it('KAN-15312: a Bluetooth window keeps the page socket and its own retry after a loss', async () => {
  Object.assign(route, { name: 'Overview', path: '/maple', params: { printer: 'maple' } })
  const vm = banner(true, true)
  const move = vi.spyOn(vm, 'connectLocal').mockResolvedValue(false)
  const sheet = shallowMount(SetupStop, { propsData: { active: true, overPage: true } })
  const stillTyping = await typing()
  const client = new WebSocketClient({
    url: '',
    reconnectEnabled: true,
    holdRetry: () => setupHolds('reconnect'),
    store: { state: { socket: { open: true }, files: {} }, dispatch: vi.fn() } as never
  })
  Vue.$socket = client
  const live = Object.assign(new EventTarget(), { readyState: 1, close: vi.fn(), send: vi.fn() })
  const next = Object.assign(new EventTarget(), { readyState: 1, close: vi.fn(), send: vi.fn() })
  const retry = vi.fn(async () => next)
  client.adoptTransportSocket(live, retry)
  for (let second = 0; second < 95; second++) {
    live.dispatchEvent(new MessageEvent('message', { data: '{}' }))
    await vi.advanceTimersByTimeAsync(1000)
  }
  expect(move).not.toHaveBeenCalled()
  expect(live.close).not.toHaveBeenCalled()
  expect(client.connection).toBe(live)
  expect(retry).not.toHaveBeenCalled()
  vm.$store.state.socket.open = false
  live.dispatchEvent(new Event('close'))
  window.dispatchEvent(new Event('online'))
  await vi.advanceTimersByTimeAsync(100)
  expect(retry).toHaveBeenCalledOnce()
  expect(client.connection).toBe(next)
  vm.$store.state.socket.open = true
  expect(appInit).not.toHaveBeenCalled()
  expect(setup.resetSetupState).not.toHaveBeenCalled()
  stillTyping()
  sheet.destroy()
  await vi.advanceTimersByTimeAsync(6000)
  expect(move).toHaveBeenCalledOnce()
  client.close()
})

it('KAN-15312: a wake or a timer cannot retry a saved socket over set-up, Try again can', async () => {
  const client = new WebSocketClient({ url: printer.socketUrl, reconnectEnabled: true, holdRetry: () => setupHolds('reconnect'), store: null as never })
  const connect = vi.spyOn(client, 'connect').mockResolvedValue(undefined)
  client.reconnect()
  window.dispatchEvent(new Event('online'))
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.advanceTimersByTimeAsync(95000)
  expect(connect).not.toHaveBeenCalled()
  expect(client.nextRetryAt).toBeNull()
  expect(client.retryPending).toBe(true)
  client.retryNow()
  expect(connect).toHaveBeenCalledOnce()
  client.close()
})

it('KAN-15312: a window over the list holds a move already checking identity', async () => {
  Object.assign(route, { name: 'Printers', path: '/', params: {} })
  banner(true)
  let answer!: () => void
  vi.mocked(identity.verifyLocalIdentity).mockImplementationOnce(() => new Promise(resolve => {
    answer = () => resolve({ verdict: 'match' })
  }))
  await vi.advanceTimersByTimeAsync(5000)
  expect(identity.verifyLocalIdentity).toHaveBeenCalledOnce()
  const window = shallowMount(SetupStop, { propsData: { active: true, overPage: true } })
  answer()
  await vi.advanceTimersByTimeAsync(95000)
  expect(Vue.$socket.close).not.toHaveBeenCalled()
  expect(appInit).not.toHaveBeenCalled()
  await window.setProps({ active: false })
  await vi.advanceTimersByTimeAsync(5000)
  expect(appInit).toHaveBeenCalledOnce()
})

it('KAN-15312: only the lost radio link of the printer underneath can be remade', async () => {
  const vm = banner(true, true)
  const device = fakePrinter().device
  const dial = vi.spyOn(vm, 'connectCloud').mockResolvedValue(true)
  useBluetoothFor(id, device)
  noteBluetoothDropped(id, 'lost')
  await vm.retryRadio(id, entry, device)
  expect(dial).not.toHaveBeenCalled()
  Object.assign(route, { name: 'Overview', path: '/maple', params: { printer: 'maple' } })
  shallowMount(SetupStop, { propsData: { active: true, overPage: true } })
  await vm.retryRadio('other', entry, device)
  expect(dial).not.toHaveBeenCalled()
  await vm.retryRadio(id, entry, device)
  expect(dial).toHaveBeenCalledWith(entry, device, true, false, expect.objectContaining({ reconnect: true }))
})

it('KAN-15312: a Bluetooth return held until the next look retries only once', async () => {
  const vm = banner(true, true)
  const retry = vi.spyOn(vm, 'tryBluetoothAgain').mockResolvedValue(undefined)
  useBluetoothFor(id, fakePrinter().device)
  vm.mayRemake = () => false
  noteBluetoothDropped(id, 'lost')
  await Vue.nextTick()
  vm.radioOnAt = Date.now() + 1
  await Vue.nextTick()
  vm.radioOnAt++
  await vi.advanceTimersByTimeAsync(2000)
  expect(retry).not.toHaveBeenCalled()
  Object.assign(route, { name: 'Printers', path: '/', params: {} })
  await vi.advanceTimersByTimeAsync(1000)
  expect(retry).toHaveBeenCalledWith(id, true)
  route.name = 'new-printer'
  await vi.advanceTimersByTimeAsync(1000)
  route.name = 'Printers'
  await vi.advanceTimersByTimeAsync(1000)
  expect(retry).toHaveBeenCalledOnce()
})
