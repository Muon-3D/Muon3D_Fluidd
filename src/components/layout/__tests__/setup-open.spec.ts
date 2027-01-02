import Vue from 'vue'
import { enableAutoDestroy, mount, shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import BluetoothFallbackBanner from '../BluetoothFallbackBanner.vue'
import SetupWifiSteps from '@/components/muon-setup/SetupWifiSteps.vue'
import { loadWalk } from '@/components/muon-setup/load-walk'
import SetupStop from '@/components/muon-setup/SetupStop.vue'
import network from '@/services/muon-setup/__tests__/fixtures/state.02-network-phone-driver.json'
import networks from '@/services/muon-setup/__tests__/fixtures/networks.eu-unit.json'
import * as setup from '@/services/muon-setup/state'
import * as activation from '@/services/muon-cloud/activate'
import * as discovery from '@/services/muon-cloud/discovery'
import * as identity from '@/services/muon-cloud/identity-check'
import { localSession } from '@/services/muon-cloud/local-session'
import { appInit } from '@/init'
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
const socket = Vue.$socket

beforeEach(() => {
  vi.useFakeTimers()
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
  localSession.instance = null
})

function banner (route: { name: string, params?: { printer: string } }, saved: boolean) {
  const state = Vue.observable({
    config: { instances: saved ? [printer] : [], apiUrl: printer.apiUrl },
    socket: { open: false },
    printer: { printer: {} }
  })
  const vm = shallowMount(BluetoothFallbackBanner, {
    mocks: { $store: { state, getters: {} }, $filters: { prettyCase: String } },
    // An address the printer serves can be known by discovery alone.
    computed: {
      allEntries: () => [{
        key: id,
        endpointId: id,
        name: printer.name,
        active: 'local',
        section: saved ? 'local' : 'found',
        saved: state.config.instances,
        host: saved ? null : '192.168.1.8'
      }]
    }
  }).vm as any
  Object.defineProperty(vm, '$route', { value: route })
  vm.availability = () => ({ lan: true, cloud: false, ble: false })
  vm.localRouteFor = () => ({ kind: 'lan' })
}

async function typing () {
  await loadWalk()
  const steps = mount(SetupWifiSteps, {
    propsData: { client: { options: async () => ({}), networks: async () => networks } },
    stubs: {
      SetupStage: true,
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
  const field = () => steps.find('[data-tid="wifi-key"]')
  await field().setValue('half')
  const input = field().element as HTMLInputElement
  return () => {
    expect(field().element).toBe(input)
    expect(input.value).toBe('half')
  }
}

it.each<[string, boolean]>([
  ['new-printer', true],
  ['new-printer', false],
  ['setup', true],
  ['setup', false]
])('KAN-15312: 95 seconds typing on %s, another printer saved = %s', async (name, saved) => {
  const route = { name }
  banner(route, saved)
  const stillTyping = await typing()
  await vi.advanceTimersByTimeAsync(95000)
  expect.soft(discovery.discoverPrinters).not.toHaveBeenCalled()
  expect.soft(activation.activateLocalPrinter).not.toHaveBeenCalled()
  expect.soft(appInit).not.toHaveBeenCalled()
  expect.soft(setup.resetSetupState).not.toHaveBeenCalled()
  stillTyping()

  route.name = 'Printers'
  await vi.advanceTimersByTimeAsync(1000)
  expect(discovery.discoverPrinters).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(5000)
  expect(activation.activateLocalPrinter).toHaveBeenCalledOnce()
  expect(appInit).toHaveBeenCalledOnce()
})

it.each([false, true])('KAN-15312: 95 seconds on a printer page, Bluetooth window open = %s', async overPage => {
  const route = { name: 'Overview', params: { printer: 'maple' } }
  banner(route, true)
  if (overPage) shallowMount(SetupStop, { propsData: { active: true, overPage } })
  await vi.advanceTimersByTimeAsync(95000)
  expect(discovery.discoverPrinters).toHaveBeenCalledTimes(5)
  expect(activation.activateLocalPrinter).toHaveBeenCalledOnce()
  expect(appInit).toHaveBeenCalledOnce()

  // Navigating to set-up also pauses a search that was already running on the printer page.
  Object.assign(route, { name: 'setup', params: {} })
  vi.mocked(discovery.discoverPrinters).mockClear()
  await vi.advanceTimersByTimeAsync(95000)
  expect(discovery.discoverPrinters).not.toHaveBeenCalled()
})
