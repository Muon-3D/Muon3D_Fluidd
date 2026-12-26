/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpClientActions } from '@/api/httpClientActions'
import { SocketActions } from '@/api/socketActions'
import { setPageWaitsSource } from '@/router/printerSlugSource'
import { EventBus } from '@/eventBus'
import { noteHttpRequest, noteSocketRequest } from '../interrupt'
import {
  addToSelectedQueue, isAddingToQueue, queueConfirm, queueMayHeat, queuePlateQuestion, reorderSelectedQueue, QUEUE_CONFIG_QUERY, QUEUE_INTERRUPTED_MESSAGE, QUEUE_READ_MS,
  type QueueAddOptions
} from '../queue-add'

const reads = (state: string | Error, config: Record<string, unknown> | Error) => async (path: string) => {
  const value = path === QUEUE_CONFIG_QUERY ? config : state
  if (value instanceof Error) throw value
  return path === QUEUE_CONFIG_QUERY ? { result: { config: value } } : { result: { status: { print_stats: { state: value } } } }
}
const ON = { preheat_on_queue: { enable: true, timeout: 480 } }
const OFF = { preheat_on_queue: { enable: false } }
const refused = new Error('403')

const answer = (state: string, config: Record<string, unknown>) =>
  vi.spyOn(httpClientActions, 'get').mockImplementation((async (path: string) => ({ status: 200, data: await reads(state, config)(path) })) as never)

const options = (yes = true, over: Partial<QueueAddOptions> = {}) => {
  const confirm = vi.fn(async () => yes)
  return { confirm, printer: () => 'http://walnut', name: 'Walnut', ...over }
}

afterEach(() => { setPageWaitsSource(() => null); vi.restoreAllMocks(); vi.useRealTimers() })
describe('whether adding may warm the bed (KAN-13309)', () => {
  it.each([
    ['standby', ON, true],
    ['complete', ON, true],
    ['standby', OFF, false],
    ['standby', {}, false],
    ['printing', ON, false],
    ['paused', ON, false],
    ['standby', refused, true],
    [refused, ON, true],
    [refused, OFF, false]
  ])('%s with %o: %s', async (state, config, heats) => {
    expect(await queueMayHeat(reads(state, config))).toBe(heats)
  })

  it('counts a printer that does not answer as one that may', async () => {
    vi.useFakeTimers()
    const pending = queueMayHeat(() => new Promise(() => {}))
    await vi.advanceTimersByTimeAsync(QUEUE_READ_MS)
    expect(await pending).toBe(true)
  })
})

describe('adding to the selected printer\'s queue', () => {
  const post = () => vi.spyOn(SocketActions, 'serverJobQueuePostJob').mockImplementation(vi.fn() as never)

  it.each([true, false])('asks, naming the printer, and adds only on a yes (%s)', async yes => {
    answer('standby', ON)
    const sent = post()
    const ask = options(yes)
    expect(await addToSelectedQueue(['a.gcode'], ask)).toBe(yes)
    expect(ask.confirm).toHaveBeenCalledWith(queuePlateQuestion('Walnut'))
    expect(sent).toHaveBeenCalledTimes(yes ? 1 : 0)
  })

  it('asks nothing while a print runs', async () => {
    answer('printing', ON)
    const sent = post()
    const ask = options()
    await addToSelectedQueue(['a.gcode'], ask)
    expect(ask.confirm).not.toHaveBeenCalled()
    expect(sent).toHaveBeenCalledWith(['a.gcode'])
  })

  it('adds nothing when the printer changed under the question', async () => {
    answer('standby', ON)
    const sent = post()
    let at = 'http://walnut'
    const ask = options(true, { printer: () => at, confirm: async () => { at = 'http://oak'; return true } })
    expect(await addToSelectedQueue(['a.gcode'], ask)).toBe(false)
    expect(sent).not.toHaveBeenCalled()
  })

  it('adds nothing from a page whose printer is still opening', async () => {
    answer('printing', ON)
    const sent = post()
    setPageWaitsSource(() => 'Oak')
    expect(await addToSelectedQueue(['a.gcode'], options())).toBe(false)
    expect(sent).not.toHaveBeenCalled()
  })

  it('says so when a second press comes while one is under way, and shows it as working', async () => {
    answer('standby', ON)
    post()
    const say = vi.spyOn(EventBus, '$emit')
    let no: (yes: boolean) => void = () => {}
    const confirm = vi.fn(() => new Promise<boolean>(resolve => { no = resolve }))
    const ask = options(true, { confirm })
    const first = addToSelectedQueue(['a.gcode'], ask)
    expect(isAddingToQueue('http://walnut')).toBe(true)
    expect(await addToSelectedQueue(['a.gcode'], ask)).toBe(false)
    expect(say).toHaveBeenCalledWith('Still adding to Walnut\'s queue.', expect.anything())
    await vi.waitFor(() => expect(confirm).toHaveBeenCalled())
    no(false)
    await first
    expect(isAddingToQueue('http://walnut')).toBe(false)
  })

  it('names what a yes confirms', () => {
    const confirm = vi.fn()
    queueConfirm({ $confirm: confirm })('?')
    expect(confirm).toHaveBeenCalledWith('?', expect.objectContaining({ buttonTrueText: 'It\'s empty, add', buttonFalseText: 'Not now', safeFirst: true }))
  })

  it('takes one press at a time', async () => {
    answer('standby', ON)
    const sent = post()
    const ask = options()
    await Promise.all([addToSelectedQueue(['a.gcode'], ask), addToSelectedQueue(['a.gcode'], ask)])
    expect(sent).toHaveBeenCalledTimes(1)
  })
})

describe('reordering the queue', () => {
  const jobs = (...ids: string[]) => ids.map(id => ({ job_id: id, filename: `${id}.gcode` }))

  it.each([
    [jobs('b', 'a', 'c'), ['a', 'b']],
    [jobs('a', 'c', 'b'), ['b', 'c', 'a']],
    [jobs('a', 'b', 'c'), []]
  ])('moves jobs to the front, and adds none', async (wanted, moved) => {
    const jump = vi.spyOn(SocketActions, 'serverJobQueueJump').mockImplementation(vi.fn() as never)
    const sent = vi.spyOn(SocketActions, 'serverJobQueuePostJob')
    const ask = options()
    await reorderSelectedQueue(jobs('a', 'b', 'c'), wanted, ask)
    expect(jump.mock.calls.map(c => c[0])).toEqual(moved)
    expect(sent).not.toHaveBeenCalled()
    expect(ask.confirm).not.toHaveBeenCalled()
  })

  it('asks before it takes the queue out of a printer too old to move jobs', async () => {
    answer('standby', ON)
    const gone = vi.spyOn(SocketActions, 'serverJobQueueDeleteJobs').mockImplementation(vi.fn() as never)
    const sent = vi.spyOn(SocketActions, 'serverJobQueuePostJob').mockImplementation(vi.fn() as never)
    await reorderSelectedQueue(jobs('a', 'b'), jobs('b', 'a'), options(false), false)
    expect(gone).not.toHaveBeenCalled()
    expect(sent).not.toHaveBeenCalled()
    await reorderSelectedQueue(jobs('a', 'b'), jobs('b', 'a'), options(), false)
    expect(sent).toHaveBeenCalledWith(['b.gcode', 'a.gcode'])
  })
})

describe('a stop, cancel or pause while the question is open (KAN-13897)', () => {
  it.each([
    ['the emergency stop', () => noteHttpRequest('/printer/emergency_stop')],
    ['a cancel', () => noteSocketRequest('printer.print.cancel')],
    ['a pause', () => noteSocketRequest('printer.print.pause')]
  ])('%s: a yes after it adds nothing, and says why', async (_, press) => {
    answer('standby', ON)
    const sent = vi.spyOn(SocketActions, 'serverJobQueuePostJob').mockImplementation(vi.fn() as never)
    const said = vi.spyOn(EventBus, '$emit')
    const confirm = vi.fn(async () => { press(); return true })
    expect(await addToSelectedQueue(['a.gcode'], options(true, { confirm }))).toBe(false)
    expect(sent).not.toHaveBeenCalled()
    expect(said).toHaveBeenCalledWith(QUEUE_INTERRUPTED_MESSAGE, expect.anything())
  })
})
