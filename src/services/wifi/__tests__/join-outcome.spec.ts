import { describe, expect, it } from 'vitest'
import { JOIN_DEADLINE_MS, confirmJoin, linkDropped, restoredFrom, withDeadline } from '../join-outcome'
import { isBusy, retryWhileBusy } from '../scan-retry'

const answered = (status: number) => ({ response: { status } })

describe('linkDropped', () => {
  it('is a request with no answer, or a gateway that gave up', () => {
    expect(linkDropped({ code: 'ERR_NETWORK', message: 'Network Error' })).toBe(true)
    expect(linkDropped({ code: 'ECONNABORTED', request: {} })).toBe(true)
    expect(linkDropped(answered(504))).toBe(true)
    expect(linkDropped(answered(502))).toBe(true)
  })

  it('is not an answer from the printer, nor a request refused before it left', () => {
    expect(linkDropped(answered(400))).toBe(false)
    expect(linkDropped(answered(403))).toBe(false)
    expect(linkDropped(answered(500))).toBe(false)
    expect(linkDropped(Object.assign(new Error('x'), { name: 'RemoteAuxRefused' }))).toBe(false)
    expect(linkDropped(null)).toBe(false)
  })
})

describe('restoredFrom', () => {
  it('reads the printer having gone back to its previous network', () => {
    expect(restoredFrom({ status: 'restored', ssid: 'Workshop', warning: 'w' })).toEqual({ previous: 'Workshop', warning: 'w' })
    expect(restoredFrom({ status: 'connecting', ssid: 'Guest' })).toBeNull()
    expect(restoredFrom(undefined)).toBeNull()
  })
})

describe('confirmJoin', () => {
  const run = (answers: Array<string | null | Error>, deadlineMs = 10) => {
    let i = 0
    const current = async () => {
      const a = answers[Math.min(i++, answers.length - 1)]
      if (a instanceof Error) throw a
      return { ssid: a }
    }
    return confirmJoin('Guest', current, { since: Date.now(), deadlineMs, everyMs: 1 })
  }

  it('is joined as soon as the printer answers on the network', async () => {
    expect(await run([new Error('Network Error'), null, 'Guest'], 10_000)).toEqual({ outcome: 'joined', current: 'Guest' })
  })

  it('keeps asking past another network, or none, until the deadline', async () => {
    expect(await run(['Workshop', null, 'Workshop', 'Guest'], 10_000)).toEqual({ outcome: 'joined', current: 'Guest' })
  })

  it('after the deadline: failed on another network or none, unknown with no answer', async () => {
    expect(await run(['Workshop'])).toEqual({ outcome: 'failed', current: 'Workshop' })
    expect(await run([null])).toEqual({ outcome: 'failed', current: '' })
    expect(await run([new Error('x')])).toEqual({ outcome: 'unknown', current: '' })
  })

  it('waits the printer\'s own 60 s join deadline and more by default', () => {
    expect(JOIN_DEADLINE_MS).toBeGreaterThanOrEqual(60_000)
  })
})

describe('retryWhileBusy', () => {
  it('asks again while the answer is 409, and gives up after the last delay', async () => {
    let calls = 0
    expect(await retryWhileBusy(async () => { if (++calls < 3) throw answered(409); return 'ok' }, { delays: [0, 0, 0] })).toBe('ok')
    calls = 0
    await expect(retryWhileBusy(async () => { calls++; throw answered(409) }, { delays: [0, 0] })).rejects.toSatisfy(isBusy)
    expect(calls).toBe(3)
  })

  it('does not retry anything else', async () => {
    let calls = 0
    await expect(retryWhileBusy(async () => { calls++; throw answered(500) }, { delays: [0, 0] })).rejects.toEqual(answered(500))
    expect(calls).toBe(1)
  })
})

describe('confirmJoin with a probe nobody answers (review of 579)', () => {
  it('counts a hung probe as no answer: unknown once past the deadline, not pending for ever', async () => {
    const check = await confirmJoin('Guest', () => new Promise(() => {}), { since: Date.now(), deadlineMs: 20, everyMs: 1, probeMs: 5 })
    expect(check).toEqual({ outcome: 'unknown', current: '' })
  })

  it('and still finds the join when a later probe answers', async () => {
    let i = 0
    const check = await confirmJoin('Guest', () => (i++ === 0 ? new Promise(() => {}) : Promise.resolve({ ssid: 'Guest' })), { since: Date.now(), deadlineMs: 1000, everyMs: 1, probeMs: 5 })
    expect(check.outcome).toBe('joined')
  })
})

describe('withDeadline', () => {
  it('passes an answer through, and gives up on none as a dropped link', async () => {
    await expect(withDeadline(Promise.resolve(1), 10)).resolves.toBe(1)
    const err = await withDeadline(new Promise(() => {}), 5).catch(e => e)
    expect(linkDropped(err)).toBe(true)
  })
})
