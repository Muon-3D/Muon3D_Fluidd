import { afterEach, describe, expect, it } from 'vitest'
import { activePrintTile } from '@/__tests__/printers-authority-fixture'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { dockOrder, cardStopTarget } from '../card-stop'
import { useStopRoutes, type StopRoutes } from '../emergency-stop'

const entry = (fields: Partial<DirectoryEntry>): DirectoryEntry => Object.assign(activePrintTile('printing', 'operator', false).entry, {
  endpointId: null, cloud: null, beside: null, lan: null, nearby: null, host: null, saved: [], active: null
}, fields)
const store = (apiUrl: string) => ({ state: { config: { apiUrl } }, getters: {} })
const connectedTo = (id: string | null) => useStopRoutes({ connected: () => ({ id }), pagePrinter: () => undefined } as unknown as StopRoutes)

afterEach(() => useStopRoutes(null))

describe('cardStopTarget', () => {
  it('names the card\'s printer by id, and asks its address who it is before sending there', () => {
    connectedTo('other')
    expect(cardStopTarget(entry({ endpointId: 'hazel', host: '192.168.1.5' }), 'Hazel', store('http://192.168.1.9')))
      .toEqual({ id: 'hazel', apiUrl: 'http://192.168.1.5', name: 'Hazel', store: null, moved: true })
  })

  it('uses the open connection only for the printer it is to', () => {
    connectedTo('HAZEL')
    const s = store('http://192.168.1.5')
    expect(cardStopTarget(entry({ endpointId: 'hazel' }), 'Hazel', s)).toMatchObject({ id: 'HAZEL', store: s })
    expect(cardStopTarget(entry({ endpointId: 'rowan' }), 'Rowan', s)).toMatchObject({ id: 'rowan', apiUrl: '', store: null })
  })

  it('without an id, goes to the address it was saved at, never another printer\'s connection', () => {
    connectedTo('other')
    const saved = [{ apiUrl: 'http://192.168.1.7', socketUrl: '', name: 'Ash', active: false }] as DirectoryEntry['saved']
    expect(cardStopTarget(entry({ saved }), 'Ash', store('http://192.168.1.9')))
      .toEqual({ id: null, apiUrl: 'http://192.168.1.7', name: 'Ash (192.168.1.7)', store: null })
  })

  it('a secure name is its own proof: not marked as moved', () => {
    connectedTo('other')
    const saved = [{ apiUrl: 'https://abc.muon3d.net', socketUrl: '', name: 'Ash', active: false }] as DirectoryEntry['saved']
    const target = cardStopTarget(entry({ endpointId: 'ash', saved }), 'Ash', store(''))
    expect(target.apiUrl).toBe('https://abc.muon3d.net')
    expect(target.moved).toBeUndefined()
  })

  it('brackets an IPv6 address', () => {
    connectedTo('other')
    expect(cardStopTarget(entry({ endpointId: 'ash', host: 'fe80::1:2' }), 'Ash', store('')).apiUrl).toBe('http://[fe80::1:2]')
  })
})

describe('the dock order (KAN-12733)', () => {
  const stop = (id: string, printing: boolean) => ({ uid: 0, name: id, printing, entry: { key: id, endpointId: id, saved: [] } as never })

  it('lists printing printers first, and keeps what it already shows where it is', () => {
    expect(dockOrder([stop('a', false), stop('b', true)], [])).toEqual(['b', 'a'])
    expect(dockOrder([stop('a', false), stop('b', true), stop('c', true)], ['a', 'b'])).toEqual(['a', 'b', 'c'])
  })
})
