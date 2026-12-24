import Vue from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpClientActions } from '@/api/httpClientActions'
import { SocketActions } from '@/api/socketActions'
import { EventBus } from '@/eventBus'
import {
  CHECK_FAILED_MESSAGE, guardedStart, INTERRUPTED_MESSAGE, PAUSED_MESSAGE, RUNNING_MESSAGE, START_CHECK_MS, START_CHECK_QUERY, START_HOLD_MS
} from '../guard'
import { sendTypedStart, sendTypedStop, startPrintOnSelected, startQueueOnSelected } from '../selected'
import { typedHasStop, typedIsOnlyStop, typedLooksLikeStop, typedStartsPrint } from '../typed'
import { commandOf } from '@/services/console/typed-gcode'
import { interruptMark, noteHttpRequest, noteSocketRequest } from '../interrupt'
import { sendStop } from '@/services/control/emergency-stop'
import { WebSocketClient } from '@/plugins/socketClient'
import { fresh } from './fresh'

const get = () => vi.spyOn(httpClientActions, 'get')
const answer = (state?: string, paused?: boolean) => get().mockResolvedValue(fresh(state, paused) as never)
const printer = () => 'http://hazel.local'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

/** The real socket client over a connection that records what is sent. */
function socket () {
  const send = vi.fn()
  const client = new WebSocketClient({
    url: 'ws://hazel.local/websocket',
    store: { state: { socket: { disconnecting: false, connecting: false } }, dispatch: vi.fn(), commit: vi.fn() } as never
  })
  client.connection = { readyState: 1, send, close: vi.fn() } as never
  return { client, send }
}

describe('the check before a start', () => {
  it.each(['standby', 'complete', 'cancelled', 'error'])('starts a %s printer, read fresh right before', async state => {
    const read = answer(state)
    const start = vi.fn(async () => 'ok')
    const outcome = await guardedStart({ key: `s-${state}`, start })
    expect(read).toHaveBeenCalledWith(START_CHECK_QUERY, expect.objectContaining({ timeout: START_CHECK_MS }))
    expect(start).toHaveBeenCalledTimes(1)
    expect(outcome.kind).toBe('sent')
  })

  it.each([
    ['paused', false, PAUSED_MESSAGE],
    ['standby', true, PAUSED_MESSAGE],
    ['printing', false, RUNNING_MESSAGE],
    ['something-new', false, CHECK_FAILED_MESSAGE]
  ])('starts nothing for %s (pause flag %s)', async (state, paused, message) => {
    answer(state as string, paused as boolean)
    const start = vi.fn()
    await expect(guardedStart({ key: 'held', start })).resolves.toMatchObject({ kind: 'held', message })
    expect(start).not.toHaveBeenCalled()
  })

  it('takes a null pause flag as a printer with no [pause_resume]', async () => {
    answer('standby', null as never)
    await expect(guardedStart({ key: 'no-pause', start: vi.fn() })).resolves.toMatchObject({ kind: 'sent' })
  })

  it('starts nothing when the read fails', async () => {
    get().mockRejectedValue(new Error('Network Error'))
    const start = vi.fn()
    await expect(guardedStart({ key: 'failed', start })).resolves.toMatchObject({ kind: 'held', message: CHECK_FAILED_MESSAGE })
    get().mockResolvedValue({ status: 503, data: '' } as never)
    await expect(guardedStart({ key: 'failed', start })).resolves.toMatchObject({ message: CHECK_FAILED_MESSAGE })
    expect(start).not.toHaveBeenCalled()
  })

  it('starts nothing when the read takes over 3 s', async () => {
    vi.useFakeTimers()
    get().mockReturnValue(new Promise(() => {}) as never)
    const start = vi.fn()
    const outcome = guardedStart({ key: 'slow', start })
    await vi.advanceTimersByTimeAsync(3001)
    await expect(outcome).resolves.toMatchObject({ kind: 'held', message: CHECK_FAILED_MESSAGE })
    expect(start).not.toHaveBeenCalled()
  })

  it('makes one start for a double press, and takes the next one once the printer has answered', async () => {
    answer()
    let done: () => void = () => {}
    const start = vi.fn(() => new Promise<void>(resolve => { done = resolve }))
    const [first, second] = await Promise.all([guardedStart({ key: 'twice', start }), guardedStart({ key: 'twice', start })])
    expect([first.kind, second.kind]).toEqual(['sent', 'pending'])
    await expect(guardedStart({ key: 'twice', start })).resolves.toEqual({ kind: 'pending' })
    expect(start).toHaveBeenCalledTimes(1)
    done()
    if (first.kind === 'sent') await first.done
    await expect(guardedStart({ key: 'twice', start })).resolves.toMatchObject({ kind: 'sent' })
  })

  it('does not hold a later start for ever when no answer comes', async () => {
    vi.useFakeTimers()
    answer()
    const start = vi.fn(() => new Promise<void>(() => {}))
    await guardedStart({ key: 'silent', start })
    await vi.advanceTimersByTimeAsync(START_HOLD_MS)
    await expect(guardedStart({ key: 'silent', start })).resolves.toMatchObject({ kind: 'sent' })
  })

  it('shows the printer\'s own sentence from a 409', async () => {
    answer()
    const refused = Object.assign(new Error('Request failed with status code 409'), {
      response: { status: 409, data: { error: { code: 409, message: 'The plate has not been cleared.' } } }
    })
    const outcome = await guardedStart({ key: '409', start: () => Promise.reject(refused) })
    if (outcome.kind !== 'sent') throw new Error('not sent')
    await expect(outcome.done).rejects.toThrow('The plate has not been cleared.')
  })

  it('never stands between resume, pause, cancel or the stop and the printer', async () => {
    get().mockReturnValue(new Promise(() => {}) as never)
    const emit = vi.fn(async () => 'ok')
    const socket = vi.spyOn(SocketActions, 'printerPrintStart')
    guardedStart({ key: 'hung', start: vi.fn() })
    const before = Vue.$socket
    Vue.$socket = { emit } as never
    try {
      await SocketActions.printerPrintResume()
      await SocketActions.printerPrintPause()
      await SocketActions.printerPrintCancel()
      await SocketActions.printerEmergencyStop()
    } finally {
      Vue.$socket = before
    }
    const sent = (emit.mock.calls as unknown as string[][]).map(call => call[0])
    expect(sent).toEqual(expect.arrayContaining(['printer.print.resume', 'printer.print.pause', 'printer.print.cancel', 'printer.emergency_stop']))
    expect(socket).not.toHaveBeenCalled()
  })
})

describe('a stop, cancel or pause pressed while the printer is still being asked', () => {

  it.each([
    ['the stop', 'printer.emergency_stop', () => SocketActions.printerEmergencyStop()],
    ['cancel', 'printer.print.cancel', () => SocketActions.printerPrintCancel()],
    ['pause', 'printer.print.pause', () => SocketActions.printerPrintPause()]
  ])('ends the start: %s goes out at once, once, and the late "standby" starts nothing', async (_name, method, press) => {
    let late: (value: unknown) => void = () => {}
    get().mockReturnValue(new Promise(resolve => { late = resolve }) as never)
    const { client, send } = socket()
    const before = Vue.$socket
    Vue.$socket = client as never
    const start = vi.fn()
    try {
      const pending = guardedStart({ key: `press-${method}`, start })
      press()
      expect(send).toHaveBeenCalledTimes(1)
      expect(JSON.parse(send.mock.calls[0][0]).method).toBe(method)
      late(fresh('standby'))
      await expect(pending).resolves.toMatchObject({ kind: 'held', why: 'interrupted', message: INTERRUPTED_MESSAGE })
      expect(start).not.toHaveBeenCalled()
      expect(send).toHaveBeenCalledTimes(1)
    } finally {
      Vue.$socket = before
    }
  })

  it.each([
    ['a stop button', () => { sendStop(null) }],
    ['a typed CANCEL_PRINT', () => noteSocketRequest('printer.gcode.script', { script: 'CANCEL_PRINT' })],
    ['a cancel over HTTP', () => noteHttpRequest('/printer/print/cancel')]
  ])('ends it too from %s', async (_name, press) => {
    let late: (value: unknown) => void = () => {}
    get().mockReturnValue(new Promise(resolve => { late = resolve }) as never)
    const start = vi.fn()
    const pending = guardedStart({ key: 'press', start })
    press()
    late(fresh('standby'))
    await expect(pending).resolves.toMatchObject({ why: 'interrupted' })
    expect(start).not.toHaveBeenCalled()
  })

  it('leaves a resume, and a press made before the start was asked for, out of it', async () => {
    noteSocketRequest('printer.print.cancel')
    answer()
    const pending = guardedStart({ key: 'resume', start: vi.fn() })
    noteSocketRequest('printer.print.resume')
    await expect(pending).resolves.toMatchObject({ kind: 'sent' })
  })
})

describe('typed G-code that starts a print', () => {
  const options = (paused = false) => ({ printer, paused: () => paused })

  it.each([
    ['SDCARD_PRINT_FILE FILENAME=a.gcode', true],
    ['sdcard_print_file filename=a.gcode', true],
    ['M24', true],
    ['M23 a.gcode\nM24', true],
    ['M23 a.gcode', true],
    ['m  23 a.gcode', false],
    ['M 24', false],
    ['N5 M 24*3', false],
    ['N1.5 M24', true],
    ['M112', false],
    ['G28', false],
    ['; M24', false]
  ])('%j starts a print: %s', (script, starts) => {
    expect(typedStartsPrint(script)).toBe(starts)
  })

  it('sends the whole submission once the printer allows it, and none of it when it does not', async () => {
    const send = vi.fn()
    answer('printing')
    await expect(sendTypedStart('G28\nSDCARD_PRINT_FILE FILENAME=a.gcode', send, options())).resolves.toBe(false)
    expect(send).not.toHaveBeenCalled()
    answer('standby')
    await expect(sendTypedStart('G28\nSDCARD_PRINT_FILE FILENAME=a.gcode', send, options())).resolves.toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('sends M24 on a paused print as the resume it is, whether the screen or the printer says paused', async () => {
    const send = vi.fn()
    const read = answer('paused')
    await expect(sendTypedStart('M24', send, options(true))).resolves.toBe(true)
    expect(read).not.toHaveBeenCalled()
    await expect(sendTypedStart('M24', send, options(false))).resolves.toBe(true)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('checks M23 with M24 as a new start', async () => {
    const send = vi.fn()
    answer('paused')
    await expect(sendTypedStart('M23 b.gcode\nM24', send, options(true))).resolves.toBe(false)
    expect(send).not.toHaveBeenCalled()
  })
})

describe('M23 on its own', () => {
  it.each([
    ['paused', PAUSED_MESSAGE],
    ['printing', RUNNING_MESSAGE],
    ['something-new', CHECK_FAILED_MESSAGE]
  ])('is not sent while the printer is %s', async (state, message) => {
    answer(state)
    const send = vi.fn()
    const said = vi.spyOn(EventBus, '$emit')
    await expect(sendTypedStart('M23 a.gcode', send, { printer, paused: () => state === 'paused' })).resolves.toBe(false)
    expect(send).not.toHaveBeenCalled()
    expect(said).toHaveBeenCalledWith(message, expect.anything())
  })

  it('is not sent when the printer cannot be read', async () => {
    get().mockRejectedValue(new Error('Network Error'))
    const send = vi.fn()
    await expect(sendTypedStart('M23 a.gcode', send, { printer, paused: () => false })).resolves.toBe(false)
    expect(send).not.toHaveBeenCalled()
  })

  it.each(['standby', 'complete', 'cancelled', 'error'])('goes on a %s printer', async state => {
    answer(state)
    const send = vi.fn()
    await expect(sendTypedStart('M23 a.gcode', send, { printer, paused: () => false })).resolves.toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
  })
})

describe('typed G-code with an emergency stop in it', () => {
  const store = { state: {} } as never

  it.each([
    ['M112', 'M112'], ['N-3 M112', 'M112'], ['N10#M112', 'M112'], ['M112X', 'M112'], ['M 112', 'M 112'], ['M112.5', 'M112.5'], ['M112 # x', 'M112 #'],
    ['#M23', '#M23'], ['M 24', 'M 24'], ['N1.5 M24', 'M24'], ['M23 20mm_cube.gcode', 'M23'], ['M117 M112', 'M117'], ['SDCARD_PRINT_FILE FILENAME=a.gcode', 'SDCARD_PRINT_FILE']
  ])('reads %j as the printer does: %j', (line, command) => {
    expect(commandOf(line)).toBe(command)
  })

  it('sends the real stop before the script, never behind one already running', () => {
    const { client, send } = socket()
    const before = Vue.$socket
    Vue.$socket = client as never
    try {
      SocketActions.printerGcodeScript('M190 S60')
      const open = { state: { config: { apiUrl: 'http://hazel.local' } }, getters: {} } as never
      sendTypedStop('M112\nM24', { canSend: true, send: () => SocketActions.printerGcodeScript('M112\nM24'), store: open, entry: vi.fn() })
    } finally {
      Vue.$socket = before
    }
    const sent = send.mock.calls.map(call => JSON.parse(call[0]).method).filter(m => m === 'printer.gcode.script' || m === 'printer.emergency_stop')
    expect(sent).toEqual(['printer.gcode.script', 'printer.emergency_stop', 'printer.gcode.script'])
  })
  it.each([
    'M112\nM24',
    'SDCARD_PRINT_FILE FILENAME=a.gcode\nM112',
    'G28\nm112\nM23 a.gcode',
    'M112 ; stop\nM24'
  ])('%j goes at once, whole, with no read of the printer', script => {
    const read = answer('paused')
    const send = vi.fn()
    expect(typedHasStop(script)).toBe(true)
    sendTypedStop(script, { canSend: true, send, store, entry: vi.fn() })
    expect(send).toHaveBeenCalledTimes(1)
    expect(read).not.toHaveBeenCalled()
  })

  // The table on KAN-13311: how the pinned Klipper reads each spelling (gcode.py, _process_commands).
  it.each(['M112', 'm112', 'N10 M112', 'N M112', 'N1.5 M112', 'N-3 M112', 'N10#M112', 'M112 ; x', '  M112  ', 'M112X'])('%j is M112 to the printer: the script goes whole, at once', line => {
    expect(typedIsOnlyStop(line)).toBe(true)
    for (const script of [`${line}\nM24`, `SDCARD_PRINT_FILE FILENAME=a.gcode\n${line}`]) {
      const send = vi.fn()
      expect(typedHasStop(script)).toBe(true)
      expect(typedLooksLikeStop(script)).toBe(false)
      expect(sendTypedStop(script, { canSend: true, send, store, entry: vi.fn() })).toBe(true)
      expect(send).toHaveBeenCalledTimes(1)
    }
  })

  it.each(['M 112', 'N10 M 112', 'M112 # x', 'M112.5', 'M0112', 'M1 12', '(M112)', 'N1.5 M 112', '#M112', 'M 112\nM23 x\nM24'])('%j only looks like a stop: the stop goes by itself, the script does not', line => {
    for (const script of [line, `${line}\nM24`, `SDCARD_PRINT_FILE FILENAME=a.gcode\n${line}`]) {
      const send = vi.fn()
      const entry = vi.fn()
      expect(typedHasStop(script)).toBe(false)
      expect(typedLooksLikeStop(script)).toBe(true)
      expect(sendTypedStop(script, { canSend: true, send, store, entry })).toBe(false)
      expect(send).not.toHaveBeenCalled()
      expect(entry).toHaveBeenCalledWith('Only the emergency stop was sent.')
    }
  })

  it.each(['M1120', 'M11', 'M12', 'G28', 'M24', '; M112', '  ;M112', 'M117 M112'])('%j is no stop', line => {
    expect(typedHasStop(line)).toBe(false)
    expect(typedLooksLikeStop(line)).toBe(false)
  })

  it.each(['M24', 'm24', 'N10 M24', 'N M24', 'N1.5 M24', 'N-3 M24', 'N10#M24', 'M24 ; x', 'M23 x', 'm23 20mm_cube.gcode', 'N5 M23 1.gcode'])('%j is a start to the printer', line => {
    expect(typedStartsPrint(line)).toBe(true)
  })

  it.each(['M 24', 'N10 M 24', 'M24.5', '#M23', 'M 23 x', 'M24 # x'])('%j is an unknown command to the printer: not a start', line => {
    expect(typedStartsPrint(line)).toBe(false)
  })

  it('does not take a comment for a stop', () => {
    expect(typedHasStop('; M112\nM24')).toBe(false)
    expect(typedIsOnlyStop('M112 ; stop')).toBe(true)
  })
})

describe('one start at a time, and only for the printer that was asked', () => {
  it('sends one print for two presses while the printer has not answered', async () => {
    answer()
    const emit = vi.fn(() => new Promise(() => {}))
    const before = Vue.$socket
    Vue.$socket = { emit } as never
    try {
      await startPrintOnSelected('a.gcode', { printer: () => 'http://one.local' })
      await startPrintOnSelected('a.gcode', { printer: () => 'http://one.local' })
    } finally {
      Vue.$socket = before
    }
    expect(emit).toHaveBeenCalledTimes(1)
  })

  it('counts a press made since the work began, not only since the read', async () => {
    answer()
    const since = interruptMark()
    noteSocketRequest('printer.print.cancel')
    const start = vi.fn()
    await expect(guardedStart({ key: 'since', since, start })).resolves.toMatchObject({ why: 'interrupted' })
    expect(start).not.toHaveBeenCalled()
  })
})

describe('starts on the selected printer', () => {
  it('sends the print, or says why not', async () => {
    const start = vi.spyOn(SocketActions, 'printerPrintStart').mockResolvedValue(undefined)
    const said = vi.spyOn(EventBus, '$emit')
    answer('standby', true)
    await expect(startPrintOnSelected('a.gcode', { printer })).resolves.toBe(false)
    expect(start).not.toHaveBeenCalled()
    expect(said).toHaveBeenCalledWith(PAUSED_MESSAGE, expect.objectContaining({ type: 'error' }))
    answer('complete')
    await expect(startPrintOnSelected('a.gcode', { printer })).resolves.toBe(true)
    expect(start).toHaveBeenCalledWith('a.gcode')
  })

  it('starts the queue only past the same check', async () => {
    const queue = vi.spyOn(SocketActions, 'serverJobQueueStart').mockResolvedValue(undefined)
    answer('paused')
    await startQueueOnSelected({ printer })
    expect(queue).not.toHaveBeenCalled()
    answer('printing')
    const said = vi.spyOn(EventBus, '$emit')
    await startQueueOnSelected({ printer })
    expect(queue).not.toHaveBeenCalled()
    expect(said).toHaveBeenCalledWith("A print is running. You can resume the queue when it's finished.", expect.anything())
    answer('standby')
    await startQueueOnSelected({ printer })
    expect(queue).toHaveBeenCalledTimes(1)
  })

  it('sends nothing when the printer changed during the read', async () => {
    const start = vi.spyOn(SocketActions, 'printerPrintStart').mockResolvedValue(undefined)
    answer()
    let asked = 0
    await expect(startPrintOnSelected('a.gcode', { printer: () => (asked++ ? 'http://other' : 'http://hazel.local') })).resolves.toBe(false)
    expect(start).not.toHaveBeenCalled()
  })
})
