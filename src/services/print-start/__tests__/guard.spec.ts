import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpClientActions } from '@/api/httpClientActions'
import { SocketActions } from '@/api/socketActions'
import { EventBus } from '@/eventBus'
import {
  CHECK_FAILED_MESSAGE, guardedStart, PAUSED_MESSAGE, RUNNING_MESSAGE, START_CHECK_MS, START_CHECK_QUERY, START_HOLD_MS
} from '../guard'
import { startPrintOnSelected, startQueueOnSelected } from '../selected'
import { fresh } from './fresh'

const get = () => vi.spyOn(httpClientActions, 'get')
const answer = (state?: string, paused?: boolean) => get().mockResolvedValue(fresh(state, paused) as never)
const printer = () => 'http://hazel.local'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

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

  it('uses the path\'s own words for a printing printer', async () => {
    answer('printing')
    await expect(guardedStart({ key: 'words', start: vi.fn(), busy: () => 'Hazel is busy.' }))
      .resolves.toMatchObject({ message: 'Hazel is busy.' })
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
    void guardedStart({ key: printer(), start: vi.fn() })
    const Vue = (await import('vue')).default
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
