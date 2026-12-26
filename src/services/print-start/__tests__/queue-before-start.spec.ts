/**
 * Every start reads the printer's job queue beside the printer itself
 * (KAN-13890): a queue that starts jobs by itself would start a second print.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpClientActions } from '@/api/httpClientActions'
import { SocketActions } from '@/api/socketActions'
import { EventBus } from '@/eventBus'
import { guardedStart, QUEUE_STATUS_MS, QUEUE_STATUS_PATH, START_CHECK_QUERY } from '../guard'
import { sendTypedStart, startPrintOnSelected, startQueueOnSelected } from '../selected'
import { fresh } from './fresh'

const printer = () => 'http://hazel.local'
const queue = (state: string, jobs: number) => ({ status: 200, data: { result: { queue_state: state, queued_jobs: Array.from({ length: jobs }, (_, i) => ({ job_id: String(i), filename: 'b.gcode' })) } } })

/** The printer is idle; its queue answers as given. */
const answering = (queueAnswer: () => Promise<unknown>) => vi.spyOn(httpClientActions, 'get')
  .mockImplementation(((url: string) => url === QUEUE_STATUS_PATH ? queueAnswer() : Promise.resolve(fresh())) as never)

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

async function press () {
  const start = vi.spyOn(SocketActions, 'printerPrintStart').mockResolvedValue(undefined)
  const said = vi.spyOn(EventBus, '$emit')
  const sent = await startPrintOnSelected('a.gcode', { printer })
  return { sent, start, said: said.mock.calls.map(call => String(call[0])) }
}

describe('the queue is read before a start', () => {
  it('starts nothing where the queue starts jobs by itself, and says what to do', async () => {
    answering(async () => queue('ready', 1))
    const { sent, start, said } = await press()
    expect(sent).toBe(false)
    expect(start).not.toHaveBeenCalled()
    expect(said).toContain('The printer\'s queue starts prints by itself. Pause the queue first, or add this to it.')
  })

  it.each([
    ['is paused with a job in it', async () => queue('paused', 1)],
    ['is empty', async () => queue('ready', 0)],
    ['is not there at all', async () => ({ status: 404, data: '' })]
  ])('starts where the queue %s', async (_, answer) => {
    const get = answering(answer)
    const { sent, start } = await press()
    expect(sent).toBe(true)
    expect(start).toHaveBeenCalledWith('a.gcode')
    expect(get.mock.calls.map(call => call[0])).toEqual([QUEUE_STATUS_PATH, START_CHECK_QUERY])
  })

  it.each([
    ['refuses', async () => ({ status: 403, data: '' })],
    ['fails', async () => { throw new Error('gone') }],
    ['answers something else', async () => ({ status: 200, data: { result: {} } })]
  ])('starts nothing where the queue read %s', async (_, answer) => {
    answering(answer)
    const { sent, start, said } = await press()
    expect(sent).toBe(false)
    expect(start).not.toHaveBeenCalled()
    expect(said).toContain('The printer\'s queue could not be read. Nothing was started.')
  })

  it('starts nothing where the queue does not answer in time', async () => {
    vi.useFakeTimers()
    answering(() => new Promise(() => {}))
    const start = vi.spyOn(SocketActions, 'printerPrintStart').mockResolvedValue(undefined)
    const sent = startPrintOnSelected('a.gcode', { printer })
    await vi.advanceTimersByTimeAsync(QUEUE_STATUS_MS)
    await expect(sent).resolves.toBe(false)
    expect(start).not.toHaveBeenCalled()
  })

  it('holds a typed start the same way', async () => {
    answering(async () => queue('ready', 1))
    const send = vi.fn()
    await expect(sendTypedStart('SDCARD_PRINT_FILE FILENAME=a.gcode', send, { printer })).resolves.toBe(false)
    expect(send).not.toHaveBeenCalled()
  })

  it('does not wait for the queue to resume a paused print', async () => {
    vi.spyOn(httpClientActions, 'get').mockImplementation(((url: string) => url === QUEUE_STATUS_PATH ? new Promise(() => {}) : Promise.resolve(fresh('paused', true))) as never)
    const send = vi.fn()
    await expect(sendTypedStart('M24', send, { printer })).resolves.toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('starts the queue itself with jobs waiting in it', async () => {
    answering(async () => queue('ready', 1))
    const start = vi.spyOn(SocketActions, 'serverJobQueueStart').mockResolvedValue(undefined)
    await expect(startQueueOnSelected({ printer })).resolves.toBe(true)
    expect(start).toHaveBeenCalledTimes(1)
  })

  it('a stop pressed while the queue is still being read ends the start', async () => {
    let answer: (value: unknown) => void = () => {}
    const start = vi.fn()
    const outcome = guardedStart({
      key: 'slow',
      start,
      read: async () => fresh().data,
      readQueue: () => new Promise(resolve => { answer = () => resolve({ status: 404, body: null }) })
    })
    const { notePrintInterrupted } = await import('../interrupt')
    notePrintInterrupted()
    answer(null)
    await expect(outcome).resolves.toMatchObject({ kind: 'held', why: 'interrupted' })
    expect(start).not.toHaveBeenCalled()
  })
})
