/**
 * @vitest-environment-options { "url": "https://control.invalid/" }
 * KAN-12897. A permission report says nothing about who answered a stop.
 */
import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import StopNotice from '@/components/layout/StopNotice.vue'
import { forgetAddresses, noteNamed } from '../connection-proof'
import { CANCEL_AFTER_MS, dismissStop, FAIL_AFTER_MS, sendStop, stopState, useStopRoutes, type StopAnswer, type StopReport, type StopRoutes } from '../emergency-stop'
import { stopRoutes } from '../stop-ways'

const target = { apiUrl: 'http://printer.invalid', id: 'a', name: 'First', store: null }
const refusal = 'NOT stopped: First did not take the stop'
const text = () => {
  const notice = shallowMount(StopNotice)
  try { return notice.get('[data-tid="stop-notice"]').text() } finally { notice.destroy() }
}

function pending<T> () {
  let finish!: (answer: T) => void
  const promise = new Promise<T>(resolve => { finish = resolve })
  return { promise, resolve: finish }
}

beforeEach(() => {
  vi.useFakeTimers()
  forgetAddresses()
  vi.stubGlobal('navigator', { permissions: { query: () => new Promise(() => {}) } })
})

afterEach(() => {
  dismissStop()
  useStopRoutes(null)
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

// Keep the real plain POST. The browser has yet to say whether it let the request out.
const addressWay = () => stopRoutes.ways({ ...target, id: null }).find(way => way.address === target.apiUrl && !way.line)!

function plain (options: Partial<StopRoutes> = {}) {
  const post = vi.fn(async () => new Response('{}', { status: 403 }))
  vi.stubGlobal('fetch', post)
  useStopRoutes({
    connected: () => ({ id: null }),
    pagePrinter: () => undefined,
    ways: () => [addressWay()],
    whoIsAt: async () => ({ who: 'unknown' }),
    ...options
  })
  return post
}

type Identity = Awaited<ReturnType<StopRoutes['whoIsAt']>>
const identities = [
  { kind: 'a stranger', name: 'Second', saved: false, afresh: false },
  { kind: 'another saved printer', name: 'Second', saved: true, afresh: false },
  { kind: 'a possible fresh setup', name: 'First', saved: false, afresh: true }
]

// A 403 is no evidence that anyone took the stop. Only the identity question was outstanding.
it.each(identities)('a 403 followed by the identity of $kind alone never claims a stop', async ({ name, saved }) => {
  const identity = pending<Identity>()
  let last = false
  const post = plain({
    knows: () => saved,
    whoIsAt: async () => last ? identity.promise : { who: 'unknown' }
  })
  const press = sendStop(target)
  noteNamed(target.apiUrl, target.id, target.name)
  await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS - 1000)
  last = true
  await vi.advanceTimersByTimeAsync(1000)
  await press
  expect(text()).toContain(refusal)
  expect(stopState.socketOther).toBe(false)
  identity.resolve({ who: 'other', id: 'b', name })
  await vi.advanceTimersByTimeAsync(0)
  expect(stopState).toMatchObject({
    why: 'refused',
    socketOther: true,
    stranger: !saved,
    there: saved ? name : '',
    savedThere: false,
    newIdentity: false,
    setUpAfresh: false,
    otherPrinter: null
  })
  expect(text()).toContain(saved ? 'A different printer, Second, is at' : 'A different printer is at')
  expect(post).toHaveBeenCalledOnce()
})

it.each(identities)('KAN-12897 reports where the retry landed before learning it was $kind', async ({ name, saved, afresh }) => {
  const identity = pending<Identity>()
  const reply = pending<Response>()
  let who: 'this' | 'unknown' | 'pending' = 'unknown'
  const post = plain({
    knows: () => saved,
    whoIsAt: async () => who === 'pending' ? identity.promise : { who }
  })
  const press = sendStop(target)
  await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
  await expect(press).resolves.toBe('failed')
  expect(text()).toContain('First: not confirmed yet. Still trying.')
  expect(post).toHaveBeenCalledOnce()

  // The address names this printer on the last poll. Its answer to the retry outlives that identity.
  await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS - FAIL_AFTER_MS - 1000)
  post.mockReturnValueOnce(reply.promise)
  who = 'this'
  await vi.advanceTimersByTimeAsync(1000)
  expect(post).toHaveBeenCalledTimes(2)
  expect(text()).toContain(refusal)
  who = 'pending'
  await vi.advanceTimersByTimeAsync(1000)
  reply.resolve(new Response('{"result":"ok"}'))
  await vi.advanceTimersByTimeAsync(0)
  expect(stopState).toMatchObject({ why: 'unproven', sentTo: 'printer.invalid', trying: false })
  expect(text()).toContain("NOT confirmed: sent to printer.invalid, which did not say it's First")

  identity.resolve({ who: 'other', id: 'b', name })
  await vi.advanceTimersByTimeAsync(0)
  expect(stopState).toMatchObject({
    why: 'elsewhere',
    otherPrinter: afresh ? 'another printer' : name,
    stranger: !saved,
    newIdentity: !saved,
    setUpAfresh: afresh,
    newName: saved ? '' : name,
    savedThere: false
  })
  if (saved) expect(text()).toContain("Second is at First's address now, and it took the stop.")
  else if (afresh) expect(text()).toContain('It may have been set up afresh')
  else expect(text()).toContain("A different printer is at First's address.")
  expect(post).toHaveBeenCalledTimes(2)
})

it('keeps a saved printer reported while still asking and clears it when this one returns', async () => {
  let line!: StopReport
  let other = false
  const post = plain({
    ways: () => [addressWay(), {
      line: true,
      address: target.apiUrl,
      send: (_, report) => {
        line = report!
        return new Promise(() => {})
      }
    }],
    whoIsAt: async () => other ? { who: 'other', id: 'b', name: 'Second' } : { who: 'unknown' }
  })
  const press = sendStop(target)
  await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
  other = true
  await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS - FAIL_AFTER_MS)
  await press
  expect(stopState).toMatchObject({ why: 'refused', savedThere: true, nothingSent: false })
  expect(text()).toContain("A different printer is at First's address.")
  line.named!(target.apiUrl, target.id, target.name)
  expect(stopState.savedThere).toBe(false)
  expect(text()).toContain(refusal)
  expect(post).toHaveBeenCalledOnce()
})

it.each(['own', 'learned', 'kept'])('a late stop by the %s key still qualifies a 403', async key => {
  const answer = pending<StopAnswer>()
  const checking = pending<Identity>()
  let stopped = false
  plain({
    whoIsAt: async () => stopped ? checking.promise : { who: 'unknown' },
    ways: () => [addressWay(), { also: key === 'kept', send: () => answer.promise }],
    nameOf: () => 'Second'
  })
  const press = sendStop({
    ...target,
    ...(key === 'learned' ? { heard: true } : {}),
    ...(key === 'kept' ? { id: null, alsoBy: 'b' } : {})
  })
  await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
  await press
  expect(text()).toContain(refusal)
  stopped = true
  answer.resolve('stopped')
  await vi.advanceTimersByTimeAsync(0)
  if (key === 'own') expect(text()).toContain('First stopped.')
  if (key === 'learned') {
    expect(stopState).toMatchObject({ why: 'unproven', learnedStopped: 'Second' })
    expect(text()).toContain('Second stopped. First: not confirmed.')
  }
  if (key === 'kept') {
    expect(stopState.why).toBe('unsettled')
    expect(text()).toContain('NOT confirmed: nothing says First has stopped')
    checking.resolve({ who: 'unknown' })
    await vi.advanceTimersByTimeAsync(0)
    expect(stopState.why).toBe('unsettled')
  }
})

it('a late send report can correct reachability and nothing sent without undoing the refusal', async () => {
  let way!: StopReport
  plain({
    noWay: () => true,
    ways: () => [{
      send: (_, report) => {
        way = report!
        way.refused()
        return new Promise(() => {})
      }
    }]
  })
  const press = sendStop(target)
  await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
  await press
  expect(stopState).toMatchObject({ why: 'refused', noWay: true, nothingSent: true })
  way.sent()
  expect(stopState).toMatchObject({ why: 'refused', noWay: false, nothingSent: false })
  expect(text()).toContain(refusal)
})

// A way can still open a second session after the first refused. Only while it is live:
// by the time the final refusal is on screen every way has been aborted.
const outcomes = ['silent', 'refused', 'stopped'] as const
it.each(outcomes)('a second send while the notice stands waits for its own answer (%s)', async result => {
  const next = pending<void>()
  const answer = pending<StopAnswer>()
  const send = vi.fn(() => answer.promise).mockResolvedValueOnce('refused')
  let signal!: AbortSignal
  plain({
    ways: () => [{
      send: async (stop, report) => {
        signal = stop
        report!.sent()
        if (await send() === 'refused') report!.refused()
        await next.promise
        if (stop.aborted || report!.needless!()) return 'lost'
        report!.sent()
        return send()
      }
    }]
  })
  const press = sendStop(target)
  await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
  await press
  expect(send).toHaveBeenCalledOnce()
  expect(text()).toContain('First: not confirmed yet. Still trying.')
  next.resolve()
  await vi.advanceTimersByTimeAsync(0)
  expect(send).toHaveBeenCalledTimes(2)
  expect(text()).toContain('First: not confirmed yet. Still trying.')
  if (result !== 'silent') answer.resolve(result)
  await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS - FAIL_AFTER_MS)
  expect(signal.aborted).toBe(true)
  expect(text()).toContain(result === 'silent' ? "First's stop is not confirmed." : result === 'refused' ? refusal : 'First stopped.')
})
