import { afterEach, describe, expect, it } from 'vitest'
import { activePrintTile } from '@/__tests__/printers-authority-fixture'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { cardStopTarget } from '../card-stop'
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

  it('keeps the card\'s address when the open printer has none: its open broke off (KAN-12956)', () => {
    useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => ({ id: 'ash', apiUrl: '', name: 'Ash', store: null }) } as unknown as StopRoutes)
    expect(cardStopTarget(entry({ endpointId: 'ash', host: '192.168.1.5' }), 'Ash', store('')))
      .toMatchObject({ id: 'ash', apiUrl: 'http://192.168.1.5' })
  })

  it('without an id, goes to the address it was saved at, never another printer\'s connection', () => {
    connectedTo('other')
    const saved = [{ apiUrl: 'http://192.168.1.7', socketUrl: '', name: 'Ash', active: false }] as DirectoryEntry['saved']
    expect(cardStopTarget(entry({ saved }), 'Ash', store('http://192.168.1.9')))
      .toEqual({ id: null, apiUrl: 'http://192.168.1.7', name: 'Ash (192.168.1.7)', store: null, entry: saved[0] })
  })

  it('takes what is kept for the open entry only on that entry\'s own card, not on another one saved at its address', () => {
    const at = 'http://192.168.1.9'
    const [ash, elm] = ['Ash', 'Elm'].map(name => ({ apiUrl: at, socketUrl: '', name, active: name === 'Ash' }))
    const open = (id: string | null) => useStopRoutes({ connected: () => ({ id, entry: ash, ...(id ? { learned: true } : { alsoBy: 'oak' }) }), pagePrinter: () => undefined } as unknown as StopRoutes)
    const card = (saved: object, fields: Partial<DirectoryEntry> = {}) => cardStopTarget(entry({ saved: [saved] as DirectoryEntry['saved'], active: 'local', ...fields }), 'Ash', store(at))
    open(null)
    expect(card(ash)).toMatchObject({ alsoBy: 'oak', entry: ash })
    expect(card(elm)).toMatchObject({ apiUrl: at, entry: elm })
    expect(card(elm)).not.toHaveProperty('alsoBy')
    open('hazel')
    expect(card({ ...elm, endpointId: 'hazel' }, { endpointId: 'hazel' })).toMatchObject({ id: 'hazel' })
    expect(card({ ...elm, endpointId: 'hazel' }, { endpointId: 'hazel' })).not.toHaveProperty('entry')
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
