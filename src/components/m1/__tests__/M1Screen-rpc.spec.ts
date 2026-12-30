import { describe, expect, it, vi } from 'vitest'
import M1Screen from '../M1Screen.vue'
import { sendStop, stopShown, stopState } from '@/services/control/emergency-stop'

const bridge = vi.hoisted(() => ({ host: null as any }))
vi.mock('@/services/panel-embed/bridge', () => ({
  PanelBridge: class { constructor (_frame: unknown, host: unknown) { bridge.host = host } }
}))
vi.mock('@/services/control/emergency-stop', async original => ({
  ...(await original() as object), openPrinter: vi.fn(() => ({ id: 'hazel', apiUrl: '', name: 'Hazel', store: null })), sendStop: vi.fn(async () => 'stopped'), stopShown: vi.fn()
}))

/** The gate a print call from the framed screen passes before Control sends it. */
type Ctx = {
  controlReady: boolean, controlLock: string, busy: boolean,
  printerPrinting: boolean, printerPaused: boolean,
  notReadyReason: string
}
const ctx = (over: Partial<Ctx> = {}): Ctx => ({
  controlReady: true,
  controlLock: '',
  busy: false,
  printerPrinting: false,
  printerPaused: false,
  notReadyReason: 'Klippy not ready',
  ...over
})
const refusal = (method: string, c: Ctx): string =>
  ((M1Screen as unknown as { options: { methods: { rpcRefusal: (m: string) => string } } }).options.methods.rpcRefusal).call(c, method)

const PRINT = ['printer.print.start', 'printer.print.pause', 'printer.print.resume', 'printer.print.cancel']

describe('print calls from the printer screen', () => {
  it('are refused while Control is locked', () => {
    const c = ctx({ controlReady: false, controlLock: 'Connect to a printer you can control first.', printerPrinting: true })
    for (const m of PRINT) expect(refusal(m, c)).toBe('Connect to a printer you can control first.')
  })

  it('start is refused while busy; pause, resume and cancel only fit the state', () => {
    expect(refusal('printer.print.start', ctx({ busy: true, printerPrinting: true }))).toBe('A print is running. Nothing was started.')
    expect(refusal('printer.print.start', ctx({ busy: true, printerPaused: true }))).toMatch(/paused/)
    expect(refusal('printer.print.start', ctx())).toBe('')
    expect(refusal('printer.print.pause', ctx())).not.toBe('')
    expect(refusal('printer.print.pause', ctx({ busy: true, printerPrinting: true }))).toBe('')
    expect(refusal('printer.print.resume', ctx({ busy: true, printerPaused: true }))).toBe('')
    expect(refusal('printer.print.resume', ctx())).not.toBe('')
    expect(refusal('printer.print.cancel', ctx())).not.toBe('')
    expect(refusal('printer.print.cancel', ctx({ busy: true, printerPaused: true }))).toBe('')
  })

  it('emergency stop is never refused, whatever is going on (KAN-12607)', () => {
    expect(refusal('printer.emergency_stop', ctx({ busy: true, printerPrinting: true }))).toBe('')
    expect(refusal('printer.emergency_stop', ctx({ controlReady: false, controlLock: 'Not connected' }))).toBe('')
  })

  it('reads are not gated', () => {
    expect(refusal('printer.info', ctx({ controlReady: false }))).toBe('')
  })
})

describe('heat targets from the printer screen', () => {
  const heatRefusal = (settings: unknown, heater: string, target: number): string =>
    ((M1Screen as unknown as { options: { methods: { heatRefusal: (h: string, t: number) => string } } }).options.methods.heatRefusal)
      .call({ $store: { state: { printer: { printer: { configfile: { settings } } } } } }, heater, target)
  const settings = { extruder: { max_temp: 300 }, heater_bed: { max_temp: 110 } }

  it('go at or below the heater own max_temp', () => {
    expect(heatRefusal(settings, 'extruder', 300)).toBe('')
    expect(heatRefusal(settings, 'extruder', 0)).toBe('')
    expect(heatRefusal(settings, 'heater_bed', 110)).toBe('')
  })

  it('are refused above it, each heater by its own limit', () => {
    expect(heatRefusal(settings, 'extruder', 301)).toMatch(/hotter/)
    expect(heatRefusal(settings, 'heater_bed', 111)).toMatch(/hotter/)
    expect(heatRefusal({ extruder: { max_temp: 500 } }, 'extruder', 400)).toBe('')
  })

  it('are refused when the limit is not known, and for a bad number', () => {
    expect(heatRefusal({}, 'extruder', 50)).toMatch(/not said/)
    expect(heatRefusal({ extruder: {} }, 'extruder', 50)).toMatch(/not said/)
    expect(heatRefusal(undefined, 'extruder', 50)).toMatch(/not said/)
    expect(heatRefusal(settings, 'extruder', -5)).not.toBe('')
    expect(heatRefusal(settings, 'extruder', Number.NaN)).not.toBe('')
  })
})

describe('tuning verbs from the printer screen', () => {
  type VerbCtx = Record<string, unknown> & { calls: string[] }
  const run = (v: object, over: Record<string, unknown> = {}): { why: string, calls: string[] } => {
    const calls: string[] = []
    const c = {
      controlReady: true,
      controlLock: 'locked',
      busy: false,
      isHomed: () => true,
      setSpeed: (p: number) => calls.push(`speed ${p}`),
      setFlow: (p: number) => calls.push(`flow ${p}`),
      motorsOff: () => calls.push('motors_off'),
      adjustZ: (b: number) => calls.push(`zadjust ${b}`),
      ...over
    } as unknown as VerbCtx
    const why = ((M1Screen as unknown as { options: { methods: { runVerb: (v: object) => string } } }).options.methods.runVerb).call(c, v)
    return { why, calls }
  }

  it('speed and flow call Control own setters, also while printing', () => {
    expect(run({ verb: 'speed', percent: 120 }, { busy: true })).toEqual({ why: '', calls: ['speed 120'] })
    expect(run({ verb: 'flow', percent: 95 }, { busy: true })).toEqual({ why: '', calls: ['flow 95'] })
  })

  it('the Z nudge calls adjustZ, also while printing, and needs Z homed', () => {
    expect(run({ verb: 'zadjust', by: -0.05 }, { busy: true })).toEqual({ why: '', calls: ['zadjust -0.05'] })
    expect(run({ verb: 'zadjust', by: 0.05 }, { isHomed: () => false })).toEqual({ why: 'Home the printer first.', calls: [] })
  })

  it('motors off is refused while busy, else Control motorsOff', () => {
    expect(run({ verb: 'motors_off' }, { busy: true })).toEqual({ why: 'Not while the printer is busy.', calls: [] })
    expect(run({ verb: 'motors_off' })).toEqual({ why: '', calls: ['motors_off'] })
  })

  it('every one is refused while Control is locked', () => {
    for (const v of [{ verb: 'speed', percent: 100 }, { verb: 'flow', percent: 100 }, { verb: 'zadjust', by: 0.05 }, { verb: 'motors_off' }]) {
      expect(run(v, { controlReady: false })).toEqual({ why: 'locked', calls: [] })
    }
  })
})

describe('a G-code script with an M112 from the printer screen', () => {
  /** The bridge's host, on a Control that is locked and busy. */
  function screen () {
    const emit = vi.fn()
    const say = vi.fn()
    ;(M1Screen as unknown as { options: { methods: { connect: () => void } } }).options.methods.connect.call({
      $refs: { frame: {} }, $store: { state: { socket: { connectionId: 1 } }, subscribeAction: () => () => {} }, $socket: { emit }, rpcRefusal: () => 'Not while the printer is busy.', say, awaitHello: () => {}
    })
    return { emit, say }
  }

  it.each(['M112', 'm112', 'N10 M112', 'SET_LED LED=a\nM112'])('presses the real stop for %j, locked or busy, and passes no script on', async script => {
    vi.mocked(sendStop).mockClear()
    const { emit, say } = screen()
    await expect(bridge.host.rpc('printer.gcode.script', { script })).resolves.toEqual({ result: 'ok' })
    expect(sendStop).toHaveBeenCalledTimes(1)
    expect(emit).not.toHaveBeenCalled()
    expect(say).toHaveBeenCalledWith('Only the emergency stop was sent.')
  })

  it.each(['M 112', 'M112.5', 'M112 # x', '\ufeffM112', 'M\u200b112', 'M 112\nM24'])('presses the real stop alone for %j, which only looks like one', async script => {
    vi.mocked(sendStop).mockClear()
    const { emit, say } = screen()
    await expect(bridge.host.rpc('printer.gcode.script', { script })).resolves.toEqual({ result: 'ok' })
    expect(sendStop).toHaveBeenCalledTimes(1)
    expect(emit).not.toHaveBeenCalled()
    expect(say).toHaveBeenCalledWith('Only the emergency stop was sent.')
  })

  it('answers as the stop button does when the stop is not confirmed', async () => {
    vi.mocked(sendStop).mockResolvedValueOnce('failed')
    screen()
    await expect(bridge.host.rpc('printer.gcode.script', { script: 'M112' })).rejects.toThrow('The stop is not confirmed.')
  })

  it.each([
    ['no way sent it', { why: 'unreachable' as const, nothingSent: true }, 'Nothing was sent. Use the stop on the printer\'s screen if it shows one, or switch it off at the power.'],
    ['it was sent', { why: 'unconfirmed' as const }, 'Only the emergency stop was sent.'],
    ['the press is still under way', { why: 'unconfirmed' as const, trying: true, nothingSent: true }, 'Hazel: not confirmed yet. Still trying.']
  ])('says on the screen that %s', async (_, state, words) => {
    vi.mocked(sendStop).mockImplementationOnce(async () => {
      Object.assign(stopState, { phase: 'failed', printerName: 'Hazel', trying: false, nothingSent: false, ...state })
      return 'failed'
    })
    const { emit, say } = screen()
    await expect(bridge.host.rpc('printer.gcode.script', { script: 'M112' })).rejects.toThrow()
    expect(say).toHaveBeenLastCalledWith(words)
    expect(emit).not.toHaveBeenCalled()
    stopState.phase = 'idle'
  })

  it.each([
    ['this press', false, 'The stop did not reach the printer.'],
    ['another press, which has the notice by now', true, 'The stop is not confirmed.']
  ])('takes its error from %s', async (_, taken, message) => {
    const mine = {} as never
    vi.mocked(stopShown).mockReturnValueOnce(mine).mockReturnValueOnce(taken ? {} as never : mine)
    vi.mocked(sendStop).mockImplementationOnce(async () => {
      Object.assign(stopState, { phase: 'failed', trying: false, nothingSent: true, why: 'unreachable' })
      return 'failed'
    })
    screen()
    await expect(bridge.host.rpc('printer.emergency_stop', {})).rejects.toThrow(message)
    stopState.phase = 'idle'
  })

  it('still refuses a start word', async () => {
    vi.mocked(sendStop).mockClear()
    const { emit } = screen()
    await expect(bridge.host.rpc('printer.gcode.script', { script: 'M24' })).rejects.toThrow()
    expect(sendStop).not.toHaveBeenCalled()
    expect(emit).not.toHaveBeenCalled()
  })
})

describe('a queue call from the printer screen (KAN-13309)', () => {
  function screen (yes: boolean) {
    const emit = vi.fn(async () => 'ok')
    const confirm = vi.fn(async () => yes)
    ;(M1Screen as unknown as { options: { methods: { connect: () => void } } }).options.methods.connect.call({
      $refs: { frame: {} },
      $store: { state: { config: { apiUrl: 'http://walnut' }, socket: { connectionId: 1 } }, getters: { 'config/getDisplayName': 'Walnut' }, subscribeAction: () => () => {} },
      $socket: { emit },
      $confirm: confirm,
      rpcRefusal: () => '',
      say: vi.fn(),
      awaitHello: () => {}
    })
    return { emit, confirm }
  }

  // No printer answers these reads, so the screen's add is one that may warm the bed.
  it('asks about the plate, and sends nothing on a no', async () => {
    const { emit, confirm } = screen(false)
    await expect(bridge.host.rpc('server.job_queue.post_job', { filenames: ['a.gcode'] })).rejects.toThrow('Nothing was added')
    expect(confirm).toHaveBeenCalledWith('Walnut warms its bed as soon as a job is added. Is its plate empty?', expect.anything())
    expect(emit).not.toHaveBeenCalled()
  })

  it('sends it on a yes', async () => {
    const { emit } = screen(true)
    await expect(bridge.host.rpc('server.job_queue.post_job', { filenames: ['a.gcode'] })).resolves.toBe('ok')
    expect(emit).toHaveBeenCalledTimes(1)
  })
})
