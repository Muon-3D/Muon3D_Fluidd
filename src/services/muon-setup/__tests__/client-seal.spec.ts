import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { x25519 } from '@noble/curves/ed25519'
import { createSetupClient } from '../client'
import { hpkeSeal, SEAL_SUITE, sealPsk } from '../seal'
import { resetSetupState, setupState } from '../state'
import { writeErrorCopy } from '../wifiCopy'
import newState from './fixtures/state.01-new.json'

// KAN-12608: over a plain connection the Wi-Fi password goes encrypted when the printer offers a key.

const hex = (text: string) => Uint8Array.from(text.match(/../g)!, b => parseInt(b, 16))
const toHex = (raw: Uint8Array) => Array.from(raw, b => b.toString(16).padStart(2, '0')).join('')
const b64 = (raw: Uint8Array) => Buffer.from(raw).toString('base64url')

const offer = (kid: number, keyByte = 0x42) => ({
  v: 1,
  suite: SEAL_SUITE,
  kid: b64(new Uint8Array(8).fill(kid)),
  pub: b64(x25519.getPublicKey(new Uint8Array(32).fill(keyByte)))
})
const withOffer = (psk_seal?: unknown) =>
  ({ ...newState, capabilities: { ...newState.capabilities, ...(psk_seal ? { psk_seal } : {}) } }) as any

const PSK = 'example-passphrase'
const BODY = { kind: 'wifi', ssid: 'Example net', security: 'wpa2', psk: PSK, rev: 1 }
const ORIGIN = 'http://192.0.2.10'

let answers: unknown[] = []
const fetchImpl = vi.fn<any[], Promise<Response>>(async () =>
  new Response(JSON.stringify({ result: answers.shift() ?? { ok: true, error: null, state: null } })))
const make = () => createSetupClient({ origin: ORIGIN, href: `${ORIGIN}/setup`, fetchImpl })
const sent = (call: number) => JSON.parse(fetchImpl.mock.calls[call][1].body)

beforeEach(() => {
  answers = []
  fetchImpl.mockClear()
  resetSetupState()
  vi.stubGlobal('location', new URL(`${ORIGIN}/setup`))
})
afterEach(() => { vi.unstubAllGlobals() })

describe('the set-up Wi-Fi password', () => {
  it('matches the RFC 9180 A.2.1 vector', () => {
    const { enc, ct } = hpkeSeal(
      hex('4310ee97d88cc1f088a5576c77ab0cf5c3ac797f3d95139c6c84b5429c59662a'),
      hex('4f6465206f6e2061204772656369616e2055726e'),
      hex('436f756e742d30'),
      hex('4265617574792069732074727574682c20747275746820626561757479'),
      hex('f4ec9b33b792c372c1d2c2063507b684ef925b8c75a42dbcbf57d63ccd381600'))
    expect(toHex(enc)).toBe('1afa08d3dec047a643885163f1180476fa7ddb54c6a8029ea33f95796bf2ac4a')
    expect(toHex(ct)).toBe('1c5250d8034ec2b784ba2cfd69dbdb8af406cfe3ff938e131f0def8c8b60b4db21993c62ce81883d2dd1b51a28')
  })

  it('goes encrypted, never as typed, when the printer offers a key', async () => {
    setupState.state = withOffer(offer(1))
    await make().post('network', BODY, { plainConfirmed: true })
    expect(fetchImpl.mock.calls[0][1].body).not.toContain(PSK)
    expect(sent(0)).not.toHaveProperty('psk')
    expect(sent(0)).toMatchObject({ kind: 'wifi', ssid: 'Example net', psk_sealed: { v: 1, kid: offer(1).kid } })
    expect(sent(0).psk_sealed.ct).toHaveLength(107)
  })

  it('goes as before to a printer that offers no key', async () => {
    setupState.state = withOffer()
    await make().post('network', BODY, { plainConfirmed: true })
    expect(sent(0)).toMatchObject({ psk: PSK })
    expect(sent(0)).not.toHaveProperty('psk_sealed')
  })

  it('is encrypted again to the new key when the printer changed it', async () => {
    setupState.state = withOffer(offer(1))
    answers = [
      { ok: false, error: { code: 'key_rotated' }, state: null },
      withOffer(offer(2, 0x17)),
      { ok: true, error: null, state: null }
    ]
    const result = await make().post('network', BODY, { plainConfirmed: true })
    expect(result?.ok).toBe(true)
    expect(sent(2).psk_sealed.kid).toBe(offer(2).kid)
    expect(fetchImpl).toHaveBeenCalledTimes(3)
  })

  it('that was not asked about is never sent as typed', async () => {
    setupState.state = withOffer()
    const client = make()
    expect(client.seals(PSK)).toBe(false)
    await expect(client.post('network', BODY, { sealedOnly: true })).rejects.toThrow('The password was not sent')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('goes encrypted from the hosted page without a question, with no sign-in and no redirect', async () => {
    vi.stubGlobal('location', new URL('https://control.example.test/'))
    setupState.state = withOffer(offer(1))
    const client = createSetupClient({ origin: ORIGIN, href: 'https://control.example.test/', fetchImpl })
    expect(client.seals(PSK)).toBe(true)
    await client.post('network', BODY, { sealedOnly: true })
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ credentials: 'omit', redirect: 'error' })
    expect(fetchImpl.mock.calls[0][1].body).not.toContain(PSK)
  })

  it('is refused in plain words', () => {
    const say = (code: string) => writeErrorCopy({ code, message: 'seal the secret to the key in the state' }, 'Elm')
    expect(say('key_rotated')).toBe("Elm didn't take the password. Try again.")
    expect(say('sealed_required')).toBe("Elm won't take the password from here unencrypted. Reload the page, or type it on its screen.")
  })

  it('is left alone when it does not fit, or the offer is of another kind', () => {
    expect(sealPsk(offer(1), 'é'.repeat(40), 'wpa2', 'n')).toBeNull()
    expect(sealPsk({ ...offer(1), suite: 'other' }, PSK, 'wpa2', 'n')).toBeNull()
    expect(sealPsk(offer(1), 'ab'.repeat(32), 'wpa2', 'n')).not.toBeNull()
  })
})
