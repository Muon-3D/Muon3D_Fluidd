import Vue from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpClientActions } from '@/api/httpClientActions'
import { SocketActions } from '@/api/socketActions'
import ActionCommandPromptDialog from '@/components/common/ActionCommandPromptDialog.vue'
import ControlMove from '@/components/control/ControlMove.vue'
import { EventBus } from '@/eventBus'
import StateMixin from '@/mixins/state'
import TypedCommandsMixin from '@/mixins/typed-commands'
import { CHECK_FAILED_MESSAGE, PAUSED_MESSAGE, START_CHECK_MS, START_PENDING_MESSAGE } from '../guard'
import { sendScript } from '../send-script'
import * as estop from '@/services/control/emergency-stop'
import { checks, fresh } from './fresh'

vi.mock('@/api/socketActions', () => ({ SocketActions: { printerGcodeScript: vi.fn(), printerEmergencyStop: vi.fn() } }))

const script = vi.mocked(SocketActions.printerGcodeScript)
const stop = vi.mocked(SocketActions.printerEmergencyStop)
const paused = () => vi.spyOn(httpClientActions, 'get').mockResolvedValue(fresh('paused', true) as never)
const idle = () => vi.spyOn(httpClientActions, 'get').mockResolvedValue(fresh() as never)

const store = () => ({
  state: { config: { apiUrl: 'http://hazel.local' } },
  getters: { 'printer/getPrinterState': 'ready' },
  dispatch: vi.fn()
})

/** A component as far as the send goes: the store and the console. */
function screen (more: Record<string, unknown> = {}) {
  const vm: any = { $store: store(), addConsoleEntry: vi.fn(), ...more }
  vm.sendGcode = (StateMixin as any).options.methods.sendGcode.bind(vm)
  return vm
}

/** A prompt's button: its words come from the printer. */
const press = (command: string, state = 'ready') => {
  const vm = screen({ commandControlAvailable: true, klippyReady: true, klippyConnected: true, printerState: state })
  vm.$store.getters['printer/getPrinterState'] = state
  return (ActionCommandPromptDialog as any).options.methods.handleClick.call(vm, { text: 'Go', command })
}

/** A macro button and a quick command both end in sendTypedGcode (macro-run, ControlQuickCommands). */
function typed (command: string, state = 'ready') {
  const vm = screen({ commandControlAvailable: true, klippyConnected: true, klippyReady: true, klippyHalted: false, printerPaused: state === 'Paused', commandTarget: 'hazel', commandRefusal: '' })
  vm.$store.state.printer = { printer: { configfile: { settings: {} } } }
  vm.$store.getters['printer/getPrinterState'] = state
  return (TypedCommandsMixin as any).options.methods.sendTypedGcode.call(vm, command) as Promise<boolean>
}

/** The stop ends as `state` says, with nothing really sent. */
function stopEnds (state: Partial<typeof estop.stopState>) {
  vi.spyOn(estop, 'openPrinter').mockReturnValue({ id: 'hazel', apiUrl: '', name: 'Hazel', store: null } as never)
  return vi.spyOn(estop, 'sendStop').mockImplementation(async () => {
    Object.assign(estop.stopState, { phase: 'failed', printerName: 'Hazel', trying: false, nothingSent: false, why: null, ...state })
    return 'failed'
  })
}

const settle = () => new Promise(resolve => setTimeout(resolve))

afterEach(async () => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.useRealTimers()
  // Ends any words still being followed, so none of one test's are said in the next.
  estop.stopState.phase = 'idle'
  await Vue.nextTick()
})

describe.each([['a prompt button', press], ['a macro button or quick command', typed]])('%s', (_name, send) => {
  it('sends an ordinary script at once, in the same tick, with nothing asked', () => {
    const read = vi.spyOn(httpClientActions, 'get')
    send('G28\nM104 S200')
    expect(script).toHaveBeenCalledTimes(1)
    expect(script.mock.calls[0][0]).toBe('G28\nM104 S200')
    expect(read).not.toHaveBeenCalled()
    expect(stop).not.toHaveBeenCalled()
  })

  it.each(['G28\nM112', 'M112\nM117 stopped', 'M112'])('presses the stop once for %j and sends no script (KAN-14047)', command => {
    send(command)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(script).not.toHaveBeenCalled()
  })

  it('sends only the stop for a line that just looks like one', () => {
    send('M 112\nM23 a.gcode')
    expect(stop).toHaveBeenCalledTimes(1)
    expect(script).not.toHaveBeenCalled()
  })

  it.each(['SDCARD_PRINT_FILE FILENAME=a.gcode', 'M23 20mm_cube.gcode', 'G28\nM23 a.gcode\nM24'])('asks the printer before %j and sends nothing to a paused one', async command => {
    const read = paused()
    send(command)
    await settle()
    expect(checks(read)).toHaveLength(1)
    expect(script).not.toHaveBeenCalled()
  })

  // The screen shows paused in all three: the printer's own answer decides.
  it('asks first, then sends M24 whole to a printer that says paused', async () => {
    const read = paused()
    send('M24', 'Paused')
    expect(script).not.toHaveBeenCalled()
    await settle()
    expect(checks(read)).toHaveLength(1)
    expect(script.mock.calls.map(call => call[0])).toEqual(['M24'])
  })

  it.each(['cancelled', 'standby'])('takes M24 for a start when the printer says %s, whatever the screen shows', async state => {
    const read = vi.spyOn(httpClientActions, 'get').mockResolvedValue(fresh(state) as never)
    send('M24', 'Paused')
    await settle()
    expect(checks(read)).toHaveLength(1)
    expect(script.mock.calls.map(call => call[0])).toEqual(['M24'])
  })

  it('sends nothing for M24 when the printer does not answer in 3 s', async () => {
    vi.useFakeTimers()
    vi.spyOn(httpClientActions, 'get').mockReturnValue(new Promise(() => {}) as never)
    const say = vi.spyOn(EventBus, '$emit')
    send('M24', 'Paused')
    await vi.advanceTimersByTimeAsync(START_CHECK_MS + 100)
    expect(script).not.toHaveBeenCalled()
    expect(say).toHaveBeenCalledWith(CHECK_FAILED_MESSAGE, expect.anything())
    vi.useRealTimers()
  })

  it('sends a resume with a message whole when only the printer says paused yet', async () => {
    const read = paused()
    const say = vi.spyOn(EventBus, '$emit')
    send('M117 Continuing\nM24')
    await settle()
    expect(checks(read)).toHaveLength(1)
    expect(script).toHaveBeenCalledTimes(1)
    expect(script.mock.calls[0][0]).toBe('M117 Continuing\nM24')
    expect(say).not.toHaveBeenCalled()
  })

  it('never lets Home ride with M24 when only the printer says paused yet', async () => {
    const read = paused()
    const say = vi.spyOn(EventBus, '$emit')
    send('G28\nM24')
    await settle()
    expect(checks(read)).toHaveLength(1)
    expect(script).not.toHaveBeenCalled()
    expect(say).toHaveBeenCalledWith(PAUSED_MESSAGE, expect.anything())
  })

  it('refuses that M24 on a printer that says it is printing', async () => {
    vi.spyOn(httpClientActions, 'get').mockResolvedValue(fresh('printing') as never)
    send('G28\nM24')
    await settle()
    expect(script).not.toHaveBeenCalled()
  })

  it('sends a start whole to an idle printer', async () => {
    idle()
    send('SDCARD_PRINT_FILE FILENAME=a.gcode\nM117 go')
    await settle()
    expect(script).toHaveBeenCalledTimes(1)
    expect(script.mock.calls[0][0]).toBe('SDCARD_PRINT_FILE FILENAME=a.gcode\nM117 go')
  })
})

describe('sendScript', () => {
  it('sends only the stop for a script whose M112 comes after other lines (KAN-14047)', () => {
    expect(sendScript({ store: store() }, 'NOT_A_COMMAND\nM112')).toMatchObject({ stopOnly: true, answer: undefined })
    expect(stop).toHaveBeenCalledTimes(1)
    expect(script).not.toHaveBeenCalled()
  })

  it('says a second start press is already on its way, and sends one start', async () => {
    let reply: (value: unknown) => void = () => {}
    vi.spyOn(httpClientActions, 'get').mockReturnValue(new Promise(resolve => { reply = resolve }) as never)
    const say = vi.spyOn(EventBus, '$emit')
    const first = sendScript({ store: store() }, 'M24').sent
    const second = sendScript({ store: store() }, 'M24').sent
    await expect(second).resolves.toBe(false)
    expect(say).toHaveBeenCalledWith(START_PENDING_MESSAGE, expect.anything())
    reply(fresh())
    await expect(first).resolves.toBe(true)
    expect(script).toHaveBeenCalledTimes(1)
  })

  it('leaves the jog stream in the same tick', () => {
    const read = vi.spyOn(httpClientActions, 'get')
    const vm: any = { $store: store(), jogPrinter: 'hazel', panelTarget: 'hazel', addConsoleEntry: vi.fn() }
    for (const line of ['MUON_JOG X=1 F=3000', 'MUON_JOG STOP=1']) (ControlMove as any).options.methods.sendJog.call(vm, line)
    expect(script.mock.calls).toEqual([['MUON_JOG X=1 F=3000'], ['MUON_JOG STOP=1']])
    expect(read).not.toHaveBeenCalled()
  })

  it('passes on what it was given, and echoes what left', () => {
    const echo = vi.fn()
    sendScript({ store: store(), echo }, 'G28', 'home', true)
    expect(script).toHaveBeenCalledWith('G28', 'home', true)
    expect(echo).toHaveBeenCalledWith('G28')
  })

  it('says it when only the stop went', () => {
    stopEnds({ why: 'unconfirmed' })
    const echo = vi.fn()
    expect(sendScript({ store: store(), echo }, 'M112.5')).toMatchObject({ stopOnly: true, answer: undefined })
    expect(echo).toHaveBeenLastCalledWith('Only the emergency stop was sent.')
  })

  it.each([
    ['no way sent it', { why: 'unreachable' as const, nothingSent: true }, 'Nothing was sent. Stop it on the printer\'s screen, or unplug it.'],
    ['it was sent', { why: 'unconfirmed' as const }, 'Only the emergency stop was sent.'],
    ['the press is still under way', { why: 'unconfirmed' as const, trying: true, nothingSent: true }, 'Hazel: not confirmed yet. Still trying.']
  ])('says of a stored script that %s', (_, state, words) => {
    stopEnds(state)
    const echo = vi.fn()
    const said = vi.fn()
    sendScript({ store: store(), echo, said }, 'G28\nM112')
    expect(said).toHaveBeenLastCalledWith(words)
    expect(echo).toHaveBeenLastCalledWith(words)
    expect(script).not.toHaveBeenCalled()
  })

  it('says the last words once every way has ended without a send', async () => {
    stopEnds({ why: 'unconfirmed', trying: true })
    const said = vi.fn()
    sendScript({ store: store(), said }, 'M112')
    // Said by the count of what left, never by the reason (KAN-14047).
    Object.assign(estop.stopState, { why: 'unreachable', trying: false, nothingSent: true })
    await Vue.nextTick()
    expect(said.mock.calls.map(c => c[0])).toEqual(['Hazel: not confirmed yet. Still trying.', 'Nothing was sent. Stop it on the printer\'s screen, or unplug it.'])
  })

  it.each([
    ['the notice is put away', () => { estop.stopState.phase = 'idle' }],
    ['another press takes the notice', () => {
      vi.mocked(estop.stopShown).mockReturnValue({} as never)
      estop.stopState.printerName = 'Oak'
    }]
  ])('ends with "not confirmed" when %s, and puts up no toast', async (_, happens) => {
    stopEnds({ why: 'unconfirmed', trying: true })
    vi.spyOn(estop, 'stopShown').mockReturnValue({} as never)
    const toast = vi.spyOn(EventBus, '$emit')
    const said = vi.fn()
    sendScript({ store: store(), said }, 'M112')
    happens()
    await Vue.nextTick()
    expect(said).toHaveBeenLastCalledWith('Hazel: not confirmed. Check the printer.')
    expect(toast).not.toHaveBeenCalled()
  })
})
