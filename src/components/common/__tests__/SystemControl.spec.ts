import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import SystemControl from '../SystemControl.vue'
import { leadToSystem } from '@/services/system/lead'
import { SocketActions } from '@/api/socketActions'

const lead = vi.hoisted(() => ({ why: '' }))
vi.mock('@/services/system/lead', () => ({ leadToSystem: vi.fn(async () => lead.why) }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerRestart: vi.fn(), printerFirmwareRestart: vi.fn(), machineServicesRestart: vi.fn() } }))

afterEach(() => { lead.why = ''; vi.mocked(leadToSystem).mockClear() })

function card (klippyConnected = true) {
  return shallowMount(SystemControl, {
    mocks: { $store: { state: { config: { apiUrl: 'http://m1.local' } }, getters: {} }, $router: { push: vi.fn() }, $t: (key: string) => key },
    computed: { klippyConnected: () => klippyConnected },
    stubs: { 'app-btn': { template: '<button v-bind="$attrs" @click="$emit(\'click\')"><slot /></button>' }, 'v-tooltip': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /></div>' }, 'v-icon': true }
  })
}

describe('the Power and system card\'s restarts ask on the System page (KAN-15328)', () => {
  it.each([
    ['system-control-restart', true, 'klipper'],
    ['system-control-firmware-restart', true, 'boards'],
    ['system-control-service-restart', false, 'klipper']
  ] as const)('%s leads to the %s question and sends nothing itself', async (tid, connected, row) => {
    const w = card(connected)
    await w.find(`[data-tid="${tid}"]`).trigger('click')
    expect(leadToSystem).toHaveBeenCalledWith(w.vm.$router, 'http://m1.local', row)
    expect(SocketActions.printerRestart).not.toHaveBeenCalled()
    expect(SocketActions.printerFirmwareRestart).not.toHaveBeenCalled()
    expect(SocketActions.machineServicesRestart).not.toHaveBeenCalled()
    w.destroy()
  })

  it('the System page not reached: the card says why', async () => {
    lead.why = 'Nothing was sent. The emergency stop was pressed.'
    const w = card()
    await w.find('[data-tid="system-control-restart"]').trigger('click')
    await w.vm.$nextTick()
    expect(w.find('[data-tid="system-control-refusal"]').text()).toBe('Nothing was sent. The emergency stop was pressed.')
    w.destroy()
  })

  it('the buttons show as before: the two Klipper restarts while Klipper is connected, its service restart when not', () => {
    const on = card(true)
    expect(on.find('[data-tid="system-control-restart"]').exists()).toBe(true)
    expect(on.find('[data-tid="system-control-service-restart"]').exists()).toBe(false)
    const off = card(false)
    expect(off.find('[data-tid="system-control-service-restart"]').exists()).toBe(true)
    expect(off.find('[data-tid="system-control-restart"]').exists()).toBe(false)
  })
})
