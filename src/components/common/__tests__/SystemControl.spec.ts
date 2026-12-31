import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import SystemControl from '../SystemControl.vue'
import { leadToSystem } from '@/services/system/lead'
import { SocketActions } from '@/api/socketActions'

const lead = vi.hoisted(() => ({ why: '' }))
vi.mock('@/services/system/lead', () => ({ leadToSystem: vi.fn(async () => lead.why) }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerRestart: vi.fn(), printerFirmwareRestart: vi.fn(), machineServicesRestart: vi.fn() } }))

const spies: { mockRestore: () => void }[] = []
afterEach(() => { lead.why = ''; vi.mocked(leadToSystem).mockClear(); spies.splice(0).forEach(spy => spy.mockRestore()) })

/**
 * AppBtn comes in through the components plugin, which hands the component itself to the template, so a stub must carry
 * its own name, AppBtn (as in SetupWifiSteps.spec). Under 'app-btn' the stub is never used and a click reaches nothing.
 */
const AppBtn = { inheritAttrs: false, render (this: any, h: any) { return h('button', { attrs: this.$attrs, on: this.$listeners }, this.$slots.default) } }

function card (klippyConnected = true, mayControl = true) {
  const asked = vi.spyOn((SystemControl as any).options.methods, 'askOnSystem')
  spies.push(asked)
  const w = shallowMount(SystemControl, {
    mocks: { $store: { state: { config: { apiUrl: 'http://m1.local' } }, getters: { 'socket/getConnectionState': true, 'socket/getApiConnected': true, 'auth/getAuthenticated': mayControl } }, $router: { push: vi.fn() }, $t: (key: string) => key },
    computed: { klippyConnected: () => klippyConnected },
    stubs: { AppBtn, 'v-tooltip': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /></div>' }, 'v-icon': true }
  })
  return Object.assign(w, { asked })
}

describe('the Power and system card\'s restarts ask on the System page (KAN-15328)', () => {
  it.each([
    ['system-control-restart', true, 'klipper'],
    ['system-control-firmware-restart', true, 'boards'],
    ['system-control-service-restart', false, 'klipper']
  ] as const)('%s leads to the %s question and sends nothing itself', async (tid, connected, row) => {
    const w = card(connected)
    await w.find(`[data-tid="${tid}"]`).trigger('click')
    expect(w.asked).toHaveBeenCalledTimes(1)
    expect(w.asked).toHaveBeenCalledWith(row)
    expect(leadToSystem).toHaveBeenCalledTimes(1)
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
    expect(w.asked).toHaveBeenCalledTimes(1)
    await w.vm.$nextTick()
    expect(w.find('[data-tid="system-control-refusal"]').text()).toBe('Nothing was sent. The emergency stop was pressed.')
    w.destroy()
  })

  it('without the rights to send: refused at the press in the command bar\'s words, and the System page is not asked', async () => {
    const w = card(true, false)
    await w.find('[data-tid="system-control-firmware-restart"]').trigger('click')
    await w.vm.$nextTick()
    expect(w.asked).toHaveBeenCalledTimes(1)
    expect(leadToSystem).not.toHaveBeenCalled()
    expect(w.find('[data-tid="system-control-refusal"]').text()).toBe(`Not sent. ${(w.vm as any).noControlReason}`)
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
