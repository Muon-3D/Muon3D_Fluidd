import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSetupClient, SetupHttpError } from '../client'

// KAN-12698: set-up over the printer's plain LAN address sends the Wi-Fi password only when the person was just asked.

const ORIGIN = 'http://192.0.2.10'
const BODY = { kind: 'wifi', ssid: 'Example net', psk: 'example-passphrase', rev: 1 }
const fetchImpl = vi.fn<any[], Promise<Response>>(async () => new Response(JSON.stringify({ result: { ok: true } })))
const make = () => createSetupClient({ origin: ORIGIN, href: 'https://control.example.test/', fetchImpl })

beforeEach(() => {
  fetchImpl.mockClear()
  vi.stubGlobal('location', new URL('https://control.example.test/'))
})
afterEach(() => { vi.unstubAllGlobals() })

describe('a Wi-Fi password to a plain address', () => {
  it('is not sent without the yes', async () => {
    const client = make()
    expect(client.sendsPlain()).toBe(true)
    await expect(client.post('network', BODY)).rejects.toBeInstanceOf(SetupHttpError)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('goes once with the yes, with no sign-in and no redirect, and the next one asks again', async () => {
    const client = make()
    await client.post('network', BODY, { plainConfirmed: true })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe(`${ORIGIN}/server/muon/setup/network`)
    expect(init).toMatchObject({ redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer' })
    await expect(client.post('network', BODY)).rejects.toBeInstanceOf(SetupHttpError)
  })

  it('the yes covers the Wi-Fi join only, not any other secret', async () => {
    await expect(make().post('remote', { claim: 'x' }, { plainConfirmed: true })).rejects.toBeInstanceOf(SetupHttpError)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("on the printer's own http page it is asked about too, and other writes go as before", async () => {
    vi.stubGlobal('location', new URL(`${ORIGIN}/setup`))
    const client = createSetupClient({ origin: ORIGIN, href: `${ORIGIN}/setup`, fetchImpl })
    expect(client.sendsPlain()).toBe(true)
    await client.post('network', BODY, { plainConfirmed: true })
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ redirect: 'error' })
    await client.post('remote', { claim: 'x' })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('over Bluetooth there is nothing to ask', () => {
    expect(createSetupClient({ transport: { fetch: vi.fn() } }).sendsPlain()).toBe(false)
  })
})
