/** "Set up here" (KAN-13103): find the printer, say what to check if there is none, and go straight into the steps. */
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import SetupFind from '../SetupFind.vue'
import en from '@/locales/en.yaml'

const world = vi.hoisted(() => ({
  hosted: true,
  bluetooth: true,
  found: [] as Array<Record<string, unknown>>,
  route: { kind: 'none' } as unknown,
  asked: [] as string[],
  chosen: null as unknown,
  lan: { start: vi.fn(), stop: vi.fn(), get: vi.fn() }
}))
vi.mock('@/services/muon-setup/route', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-setup/route')>(),
  hostedPage: () => world.hosted,
  resolveSetupRoute: async (id: string) => { world.asked.push(id); return world.route },
  setupClientFor: () => world.lan
}))
vi.mock('@/services/muon-cloud/discovery', () => ({
  discoveryState: { get found () { return world.found } },
  discoverPrinters: vi.fn(async () => undefined),
  refreshCloudNearby: vi.fn(async () => undefined),
  lanFetch: vi.fn()
}))
vi.mock('@/services/muon-ble/webBluetooth', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/muon-ble/webBluetooth')>(),
  bluetoothSupport: () => ({ supported: world.bluetooth })
}))
vi.mock('@/services/muon-ble/nearby', () => ({ lookNearby: vi.fn(async () => world.chosen), nearbyState: { printers: [] } }))

type Messages = Record<string, unknown>
const t = (key: string, params: Record<string, string> = {}): string => {
  const hit = key.split('.').reduce<unknown>((o, k) => (o as Messages | undefined)?.[k], en as Messages)
  return String(hit ?? key).replace(/\{(\w+)\}/g, (_, k) => params[k] ?? '')
}

const EID = '3fa9c0de12ab34cd'
const printer = (name: string, endpointId: string, setup = 'new') => ({ name, endpointId, setup })

const mountPage = (props: Record<string, unknown> = {}) => mount(SetupFind, {
  propsData: props,
  mocks: { $t: t },
  stubs: {
    Setup: { props: { autoStart: Boolean }, template: '<div data-tid="printer-walk" :data-auto="String(autoStart)" />' },
    SetupWifiSteps: { template: '<div data-tid="lan-walk" />' },
    BluetoothSetupDialog: { props: ['printer', 'expect'], template: '<div data-tid="ble-dialog">{{ printer.localName }}|{{ expect }}</div>' }
  }
})
const settled = async (wrapper: { vm: Vue }) => {
  await new Promise(resolve => setTimeout(resolve, 0))
  await wrapper.vm.$nextTick()
}
const tid = (wrapper: ReturnType<typeof mountPage>, id: string) => wrapper.find(`[data-tid="${id}"]`)

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(world, { hosted: true, bluetooth: true, found: [], route: { kind: 'none' }, asked: [], chosen: null })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('the finding page (/setup/find)', () => {
  it('on the printer\'s own page is the walk itself, started', async () => {
    world.hosted = false
    const wrapper = mountPage()
    expect(tid(wrapper, 'printer-walk').attributes('data-auto')).toBe('true')
  })

  it('goes straight into the steps with the one new printer on this network', async () => {
    world.found = [printer('Walnut', EID + '0'.repeat(48)), printer('Boxwood', 'f'.repeat(64), 'complete')]
    world.route = { kind: 'lan', origin: 'https://abc.example', suffix: '8987' }
    const wrapper = mountPage()
    await settled(wrapper)
    expect(world.asked).toEqual([EID])
    expect(world.lan.start).toHaveBeenCalledTimes(1)
    expect(tid(wrapper, 'lan-walk').exists()).toBe(true)
    wrapper.destroy()
    expect(world.lan.stop).toHaveBeenCalledTimes(1)
  })

  it('asks which one when more than one new printer is here', async () => {
    world.found = [printer('Walnut', 'a'.repeat(64)), printer('Boxwood', 'b'.repeat(64), 'in_progress')]
    const wrapper = mountPage()
    await settled(wrapper)
    expect(wrapper.findAll('[data-tid="setup-find-choice"]').length).toBe(2)
    expect(world.lan.start).not.toHaveBeenCalled()
  })

  it('says what to check when nothing is found, and offers Bluetooth where the browser has it', async () => {
    const wrapper = mountPage()
    await settled(wrapper)
    expect(tid(wrapper, 'setup-find-nothing').text()).toContain('No new printer found')
    expect(tid(wrapper, 'setup-find-checks').text()).toContain('Is the printer on')
    world.chosen = { localName: 'walnut-8987', display: '' }
    await tid(wrapper, 'setup-find-bluetooth').trigger('click')
    await settled(wrapper)
    expect(tid(wrapper, 'ble-dialog').text()).toBe('walnut-8987|')
  })

  it('says it plainly in a browser with no Bluetooth', async () => {
    world.bluetooth = false
    const wrapper = mountPage({ p: EID })
    await settled(wrapper)
    expect(tid(wrapper, 'setup-find-nothing').text()).toBe("Use the app, or join the printer's Wi-Fi.")
    expect(tid(wrapper, 'setup-find-bluetooth').exists()).toBe(false)
  })
})
