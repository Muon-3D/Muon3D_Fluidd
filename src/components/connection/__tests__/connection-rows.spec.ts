import { describe, expect, it } from 'vitest'
import { connectionModel, pickedMode, routeInUse } from '../connection-rows'
import { facts, FRAME_STATES } from './states'

const row = (frame: string, route: 'lan' | 'cloud' | 'ble', opts = {}) => {
  const s = FRAME_STATES[frame]
  return connectionModel(s.facts, { sharedBy: s.sharedBy, ...opts }).routes.find(r => r.route === route)!
}
const summary = (frame: string) => connectionModel(FRAME_STATES[frame].facts).routes.map(r => `${r.route}:${r.badge.text}:${r.action?.label ?? '-'}`)

describe('connection rows by storyboard frame', () => {
  it('2.16a Auto, connected locally', () => {
    expect(summary('2.16a')).toEqual(['lan:Active:-', 'cloud:Standby:Connect', 'ble:Available:Connect'])
    const m = connectionModel(FRAME_STATES['2.16a'].facts)
    expect(m.auto).toMatchObject({ label: 'Auto (recommended)', selected: true, line: 'Uses your network first, then Muon3D Cloud, then Bluetooth.' })
    expect(m.lost).toBeNull()
  })

  it('2.16b a route that is up but not in use', () => {
    expect(row('2.16b', 'cloud')).toMatchObject({ badge: { text: 'Available' }, line: 'Reachable now through the relay.' })
  })

  it('2.16c signed out: cloud is greyed with Sign in', () => {
    expect(row('2.16c', 'cloud')).toMatchObject({ unavailable: true, badge: { text: 'Unavailable' }, line: 'Sign in to use from anywhere.', action: { kind: 'sign-in', label: 'Sign in' } })
    expect(row('2.16c', 'ble').action?.kind).toBe('connect')
  })

  it('2.16d not linked: Link', () => {
    expect(row('2.16d', 'cloud')).toMatchObject({ unavailable: true, line: 'Link this printer to your account.', action: { kind: 'link', label: 'Link' } })
  })

  it('2.16e Bluetooth not paired: Pair', () => {
    expect(row('2.16e', 'ble')).toMatchObject({ unavailable: true, line: 'Not paired on this device.', action: { kind: 'pair', label: 'Pair' } })
  })

  it('2.16f connecting: the others wait', () => {
    expect(summary('2.16f')).toEqual(['lan:Connecting:Connect', 'cloud:Waiting:Connect', 'ble:Waiting:Connect'])
    expect(row('2.16f', 'lan')).toMatchObject({ line: 'Trying Local network…', badge: { spinner: true } })
    expect(row('2.16f', 'cloud').line).toBe('Next, if Local network is down.')
    expect(row('2.16f', 'ble').line).toBe('Last, if it is detected.')
  })

  it('2.16g link dropped: reconnecting, Next, Then, and a banner', () => {
    expect(summary('2.16g')).toEqual(['lan:Reconnecting:Connect', 'cloud:Next:Connect', 'ble:Then:Connect'])
    expect(row('2.16g', 'lan').line).toBe('Retrying for 3 s, then the cloud.')
    expect(row('2.16g', 'cloud').line).toBe('Takes over if Local network stays down.')
    expect(connectionModel(FRAME_STATES['2.16g'].facts).lost).toEqual({ route: 'lan', secondsLeft: 3, next: 'cloud', then: 'ble' })
  })

  it('2.16g skips a route that is unavailable', () => {
    const m = connectionModel(facts({ active: null, signedIn: false, linkedMine: false, drop: { route: 'lan', secondsLeft: 5 } }))
    expect(m.lost).toEqual({ route: 'lan', secondsLeft: 5, next: 'ble', then: null })
    expect(m.routes[2]).toMatchObject({ badge: { text: 'Next' } })
    expect(m.routes[0].line).toBe('Retrying for 5 s, then Bluetooth.')
  })

  it('uses only fallback routes the controller can reach and never promises one on a hold', () => {
    const drop = { route: 'cloud' as const, secondsLeft: 4, fallback: ['lan' as const] }
    const auto = connectionModel(facts({ active: null, drop }))
    expect(auto.lost).toMatchObject({ next: 'lan', then: null })
    expect(auto.routes[0].badge.text).toBe('Next')
    expect(auto.routes[1].line).toBe('Retrying for 4 s, then Local network.')
    const held = connectionModel(facts({ active: null, sessionMode: 'cloud', drop }))
    expect(held.lost).toMatchObject({ next: null, then: null })
    expect(held.routes[1].line).toBe('Retrying for 4 s.')
  })

  it('2.16h held: Bluetooth pinned, Auto off, the others not used', () => {
    const m = connectionModel(FRAME_STATES['2.16h'].facts)
    expect(m.auto).toMatchObject({ selected: false, line: 'Off. You chose Bluetooth. Fill this circle to go back to Auto.' })
    expect(m.routes[2]).toMatchObject({ badge: { text: 'Held', pin: true }, preferred: true, action: null })
    expect(m.routes[0]).toMatchObject({ badge: { text: 'Available' }, line: 'Not used. You chose Bluetooth.', preferred: false })
    expect(m.routes[1].line).toBe('Not used. You chose Bluetooth.')
  })

  it('2.16k pairing: outlined, no action', () => {
    expect(row('2.16k', 'ble')).toMatchObject({ badge: { text: 'Pairing', spinner: true }, line: "Choose the printer in Chrome's window.", action: null, focused: true })
  })

  it('2.16l connected over Bluetooth, Local network still Active', () => {
    expect(summary('2.16l')).toEqual(['lan:Active:-', 'cloud:Standby:Connect', 'ble:Connected:-'])
    expect(row('2.16l', 'ble').line).toBe('Paired, straight from this device.')
  })

  it('2.16 a shared printer: cloud active through the owner', () => {
    expect(row('2.16', 'cloud')).toMatchObject({ badge: { text: 'Active' }, line: "Through Alex's account." })
    expect(row('2.16', 'lan')).toMatchObject({ unavailable: true, line: "The printer isn't on this network." })
  })

  it('2.16j the page says Automatic with a Recommended pill', () => {
    const m = connectionModel(facts(), { variant: 'page' })
    expect(m.auto).toMatchObject({ label: 'Automatic', badge: 'Recommended' })
  })
})

describe('Active is said only of a session that is there (KAN-13917)', () => {
  it('reads Connecting, with no loss, while the way opened by has no session', () => {
    const m = connectionModel(facts({ sessionDown: true, underWay: true }))
    expect(m.routes[0]).toMatchObject({ badge: { text: 'Connecting' }, action: null })
    expect(m.lost).toBeNull()
    const cloud = connectionModel(facts({ active: 'cloud', relaySessionUp: true, sessionDown: true, underWay: true }))
    expect(cloud.routes[1]).toMatchObject({ badge: { text: 'Connecting' }, action: null })
  })

  it('offers Connect once nothing is on its way', () => {
    expect(connectionModel(facts({ sessionDown: true })).routes[0]).toMatchObject({ badge: { text: 'Connecting' }, action: { kind: 'connect' } })
  })

  it('says it of a way chosen by hand too, which stays the one chosen', () => {
    const lan = connectionModel(facts({ sessionMode: 'lan', sessionDown: true })).routes[0]
    expect(lan).toMatchObject({ badge: { text: 'Connecting' }, preferred: true, action: { kind: 'connect' } })
    expect(connectionModel(facts({ sessionMode: 'lan' })).routes[0].badge.text).toBe('Held')
  })

  it('gives way to the loss, with Next and Then, once there is one', () => {
    const m = connectionModel(facts({ sessionDown: true, drop: { route: 'lan', secondsLeft: 3 } }))
    expect(m.routes.map(r => r.badge.text)).toEqual(['Reconnecting', 'Next', 'Then'])
    expect(m.lost).toMatchObject({ route: 'lan' })
  })
})

describe('what the person chose', () => {
  it('a route held this session wins over the saved default', () => {
    expect(pickedMode({ sessionMode: 'cloud', defaultMode: 'ble' })).toBe('cloud')
    expect(pickedMode({ sessionMode: 'auto', defaultMode: 'ble' })).toBe('ble')
  })
  it('names the route in use: Bluetooth, then local, then the relay', () => {
    expect(routeInUse(facts({ bluetoothCarrying: true }))).toBe('ble')
    expect(routeInUse(facts())).toBe('lan')
    expect(routeInUse(facts({ active: 'cloud', relaySessionUp: true }))).toBe('cloud')
    expect(routeInUse(facts({ active: null }))).toBeNull()
  })
})
