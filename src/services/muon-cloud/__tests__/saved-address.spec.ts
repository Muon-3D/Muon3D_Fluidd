/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/" }
 *
 * KAN-12442: a saved entry follows its printer to the address it answers at.
 */
import { beforeEach, describe, expect, it } from 'vitest'
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import { connectedByAddress, rememberByAddress } from '../direct-address-state'
import { discoveryState } from '../discovery'
import { moveSavedTo, savedSecureName } from '../saved-address'

const FERRET = 'fe44'.repeat(16)
const LABEL = 'abcdefghijklmnopqrst.muonlan.net'
const plain = (host: string, o: Partial<InstanceConfig> = {}): InstanceConfig => ({ name: 'Ferret · 80ED', apiUrl: `http://${host}`, socketUrl: `ws://${host}/websocket`, active: false, endpointId: FERRET, ...o })
const now = plain('192.168.137.177', { mdnsHost: 'muon-ferret-80ed.local' })
const saved = () => store.state.config.instances.map(i => ({ apiUrl: i.apiUrl, socketUrl: i.socketUrl, mdnsHost: i.mdnsHost, id: i.endpointId }))

beforeEach(() => {
  localStorage.clear()
  discoveryState.cloud = []
})

describe('moving a saved entry', () => {
  it('the stale address goes, and the .local name is kept with the new one', () => {
    store.state.config.instances = [plain('192.168.2.3')]
    moveSavedTo(now, FERRET.toUpperCase())
    expect(saved()).toEqual([{ apiUrl: now.apiUrl, socketUrl: now.socketUrl, mdnsHost: now.mdnsHost, id: FERRET }])
    expect(JSON.parse(localStorage.getItem('appInstances')!)[0].apiUrl).toBe(now.apiUrl)
  })

  it('another printer saved at that same old address stays where it is', () => {
    const other = plain('192.168.2.3', { name: 'Cutter 1a2b', endpointId: 'other' })
    store.state.config.instances = [other, plain('192.168.2.3')]
    moveSavedTo(now, FERRET)
    expect(saved().map(s => [s.id, s.apiUrl])).toEqual([['other', 'http://192.168.2.3'], [FERRET, now.apiUrl]])
  })

  it('an entry at a secure name is not moved to a plain address, but learns the .local name', () => {
    store.state.config.instances = [plain('x', { apiUrl: `https://${LABEL}`, socketUrl: `wss://${LABEL}/websocket` })]
    moveSavedTo(now, FERRET)
    expect(saved()[0]).toMatchObject({ apiUrl: `https://${LABEL}`, mdnsHost: now.mdnsHost })
  })

  it('an entry at a secure name with an old address in it moves to the stable name, never to a plain address', () => {
    const old = plain('x', { apiUrl: `https://192-168-2-3.${LABEL}`, socketUrl: `wss://192-168-2-3.${LABEL}/websocket` })
    store.state.config.instances = [old]
    moveSavedTo(now, FERRET)
    expect(saved()[0].apiUrl).toBe(old.apiUrl)
    moveSavedTo(plain('x', { apiUrl: `https://${LABEL}`, socketUrl: `wss://${LABEL}/websocket` }), FERRET)
    expect(saved()[0]).toMatchObject({ apiUrl: `https://${LABEL}`, socketUrl: `wss://${LABEL}/websocket` })
  })

  it('an entry from before ids were kept is this printer by its whole name, suffix and all, and gets its id', () => {
    store.state.config.instances = [plain('192.168.2.3', { endpointId: undefined }), plain('192.168.2.4', { endpointId: undefined, name: 'Ferret · 1111' })]
    moveSavedTo(now, FERRET)
    expect(saved().map(s => [s.id, s.apiUrl])).toEqual([[FERRET, now.apiUrl], [undefined, 'http://192.168.2.4']])
  })

  it('a printer opened by its old address is reopened by the new one on a reload', () => {
    store.state.config.instances = [plain('192.168.2.3')]
    rememberByAddress(FERRET, '192.168.2.3')
    moveSavedTo(now, FERRET)
    expect(connectedByAddress(FERRET, '192.168.137.177')).toBe(true)
  })
})

describe('the secure name an entry was saved at', () => {
  it('is the stable one, even when an old address is written into it', () => {
    expect(savedSecureName([plain('192.168.2.3'), plain('x', { apiUrl: `https://192-168-2-3.${LABEL}` })])).toBe(LABEL)
    expect(savedSecureName([plain('x', { apiUrl: `https://${LABEL}` })])).toBe(LABEL)
  })
  it('is never a name outside our zone, or a plain address', () => {
    expect(savedSecureName([plain('192.168.2.3'), plain('x', { apiUrl: 'https://printer.example.com' })])).toBeNull()
    expect(savedSecureName(undefined)).toBeNull()
  })
})
