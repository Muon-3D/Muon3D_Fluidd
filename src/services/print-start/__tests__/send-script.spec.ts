import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpClientActions } from '@/api/httpClientActions'
import { SocketActions } from '@/api/socketActions'
import ActionCommandPromptDialog from '@/components/common/ActionCommandPromptDialog.vue'
import StateMixin from '@/mixins/state'
import TypedCommandsMixin from '@/mixins/typed-commands'
import { sendScript } from '../send-script'
import { fresh } from './fresh'

vi.mock('@/api/socketActions', () => ({ SocketActions: { printerGcodeScript: vi.fn(), printerEmergencyStop: vi.fn() } }))

const script = vi.mocked(SocketActions.printerGcodeScript)
const stop = vi.mocked(SocketActions.printerEmergencyStop)
const paused = () => vi.spyOn(httpClientActions, 'get').mockResolvedValue(fresh('paused', true) as never)
const idle = () => vi.spyOn(httpClientActions, 'get').mockResolvedValue(fresh() as never)
const stopFirst = () => expect(stop.mock.invocationCallOrder[0]).toBeLessThan(script.mock.invocationCallOrder[0])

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
const press = (command: string) => (ActionCommandPromptDialog as any).options.methods.handleClick.call(screen(), { text: 'Go', command })

/** A macro button and a quick command both end in sendTypedGcode (macro-run, ControlQuickCommands). */
function typed (command: string) {
  const vm = screen({ commandControlAvailable: true, klippyConnected: true, klippyReady: true, klippyHalted: false, printerPaused: false, commandTarget: 'hazel', commandRefusal: '' })
  vm.$store.state.printer = { printer: { configfile: { settings: {} } } }
  return (TypedCommandsMixin as any).options.methods.sendTypedGcode.call(vm, command) as Promise<boolean>
}

const settle = () => new Promise(resolve => setTimeout(resolve))

afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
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

  it('presses the stop, then sends a script with an M112 whole', () => {
    send('M112\nM117 stopped')
    expect(stop).toHaveBeenCalledTimes(1)
    expect(script.mock.calls[0][0]).toBe('M112\nM117 stopped')
    stopFirst()
  })

  it('sends only the stop for a line that just looks like one', () => {
    send('M 112\nM23 a.gcode')
    expect(stop).toHaveBeenCalledTimes(1)
    expect(script).not.toHaveBeenCalled()
  })

  it.each(['SDCARD_PRINT_FILE FILENAME=a.gcode', 'M23 20mm_cube.gcode', 'G28\nM24'])('asks the printer before %j and sends nothing to a paused one', async command => {
    const read = paused()
    send(command)
    await settle()
    expect(read).toHaveBeenCalledTimes(1)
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
  it('passes on what it was given, and echoes what left', () => {
    const echo = vi.fn()
    sendScript({ store: store(), echo }, 'G28', 'home', true)
    expect(script).toHaveBeenCalledWith('G28', 'home', true)
    expect(echo).toHaveBeenCalledWith('G28')
  })

  it('says it when only the stop went', () => {
    const echo = vi.fn()
    expect(sendScript({ store: store(), echo }, 'M112.5')).toMatchObject({ stopOnly: true, answer: undefined })
    expect(echo).toHaveBeenLastCalledWith('Only the emergency stop was sent.')
  })

  it('still presses the stop when the script cannot be sent', () => {
    expect(sendScript({ store: store(), canSend: false }, 'M112\nM117 x').stopOnly).toBe(true)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(script).not.toHaveBeenCalled()
  })
})
