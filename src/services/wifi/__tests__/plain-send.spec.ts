import { afterEach, describe, expect, it, vi } from 'vitest'
import { PLAIN_SEND_TITLE, plainSendText, postPlain } from '../plain-send'

const PASSWORD = 'example "quoted" passphrase'
const URL_ = 'http://192.0.2.10/server/aux/wifi/connect'

afterEach(() => { vi.unstubAllGlobals() })

describe('the words', () => {
  it('are the ones asked for', () => {
    expect(PLAIN_SEND_TITLE).toBe('Send the Wi-Fi password without encryption?')
    expect(plainSendText('Example printer')).toBe("This connection to Example printer isn't encrypted. Someone on this network could read the Wi-Fi password.")
  })
})

describe('a failed plain send', () => {
  const failed = async () => postPlain(URL_, { password: PASSWORD }).then(() => null, error => error)

  it('keeps neither the request nor an echoed password', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ detail: [{ input: { password: PASSWORD } }] }), { status: 422 })))
    const error = await failed()
    expect(error.response).toEqual({ status: 422, data: {} })
    expect(error.config).toBeUndefined()
    expect(JSON.stringify({ ...error, message: error.message })).not.toContain('passphrase')
  })

  it('a redirect or a lost connection reads as a dropped link, with no detail of the request', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError(`redirect ${PASSWORD}`) }))
    const error = await failed()
    expect(error).toMatchObject({ code: 'ERR_NETWORK', message: 'Network Error' })
  })
})
