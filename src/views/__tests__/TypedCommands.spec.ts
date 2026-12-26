import Vue from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import Console from '../Console.vue'
import { SocketActions } from '@/api/socketActions'
import * as estop from '@/services/control/emergency-stop'
import { EventBus } from '@/eventBus'
import { cloudState } from '@/services/muon-cloud/state'
import { printerTransportBinding } from '@/services/managed-session/httpTransportBinding'

// The real module pulls in the app's UI library, which would replace these tests' own stand-in.
vi.mock('@/services/dev-mode/state', () => ({ knowDevMode: vi.fn(), showsErrorDetail: () => false }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { printerGcodeScript: vi.fn(), printerEmergencyStop: vi.fn() } }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'hazel-1234' }))
vi.mock('@/services/muon-cloud/state', async () => {
  const Vue = (await import('vue')).default
  return { cloudState: Vue.observable({ account: null, activePrinterId: null, printers: [] }) }
})

const configfile = {
  settings: {
    'filament_switch_sensor loader': { insert_gcode: 'INSERT_FILAMENT_SENSOR' },
    'filament_motion_sensor runout': { insert_gcode: '' }
  }
}

function show (component: typeof Console, connected = true) {
  return shallowMount(component, {
    mocks: {
      $store: {
        state: { printer: { printer: { configfile } }, console: { console: [], commandHistory: [] }, config: { apiUrl: 'http://hazel.local', uiSettings: { general: {} } } },
        getters: { 'socket/getConnectionState': connected, 'socket/getApiConnected': connected, 'auth/getAuthenticated': true, 'printer/getKlippyReady': true, 'printer/getKlippyConnected': true, 'printer/getPrinterState': 'ready' },
        dispatch: vi.fn()
      },
      $vuetify: { breakpoint: { mdAndDown: false } },
      $confirm: vi.fn().mockResolvedValue(true)
    },
    stubs: { 'router-link': true, 'dynamic-scroller': { template: '<div />', methods: { scrollToBottom () {} } } }
  })
}

afterEach(async () => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
  // Ends any words still being followed, so none of one test's are said in the next.
  estop.stopState.phase = 'idle'
  await Vue.nextTick()
  cloudState.account = null
  cloudState.activePrinterId = null
  cloudState.printers = []
  printerTransportBinding.remote = false
})

/** The stop ends as `state` says, with nothing really sent. */
function stopEnds (state: Partial<typeof estop.stopState>) {
  vi.spyOn(estop, 'openPrinter').mockReturnValue({ id: 'hazel', apiUrl: '', name: 'Hazel', store: null } as never)
  return vi.spyOn(estop, 'sendStop').mockImplementation(async () => {
    Object.assign(estop.stopState, { phase: 'failed', printerName: 'Hazel', trying: false, nothingSent: false, why: null, ...state })
    return 'failed'
  })
}

describe.each([Console])('typed batch submission', component => {
  it.each([
    'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0',
    'M105\nset_filament_sensor sensor="loader" enable=0 ; do not send any line',
    'N12 SET_FILAMENT_SENSOR SENSOR=loader ENABLE="+00"*42',
    'SET_FILAMENT_SENSOR SENSOR=runout ENABLE=1 SENSOR=loader ENABLE=0',
    'SET_FILAMENT_SENSOR SENSOR=missing ENABLE=0',
    'SET_FILAMENT_SENSOR SENSOR=loader ENABLE='
  ])('refuses the whole unsafe batch and keeps it editable: %s', async command => {
    const wrapper = show(component)
    await wrapper.setData({ command })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(SocketActions.printerEmergencyStop).not.toHaveBeenCalled()
    expect((wrapper.vm as Console).command).toBe(command)
    expect(wrapper.find('[role="alert"]').text()).toContain('Not sent.')
    wrapper.destroy()
  })

  it.each(['M105', 'QUERY_FILAMENT_SENSOR SENSOR=loader', 'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=1', 'SET_FILAMENT_SENSOR SENSOR=runout ENABLE=0'])('sends a safe command exactly once: %s', async command => {
    const wrapper = show(component)
    await wrapper.setData({ command })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledWith(command, undefined)
    expect((wrapper.vm as Console).command).toBe('')
    wrapper.destroy()
  })

  it('refuses disconnected invocation even when a ready value is stale', async () => {
    const wrapper = show(component, false)
    await wrapper.setData({ command: 'M105' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect((wrapper.vm as Console).command).toBe('M105')
    wrapper.destroy()
  })

  it('keeps an unknown-config sensor armed but permits enabling it', async () => {
    const wrapper = show(component)
    wrapper.vm.$store.state.printer.printer.configfile = undefined
    await wrapper.setData({ command: 'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=0' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    await wrapper.setData({ command: 'SET_FILAMENT_SENSOR SENSOR=loader ENABLE=1' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
    wrapper.destroy()
  })

  it.each(['viewer', undefined] as const)('refuses a cloud caller without control (%s)', async role => {
    const wrapper = show(component)
    wrapper.vm.$store.state.config.apiUrl = 'https://muon-cloud.invalid'
    cloudState.activePrinterId = 'hazel'
    cloudState.printers = [{ id: 'hazel', name: 'Hazel', model: 'M1', version: 'test', linked_at: 0, last_seen: 0, online_since: null, online: true, role }]
    printerTransportBinding.remote = true
    await wrapper.setData({ command: 'M105' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').text()).toContain('control')
    wrapper.destroy()
  })

  it('refuses unauthenticated direct invocation', async () => {
    const wrapper = show(component)
    wrapper.vm.$store.getters['auth/getAuthenticated'] = false
    await wrapper.setData({ command: 'M105' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    wrapper.destroy()
  })

  it.each(['printing', 'paused', 'busy'])('refuses a typed restart while %s', async state => {
    const wrapper = show(component)
    wrapper.vm.$store.getters['printer/getPrinterState'] = state
    await wrapper.setData({ command: 'M105\nFIRMWARE_RESTART' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(wrapper.vm.$confirm).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').text()).toContain('busy')
    wrapper.destroy()
  })

  it('rechecks busy state after restart confirmation', async () => {
    const wrapper = show(component)
    wrapper.vm.$confirm = vi.fn().mockImplementation(async () => {
      wrapper.vm.$store.getters['printer/getPrinterState'] = 'printing'
      return true
    })
    await wrapper.setData({ command: 'RESTART' })
    await (wrapper.vm as Console).send()
    expect(wrapper.vm.$confirm).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect((wrapper.vm as Console).command).toBe('RESTART')
    wrapper.destroy()
  })

  it.each(['SAVE_CONFIG', 'RESTART', 'FIRMWARE_RESTART'])('refuses %s when the signed-in account changes during confirmation', async command => {
    const wrapper = show(component)
    cloudState.account = { id: 'account-before' } as typeof cloudState.account
    wrapper.vm.$confirm = vi.fn().mockImplementation(async () => {
      cloudState.account = { id: 'account-after' } as typeof cloudState.account
      return true
    })
    await wrapper.setData({ command })
    await (wrapper.vm as Console).send()
    expect(wrapper.vm.$confirm).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect((wrapper.vm as Console).command).toBe(command)
    wrapper.destroy()
  })

  it.each(['SAVE_CONFIG', 'RESTART', 'FIRMWARE_RESTART'])('sends %s once when the confirmed account target is unchanged', async command => {
    const wrapper = show(component)
    cloudState.account = { id: 'account-before' } as typeof cloudState.account
    await wrapper.setData({ command })
    await (wrapper.vm as Console).send()
    expect(wrapper.vm.$confirm).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledWith(command, undefined)
    wrapper.destroy()
  })

  it('rechecks the Klipper connection after confirming a mixed batch', async () => {
    const wrapper = show(component)
    wrapper.vm.$confirm = vi.fn().mockImplementation(async () => {
      wrapper.vm.$store.getters['printer/getKlippyConnected'] = false
      return true
    })
    await wrapper.setData({ command: 'RESTART\nM105' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect((wrapper.vm as Console).command).toBe('RESTART\nM105')
    wrapper.destroy()
  })

  it.each([
    ['disconnected', false, false, 'disconnected'],
    ['not ready', true, false, 'startup'],
    ['shutdown', false, false, 'shutdown']
  ] as const)('refuses SAVE_CONFIG when Klipper is %s', async (_case, connected, ready, state) => {
    const wrapper = show(component)
    wrapper.vm.$store.getters['printer/getKlippyConnected'] = connected
    wrapper.vm.$store.getters['printer/getKlippyReady'] = ready
    wrapper.vm.$store.getters['printer/getKlippyState'] = state
    wrapper.vm.$store.getters['printer/getPrinterState'] = state === 'shutdown' ? 'loading' : 'ready'
    await wrapper.setData({ command: 'SAVE_CONFIG' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').text()).toContain('Klipper must be running to save settings')
    wrapper.destroy()
  })

  it('sends SAVE_CONFIG once when Klipper is ready', async () => {
    const wrapper = show(component)
    await wrapper.setData({ command: 'SAVE_CONFIG' })
    await (wrapper.vm as Console).send()
    expect(wrapper.vm.$confirm).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledWith('SAVE_CONFIG', undefined)
    wrapper.destroy()
  })

  it('rechecks Klipper readiness after confirming SAVE_CONFIG', async () => {
    const wrapper = show(component)
    wrapper.vm.$confirm = vi.fn().mockImplementation(async () => {
      wrapper.vm.$store.getters['printer/getKlippyReady'] = false
      return true
    })
    await wrapper.setData({ command: 'SAVE_CONFIG' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').text()).toContain('Klipper must be running to save settings')
    wrapper.destroy()
  })

  it.each(['RESTART', 'FIRMWARE_RESTART'])('allows %s to recover Klipper from shutdown', async command => {
    const wrapper = show(component)
    wrapper.vm.$store.getters['printer/getKlippyConnected'] = false
    wrapper.vm.$store.getters['printer/getKlippyReady'] = false
    wrapper.vm.$store.getters['printer/getKlippyState'] = 'shutdown'
    wrapper.vm.$store.getters['printer/getPrinterState'] = 'loading'
    await wrapper.setData({ command })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledWith(command, undefined)
    wrapper.destroy()
  })

  it('refuses a mixed SAVE_CONFIG batch as a whole when Klipper is not ready', async () => {
    const wrapper = show(component)
    wrapper.vm.$store.getters['printer/getKlippyReady'] = false
    wrapper.vm.$store.getters['printer/getKlippyState'] = 'startup'
    await wrapper.setData({ command: 'M105\nSAVE_CONFIG' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').text()).toContain('Klipper must be running to save settings')
    wrapper.destroy()
  })

  it('keeps tuning available during a print', async () => {
    const wrapper = show(component)
    wrapper.vm.$store.getters['printer/getPrinterState'] = 'printing'
    await wrapper.setData({ command: 'M220 S90' })
    await (wrapper.vm as Console).send()
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledTimes(1)
    wrapper.destroy()
  })
})

/** Klipper has shut down (or errored) while its last print state still says printing (KAN-2040). */
function showHalted (klippyState: 'Shutdown' | 'Error', printerState: 'printing' | 'busy' = 'printing') {
  const w = show(Console)
  Object.assign(w.vm.$store.getters, { 'printer/getKlippyReady': false, 'printer/getKlippyState': klippyState, 'printer/getPrinterState': printerState })
  return w
}

describe('after Klipper shuts down or errors (KAN-2040)', () => {
  it.each([['Shutdown', 'printing'], ['Error', 'busy']] as const)('sends FIRMWARE_RESTART and RESTART after the confirm though the stale state says %s / %s', async (k, p) => {
    for (const command of ['FIRMWARE_RESTART', 'RESTART']) {
      vi.clearAllMocks()
      const w = showHalted(k, p)
      await w.setData({ command })
      await (w.vm as Console).send()
      expect(w.vm.$confirm).toHaveBeenCalledTimes(1)
      expect(SocketActions.printerGcodeScript).toHaveBeenCalledWith(command, undefined)
      w.destroy()
    }
  })

  it('sends STATUS without asking, and M112 also calls the emergency stop', async () => {
    const w = showHalted('Shutdown')
    await w.setData({ command: 'STATUS' })
    await (w.vm as Console).send()
    expect(w.vm.$confirm).not.toHaveBeenCalled()
    expect(SocketActions.printerGcodeScript).toHaveBeenCalledWith('STATUS', undefined)
    await w.setData({ command: 'M112' })
    await (w.vm as Console).send()
    expect(SocketActions.printerEmergencyStop).toHaveBeenCalledTimes(1)
    w.destroy()
  })

  it.each(['G28\nM112', 'M112\nM24', 'SDCARD_PRINT_FILE FILENAME=a.gcode\nm112 ; stop'])('sends only the emergency stop for %j (KAN-14047)', async command => {
    const stop = stopEnds({ phase: 'stopped' })
    const w = showHalted('Shutdown')
    await w.setData({ command })
    await (w.vm as Console).send()
    expect(stop).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(w.find('[role="alert"]').text()).toContain('Only the emergency stop was sent.')
    w.destroy()
  })

  it.each(['M 112\nM24', 'M112.5\nSDCARD_PRINT_FILE FILENAME=a.gcode'])('sends only the emergency stop for %j, which the printer would not read as one', async command => {
    const stop = stopEnds({ phase: 'stopped' })
    const w = showHalted('Shutdown')
    await w.setData({ command })
    await (w.vm as Console).send()
    expect(stop).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(w.find('[role="alert"]').text()).toContain('Only the emergency stop was sent.')
    w.destroy()
  })

  it.each([
    ['no way sent it', { why: 'unreachable' as const, nothingSent: true }, 'Nothing was sent. Stop it on the printer\'s screen, or unplug it.'],
    ['it was sent', { why: 'unconfirmed' as const }, 'Only the emergency stop was sent.'],
    ['the press is still under way', { why: 'unconfirmed' as const, trying: true, nothingSent: true }, 'Hazel: not confirmed yet. Still trying.']
  ])('says on the command line that %s', async (_, state, words) => {
    stopEnds(state)
    const w = showHalted('Shutdown')
    await w.setData({ command: 'M112' })
    await (w.vm as Console).send()
    expect(w.find('[role="alert"]').text()).toContain(words)
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    w.destroy()
  })

  it('ends the command line\'s words with "not confirmed" when the notice is put away, with no toast before that', async () => {
    stopEnds({ why: 'unconfirmed', trying: true })
    const toast = vi.spyOn(EventBus, '$emit')
    const w = showHalted('Shutdown')
    await w.setData({ command: 'M112' })
    await (w.vm as Console).send()
    expect(w.find('[role="alert"]').text()).toContain('Hazel: not confirmed yet. Still trying.')
    expect(toast).not.toHaveBeenCalled()
    estop.stopState.phase = 'idle'
    await Vue.nextTick()
    await Vue.nextTick()
    expect(w.find('[role="alert"]').text()).toContain('Hazel: not confirmed. Check the printer.')
    expect(toast.mock.calls.map(c => c[0])).toEqual(['Hazel: not confirmed. Check the printer.'])
    w.destroy()
  })

  it.each(['G28', 'M105', 'FIRMWARE_RESTART\nG28', 'FIRMWARE_RESTART 1', '; G28'])('refuses %j and says which commands work', async command => {
    const w = showHalted('Shutdown')
    await w.setData({ command })
    await (w.vm as Console).send()
    expect(w.vm.$confirm).not.toHaveBeenCalled()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(w.find('[role="alert"]').text()).toContain('Only FIRMWARE_RESTART, RESTART, STATUS and M112 work until it restarts.')
    w.destroy()
  })

  it('says "stopped with an error" for an error state', async () => {
    const w = showHalted('Error')
    await w.setData({ command: 'G28' })
    await (w.vm as Console).send()
    expect(w.find('[role="alert"]').text()).toContain('Klipper has stopped with an error.')
    w.destroy()
  })

  it('still refuses a restart when Klipper is ready and really printing', async () => {
    const w = show(Console)
    w.vm.$store.getters['printer/getPrinterState'] = 'printing'
    await w.setData({ command: 'FIRMWARE_RESTART' })
    await (w.vm as Console).send()
    expect(SocketActions.printerGcodeScript).not.toHaveBeenCalled()
    expect(w.find('[role="alert"]').text()).toContain('no longer paused or busy')
    w.destroy()
  })
})
