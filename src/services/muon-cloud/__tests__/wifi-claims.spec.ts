/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12770: what the Wi-Fi search hears is a claim. What a card says, stops and saves on the strength of it.
 */
import { describe, expect, it } from 'vitest'
import { printerDirectory, type DirectorySources } from '../directory'
import { allowPlain } from '../wt-route'
import { cardStopTarget } from '@/services/control/card-stop'
import { useStopRoutes, type StopRoutes } from '@/services/control/emergency-stop'
import { savableAt } from '@/mixins/printer-entries'
import type { LanPrinter } from '../discovery'

const ID = 'ab'.repeat(32)
const heard = (host: string): LanPrinter => ({
  host, apiUrl: `http://${host}`, name: 'Hazel', endpointId: ID, aliases: [host], searched: true, link: { phase: 'unlinked' }
})
const sources = (over: Partial<DirectorySources>): DirectorySources => ({
  account: [], status: {}, email: null, saved: [], found: [], cloudNearby: [], cloudNearbyAt: Date.now(), presenceNow: Date.now(), nearby: [], now: Date.now(), activeCloudId: null, searching: false, local: null, ...over
})

describe('what the search heard', () => {
  it('an account printer without internet is on this network, not "available through Muon3D"', () => {
    const account = [{ id: ID, name: 'Hazel', online: false, last_seen: 0, model: 'M1' }] as unknown as DirectorySources['account']
    const [entry] = printerDirectory(sources({ account, found: [heard('192.168.1.20')] })).cloud
    expect(entry.detail).toBe('On this network')
    expect(entry.lan).toBeUndefined()
  })

  it('the stop goes to where the service lists a printer, not to where its id was only heard', () => {
    useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined } as unknown as StopRoutes)
    const cloudNearby = [{ printerId: ID, name: 'Hazel', model: 'M1', linked: false, localAddrs: ['192.168.1.5'] }]
    const [entry] = printerDirectory(sources({ cloudNearby, found: [heard('192.168.1.66')] })).found
    const store = { state: { config: { apiUrl: '' } }, getters: {} }
    expect(cardStopTarget(entry, 'Hazel', store as never).apiUrl).toBe('http://192.168.1.5')
    useStopRoutes(null)
  })

  it('cannot be saved until the person has said OK to that address once', () => {
    const [entry] = printerDirectory(sources({ found: [heard('192.168.1.77')] })).found
    expect(savableAt(entry)).toBeNull()
    allowPlain(`${ID} 192.168.1.77`)
    expect(savableAt(entry)).toBe('192.168.1.77')
  })
})
