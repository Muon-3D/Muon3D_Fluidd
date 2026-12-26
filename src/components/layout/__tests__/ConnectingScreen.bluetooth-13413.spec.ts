/**
 * KAN-13413: "Can't reach Maple" offered "Try again" and another printer, on a network with no way to it, while the printer
 * stood within Bluetooth's reach (Jack, 24 Dec 2026).
 */
import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'
import ConnectingScreen from '../ConnectingScreen.vue'

const way = vi.hoisted(() => ({ connect: vi.fn(async () => 'opened') }))
vi.mock('@/router', () => ({ default: { currentRoute: { params: {} } } }))
vi.mock('@/services/muon-cloud/bluetooth-way', () => ({
  bluetoothWay: { phase: null, key: null, said: null },
  connectByBluetooth: way.connect,
  keyOf: () => 'k',
  mayBeKnown: (want: { id: string | null }) => !!want.id
}))

const screen = (state: 'connecting' | 'unreachable', endpointId: string | null = 'a1'.repeat(32)) => mount(ConnectingScreen, {
  propsData: { state },
  mocks: {
    $route: { path: '/maple-e5ca', params: { printer: 'maple-e5ca' } },
    $store: {
      getters: { 'config/getCurrentInstance': { apiUrl: 'http://maple.local', endpointId }, 'config/getDisplayName': 'Maple' },
      state: { socket: { connecting: false }, config: { uiSettings: { general: { confirmOnEstop: false } } } }
    },
    $socket: {}
  },
  stubs: { PrinterAccessRequest: true, PrinterThumb: true, RouterLink: true }
})
const ids = (w: ReturnType<typeof screen>) => w.findAll('button').wrappers.map(b => b.attributes('data-tid'))

afterEach(() => { delete (navigator as any).bluetooth })

it('KAN-13413: Bluetooth is the first button on "Can\'t reach", and a press opens the browser\'s list for this printer', async () => {
  Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice: vi.fn() } })
  const w = screen('unreachable')
  expect(ids(w)).toEqual(['bluetooth-way-connect', 'connection-try-again'])
  expect(w.find('[data-tid="connection-try-again"]').classes()).not.toContain('cbtn--primary')
  await w.find('[data-tid="bluetooth-way-connect"]').trigger('click')
  expect(way.connect).toHaveBeenCalledWith({ id: 'a1'.repeat(32), name: 'Maple' }, expect.any(Function))
})

it('KAN-13413: not in the first seconds, nor for a printer nobody can tell from another; then "Try again" stays the main button', () => {
  Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice: vi.fn() } })
  expect(ids(screen('connecting'))).toEqual(['connection-try-again'])
  const w = screen('unreachable', null)
  expect(ids(w)).toEqual(['connection-try-again'])
  expect(w.find('[data-tid="connection-try-again"]').classes()).toContain('cbtn--primary')
})
