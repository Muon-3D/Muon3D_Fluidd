/**
 * @vitest-environment-options { "url": "https://control.invalid/" }
 * KAN-12897. Only the browser boundaries are held. The plain POST and the
 * permission query really start together, whichever answer comes back first.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Vue from 'vue'
import { SocketActions } from '@/api/socketActions'
import { agreedWords } from '@/components/layout/stop-words'
import { CANCEL_AFTER_MS, dismissStop, FAIL_AFTER_MS, sendStop, stopState, useStopRoutes, type StopAnswer, type StopReport, type StopWay } from '../emergency-stop'
import { stopRoutes } from '../stop-ways'

const target = { id: null, apiUrl: 'http://printer.invalid', name: 'Printer', store: null }
const title = () => agreedWords(stopState)?.title
const refused = 'NOT stopped: Printer did not take the stop'

function pending<T> () {
  let finish!: (value: T) => void
  const promise = new Promise<T>(resolve => { finish = resolve })
  return { promise, resolve: finish }
}

function browser () {
  const permission = pending<{ state: PermissionState }>()
  const query = vi.fn(() => permission.promise)
  const post = vi.fn(async () => new Response('{}', { status: 403 }))
  vi.stubGlobal('navigator', { permissions: { query } })
  vi.stubGlobal('fetch', post)
  async function answer (state: PermissionState) {
    permission.resolve({ state })
    await vi.advanceTimersByTimeAsync(0)
  }
  return { query, post, answer }
}

beforeEach(() => {
  vi.useFakeTimers()
  useStopRoutes(stopRoutes)
})

afterEach(() => {
  dismissStop()
  useStopRoutes(null)
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('KAN-12897 keeps the refusal when the browser grants permission after the 403', async () => {
  const { post, query, answer } = browser()
  const press = sendStop(target)
  expect(query).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledWith(`${target.apiUrl}/printer/emergency_stop`, expect.objectContaining({ method: 'POST' }))
  await expect(press).resolves.toBe('failed')
  expect(title()).toBe(refused)
  await answer('granted')
  expect(title()).toBe(refused)
  expect(post).toHaveBeenCalledOnce()
})

it('reports the same refusal when permission comes first', async () => {
  const { post, answer } = browser()
  const response = pending<Response>()
  post.mockReturnValueOnce(response.promise)
  const press = sendStop(target)
  await answer('granted')
  expect(stopState.phase).toBe('sending')
  response.resolve(new Response('{}', { status: 403 }))
  await expect(press).resolves.toBe('failed')
  expect(title()).toBe(refused)
})

it('keeps the refusal when permission is denied late', async () => {
  const { answer } = browser()
  await sendStop(target)
  expect(title()).toBe(refused)
  await answer('denied')
  expect(title()).toBe(refused)
})

function beside (send: StopWay['send']) {
  useStopRoutes({ ...stopRoutes, ways: t => [...stopRoutes.ways(t), { send }] })
}

it.each(['refused', 'stopped'] as const)('the other way keeps running and its answer counts (%s)', async result => {
  const { answer, post } = browser()
  const second = pending<StopAnswer>()
  const send = vi.fn((_signal: AbortSignal, report?: StopReport) => {
    report?.sent()
    return second.promise
  })
  beside(send)
  const press = sendStop(target)
  expect(post).toHaveBeenCalledOnce()
  expect(send).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
  await expect(press).resolves.toBe('failed')
  await answer('granted')
  expect(stopState).toMatchObject({ why: 'unconfirmed', trying: true })
  expect(send.mock.calls[0][0].aborted).toBe(false)
  second.resolve(result)
  await vi.advanceTimersByTimeAsync(0)
  // As on live, the late grant keeps the press open if the other way refuses too.
  expect(title()).toBe(result === 'stopped' ? 'Printer stopped.' : 'Printer: not confirmed yet. Still trying.')
  if (result === 'refused') {
    await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS - FAIL_AFTER_MS)
    expect(title()).toBe("Printer's stop is not confirmed. Use the stop on the printer's screen if it shows one, or switch it off at the power.")
  }
  expect(send).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledOnce()
})

it('sends on a connection that opens after a 403, a late grant and the other refusal', async () => {
  const { answer, post } = browser()
  const second = pending<StopAnswer>()
  beside((_signal, report) => {
    report!.sent()
    return second.promise
  })
  const config = { apiUrl: '' }
  const before = Vue.$socket
  const send = vi.spyOn(SocketActions, 'printerEmergencyStop').mockReturnValue(new Promise<never>(() => {}))
  try {
    const press = sendStop({ ...target, store: { state: { config } } })
    await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
    await expect(press).resolves.toBe('failed')
    expect(post).toHaveBeenCalledOnce()
    await answer('granted')
    second.resolve('refused')
    await vi.advanceTimersByTimeAsync(0)
    expect(send).not.toHaveBeenCalled()

    config.apiUrl = target.apiUrl
    Vue.$socket = { connection: { readyState: 1 } } as never
    await vi.advanceTimersByTimeAsync(100)
    expect(send).toHaveBeenCalledOnce()
  } finally {
    Vue.$socket = before
    send.mockRestore()
  }
})

it('a proven stop can still replace a final refusal', async () => {
  const { answer } = browser()
  const second = pending<StopAnswer>()
  beside(() => second.promise)
  const press = sendStop(target)
  await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
  await press
  expect(title()).toBe(refused)
  await answer('granted')
  expect(title()).toBe(refused)
  second.resolve('stopped')
  await vi.advanceTimersByTimeAsync(0)
  expect(title()).toBe('Printer stopped.')
})

it.each([target.apiUrl, 'http://other.invalid'])('leaves a newer press for %s alone', async apiUrl => {
  const first = browser()
  await sendStop(target)
  expect(title()).toBe(refused)
  const second = browser()
  const response = pending<Response>()
  second.post.mockReturnValueOnce(response.promise)
  const press = sendStop({ ...target, apiUrl })
  await vi.advanceTimersByTimeAsync(FAIL_AFTER_MS)
  await press
  expect(stopState).toMatchObject({ apiUrl, why: 'unconfirmed', trying: true, nothingSent: true })
  const before = { ...stopState }
  await first.answer('granted')
  expect(stopState).toEqual(before)
  await second.answer('granted')
  expect(stopState.nothingSent).toBe(false)
  response.resolve(new Response('{}', { status: 403 }))
  // Its answer came after the first wait. The way ends at the next retry.
  await vi.advanceTimersByTimeAsync(300)
  expect(second.post).toHaveBeenCalledOnce()
  expect(title()).toBe(refused)
})

it('does not reopen a dismissed notice', async () => {
  const { answer } = browser()
  await sendStop(target)
  expect(title()).toBe(refused)
  dismissStop()
  await answer('granted')
  expect(stopState.phase).toBe('idle')
  expect(title()).toBeUndefined()
})

it('a late grant for an earlier try cannot weaken the final refusal of the retry', async () => {
  const { post, query, answer } = browser()
  post.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  const press = sendStop(target)
  query.mockResolvedValue({ state: 'granted' })
  await vi.advanceTimersByTimeAsync(300)
  await press
  expect(post).toHaveBeenCalledTimes(2)
  expect(title()).toBe(refused)
  await answer('granted')
  expect(title()).toBe(refused)
})

it('still counts a new send by a way that refused while it was working', async () => {
  const { answer } = browser()
  beside((_signal, report) => {
    report!.sent()
    report!.refused()
    // A second live session has sent the stop and is still waiting for its answer.
    report!.sent()
    return new Promise(() => {})
  })
  const press = sendStop(target)
  await answer('granted')
  await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
  await press
  expect(stopState).toMatchObject({ phase: 'failed', why: 'unconfirmed', trying: false })
})

it('a late unanswered report cannot undo the final refusal', async () => {
  const { answer } = browser()
  let unanswered!: () => void
  beside((_signal, report) => {
    report!.sent()
    report!.refused()
    unanswered = report!.unanswered!
    return new Promise(() => {})
  })
  const press = sendStop(target)
  await answer('granted')
  await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
  await press
  expect(title()).toBe(refused)
  unanswered()
  expect(title()).toBe(refused)
})

it('a late grant still corrects a claim that nothing went out when nobody answered', async () => {
  const { post, answer } = browser()
  post.mockRejectedValue(new TypeError('Failed to fetch'))
  const press = sendStop(target)
  await vi.advanceTimersByTimeAsync(CANCEL_AFTER_MS)
  await press
  expect(stopState).toMatchObject({ why: 'unreachable', nothingSent: true })
  await answer('granted')
  expect(stopState).toMatchObject({ why: 'unconfirmed', nothingSent: false })
})
