/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12442: from the https page, no secret ever leaves for a printer at a plain http address. A canary is planted in
 * every place Control keeps or takes one, every channel that talks to a printer is driven, and everything that would
 * have left the browser is searched for it. The same run against a secure name must find it, or the search proves nothing.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { carriesSecret, plainAddress } from '../printer-credentials'
import { CANARY, driveEverything, installDriver, resetDriver, sent } from './drive-printer-channels'

const PLAIN = 'http://192.168.137.177'
const SECURE = 'https://abcdefghijklmnopqrst.muonlan.net'

beforeAll(installDriver)
beforeEach(resetDriver)

describe('a printer at a plain address, from the https page', () => {
  it('is sent no password, stored sign-in, key or one-time code, by any channel; and can still be stopped', async () => {
    const kept = await driveEverything(PLAIN)
    expect(sent.filter(s => s.includes(CANARY))).toEqual([])
    // Nor is a sign-in kept for an address it can never be sent to.
    expect(kept).toEqual([null, null])
    expect(sent.filter(s => s.includes('emergency_stop')).map(s => s.split(' ')[0])).toEqual(['ws-send', 'http'])
    // What needs no secret still goes.
    expect(sent.some(s => s.startsWith('http get') && s.includes('/server/info'))).toBe(true)
    expect(sent.some(s => s.startsWith('ws-open ws://192.168.137.177/websocket'))).toBe(true)
  })

  it('the search is real: over a secure name every one of those channels does carry it', async () => {
    await driveEverything(SECURE)
    for (const channel of ['http post', 'http get', 'setup', 'link', 'ws-open', 'ws-send']) {
      expect(sent.some(s => s.startsWith(channel) && s.includes(CANARY)), channel).toBe(true)
    }
  })
})

describe('what is a plain address, and what is a secret', () => {
  it('http and ws from an https page, never loopback, Muon3D\'s own route or an encrypted one', () => {
    for (const url of [PLAIN, 'ws://muon-ferret-80ed.local/websocket', 'http://[fd00::1]/']) expect(plainAddress(url), url).toBe(true)
    for (const url of [SECURE, 'wss://x.muonlan.net', 'https://muon-cloud.invalid', 'http://localhost:7125', 'http://127.0.0.1', '', null, '/server/info']) expect(plainAddress(url), String(url)).toBe(false)
    // A printer's own http page has its own rules: its set-up takes a Wi-Fi key.
    expect(plainAddress(PLAIN, { protocol: 'http:', href: 'http://192.168.137.177/' })).toBe(false)
  })

  it('by name, at any depth, in objects, JSON text, forms and queries; not in ordinary requests', () => {
    const form = new FormData()
    form.append('password', 'x')
    for (const v of [{ password: 'x' }, { a: [{ psk: 'x' }] }, '{"refresh_token":"x"}', form, new URLSearchParams('token=x'), { access_token: 'x' }, { api_key: 'x' }, { claim: 'x' }]) expect(carriesSecret(v)).toBe(true)
    for (const v of [{ password: '' }, { password: undefined }, { script: 'G28' }, { filename: 'password.gcode' }, 'password=x', null, { ssid: 'Home' }, { tokens: { a: 1 } }]) expect(carriesSecret(v)).toBe(false)
  })
})
