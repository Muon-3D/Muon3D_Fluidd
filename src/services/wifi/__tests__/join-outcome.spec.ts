import { describe, expect, it } from 'vitest'
import { confirmJoin, linkDropped, restoredFrom } from '../join-outcome'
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
  it('is joined as soon as the printer answers on the network', async () => {
    let calls = 0
    const current = async () => {
      calls++
      if (calls < 3) throw new Error('Network Error')
      return { ssid: 'Guest', in_use: true }
    }
    expect(await confirmJoin('Guest', current, { delays: [0, 0, 0, 0] })).toBe('joined')
    expect(calls).toBe(3)
  })

  it('is unknown when the printer never answers, failed when it answers elsewhere', async () => {
    expect(await confirmJoin('Guest', async () => { throw new Error('x') }, { delays: [0, 0] })).toBe('unknown')
    expect(await confirmJoin('Guest', async () => ({ ssid: 'Workshop' }), { delays: [0, 0] })).toBe('failed')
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
