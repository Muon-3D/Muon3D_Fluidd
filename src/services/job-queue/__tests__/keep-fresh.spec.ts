import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SocketActions } from '@/api/socketActions'
import { keepQueueFresh, setQueueDrag, QUEUE_REFRESH_GIVE_UP_MS, QUEUE_REFRESH_MS } from '../keep-fresh'

const queue = (...ids: string[]) => ({ queue_state: 'paused', queued_jobs: ids.map(id => ({ job_id: id })) })
const fakeStore = (supported = true) => {
  let switched: () => void = () => {}
  const store = {
    state: { config: { apiUrl: 'http://walnut' }, jobQueue: queue('a', 'b') },
    getters: { 'server/componentSupport': () => supported },
    dispatch: vi.fn(),
    watch: vi.fn((_get: unknown, run: () => void) => { switched = run; return () => {} }),
    switchTo (apiUrl: string) { store.state.config.apiUrl = apiUrl; switched() }
  }
  return store
}

let visibility = 'visible'
const see = (state: 'visible' | 'hidden') => {
  visibility = state
  document.dispatchEvent(new Event('visibilitychange'))
}
const stops: Array<() => void> = []
const watch = (store: ReturnType<typeof fakeStore>) => { const stop = keepQueueFresh(store); stops.push(stop); return stop }
const read = (answer: () => unknown = () => queue('a', 'b')) =>
  vi.spyOn(SocketActions, 'serverJobQueueRead').mockImplementation((async () => answer()) as never)
/** Each read waits to be answered by hand. */
const slowRead = () => {
  const answers: Array<(value: unknown) => void> = []
  read(() => new Promise(resolve => answers.push(resolve)))
  return answers
}
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  visibility = 'visible'
  vi.useFakeTimers()
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility as DocumentVisibilityState)
})
afterEach(() => {
  stops.splice(0).forEach(stop => stop())
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('a queue list on screen (KAN-13309)', () => {
  it('reads again on focus, on coming back, and every few seconds', async () => {
    const asked = read()
    watch(fakeStore())
    window.dispatchEvent(new Event('focus'))
    await wait(0)
    expect(asked).toHaveBeenCalledTimes(1)
    see('hidden')
    see('visible')
    await wait(0)
    expect(asked).toHaveBeenCalledTimes(2)
    await wait(QUEUE_REFRESH_MS)
    expect(asked).toHaveBeenCalledTimes(3)
  })

  it('only reads: nothing is started, resumed, moved or added', async () => {
    const others = (['serverJobQueueStart', 'serverJobQueuePause', 'serverJobQueueJump', 'serverJobQueuePostJob', 'serverJobQueueDeleteJobs'] as const)
      .map(name => vi.spyOn(SocketActions, name))
    read(() => queue('b', 'a'))
    const store = fakeStore()
    watch(store)
    window.dispatchEvent(new Event('focus'))
    await wait(3 * QUEUE_REFRESH_MS)
    others.forEach(other => expect(other).not.toHaveBeenCalled())
    expect(store.dispatch.mock.calls.every(([type]) => type === 'jobQueue/onJobQueueStatus')).toBe(true)
  })

  it('takes a new order, and leaves an unchanged queue alone', async () => {
    let answer = queue('a', 'b')
    read(() => answer)
    const store = fakeStore()
    watch(store)
    await wait(QUEUE_REFRESH_MS)
    expect(store.dispatch).not.toHaveBeenCalled()
    answer = queue('b', 'a')
    await wait(QUEUE_REFRESH_MS)
    expect(store.dispatch).toHaveBeenCalledWith('jobQueue/onJobQueueStatus', answer)
  })

  it('keeps the list after a failed read', async () => {
    read(() => undefined)
    const store = fakeStore()
    watch(store)
    await wait(2 * QUEUE_REFRESH_MS)
    expect(store.dispatch).not.toHaveBeenCalled()
  })

  it('never puts an older answer over a newer one', async () => {
    const answers = slowRead()
    const store = fakeStore()
    watch(store)
    window.dispatchEvent(new Event('focus'))
    await wait(QUEUE_REFRESH_GIVE_UP_MS)
    window.dispatchEvent(new Event('focus'))
    expect(answers.length).toBeGreaterThan(1)
    answers[answers.length - 1](queue('b', 'a'))
    await wait(0)
    answers[0](queue('a'))
    await wait(0)
    expect(store.dispatch).toHaveBeenCalledTimes(1)
  })

  it('drops an answer when the list was replaced while it was out', async () => {
    const answers = slowRead()
    const store = fakeStore()
    watch(store)
    window.dispatchEvent(new Event('focus'))
    store.state.jobQueue = queue('c')
    answers[0](queue('b', 'a'))
    await wait(0)
    expect(store.dispatch).not.toHaveBeenCalled()
  })

  it('waits for a drag to end', async () => {
    read(() => queue('b', 'a'))
    const store = fakeStore()
    watch(store)
    setQueueDrag(true)
    await wait(QUEUE_REFRESH_MS)
    expect(store.dispatch).not.toHaveBeenCalled()
    setQueueDrag(false)
    expect(store.dispatch).toHaveBeenCalledTimes(1)
  })

  it('has one read out at a time, also with two lists, and gives up on a silent one', async () => {
    const answers = slowRead()
    const store = fakeStore()
    watch(store)
    watch(store)
    window.dispatchEvent(new Event('focus'))
    await wait(2 * QUEUE_REFRESH_MS)
    expect(answers).toHaveLength(1)
    await wait(QUEUE_REFRESH_GIVE_UP_MS)
    expect(answers.length).toBeGreaterThan(1)
  })

  it('stops while the page is hidden', async () => {
    const asked = read()
    watch(fakeStore())
    see('hidden')
    window.dispatchEvent(new Event('focus'))
    await wait(3 * QUEUE_REFRESH_MS)
    expect(asked).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('starts again for another printer, and drops the old answer', async () => {
    const answers = slowRead()
    const store = fakeStore()
    watch(store)
    window.dispatchEvent(new Event('focus'))
    await wait(QUEUE_REFRESH_MS - 1000)
    store.switchTo('http://boxwood')
    answers[0](queue('b', 'a'))
    await wait(1000)
    expect(store.dispatch).not.toHaveBeenCalled()
    expect(answers).toHaveLength(1)
    await wait(QUEUE_REFRESH_MS - 1000)
    expect(answers).toHaveLength(2)
  })

  it('stops with the last list, and asks nothing of a printer with no queue', async () => {
    const asked = read()
    const first = watch(fakeStore())
    const second = watch(fakeStore())
    first()
    await wait(QUEUE_REFRESH_MS)
    expect(asked).toHaveBeenCalledTimes(1)
    second()
    await wait(3 * QUEUE_REFRESH_MS)
    expect(asked).toHaveBeenCalledTimes(1)
    watch(fakeStore(false))
    await wait(QUEUE_REFRESH_MS)
    expect(asked).toHaveBeenCalledTimes(1)
  })
})
