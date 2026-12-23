/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-11383: weak Wi-Fi is said only of a printer that has answered here. The service can list a printer on another
 * Wi-Fi behind the same internet connection, which this device cannot reach at all. KAN-9748 stays: the router is never
 * blamed after a timeout, and nothing is blamed while this device is offline.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { discoveryState, type LanPrinter } from '../discovery'
import { cloudState } from '../state'
import { localFailure, openFailureLine } from '../connect-in-place'
import { lateLine, stillTryingLine, unreachedLine, weakLine } from '../ways-in'
import { printerAnswered } from '../answered'

const ID = 'a1a1a1a1'.repeat(8)
const NAME = 'Maple · E5CA'
const beside = { printerId: ID, name: NAME, model: 'M1', linked: false, localAddrs: ['192.168.1.20'], secureName: 'abcdefghijklmnopqrst.muonlan.net' }
const online = (value: boolean) => { Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => value }) }

beforeEach(() => {
  discoveryState.cloud = [beside]
  discoveryState.cloudChecked = true
  discoveryState.found = []
  discoveryState.lastContact = {}
  cloudState.printers = []
  online(true)
})
afterEach(() => { online(true) })

const late = () => openFailureLine({ why: 'late', printerId: ID, label: NAME, secureName: beside.secureName })

describe('a slow open of a printer the service lists beside this browser', () => {
  it('that never answered here: says it cannot be reached from this network, and nothing of its Wi-Fi', () => {
    expect(printerAnswered(ID)).toBe(false)
    expect(late()).toBe("Can't reach Maple · E5CA from this network. Check that this device is on the same Wi-Fi as Maple · E5CA.")
    expect(late()).not.toMatch(/weak|signal|router/i)
  })

  it('that answered slowly: says weak Wi-Fi', () => {
    discoveryState.lastContact = { [ID]: Date.now() }
    expect(printerAnswered(ID)).toBe(true)
    expect(late()).toBe(weakLine(NAME))
    expect(late()).toMatch(/weak/i)
  })

  it('that answered a probe on this network: says weak Wi-Fi', () => {
    discoveryState.found = [{ host: '192.168.1.20', aliases: [], apiUrl: 'http://192.168.1.20', name: NAME, endpointId: ID, link: { phase: 'unlinked' } } as unknown as LanPrinter]
    expect(late()).toBe(weakLine(NAME))
  })

  it('a printer only a search heard saying it is this one has not answered', () => {
    discoveryState.found = [{ host: '192.168.1.20', aliases: [], apiUrl: 'http://192.168.1.20', name: NAME, endpointId: ID, searched: true, link: { phase: 'unlinked' } } as unknown as LanPrinter]
    expect(printerAnswered(ID)).toBe(false)
  })

  it('with this device offline, nothing is blamed (KAN-9748)', () => {
    online(false)
    expect(localFailure(ID, 'late')).toBe('other')
    expect(late()).toBeNull()
  })

  it('after a timeout the router is never blamed (KAN-9748)', () => {
    expect(localFailure(ID, 'late')).toBe('weak')
    expect(localFailure(ID, 'unreachable')).toBe('rebinding')
  })

  it('picks the line by whether it answered', () => {
    expect(lateLine(NAME, false)).toBe(unreachedLine(NAME))
    expect(lateLine(NAME, true)).toBe(weakLine(NAME))
  })
})

describe('the waiting line', () => {
  it('claims nothing about weak Wi-Fi', () => {
    expect(stillTryingLine(NAME)).toBe('Still trying to reach Maple · E5CA on this network. This can take up to 30 seconds.')
  })
})
