import { afterEach, describe, expect, it } from 'vitest'
import { defaultState } from '../state'
import { mutations } from '../mutations'
import { notSameAs, sameAs, stopBy } from '@/services/muon-cloud/same-printer'
import type { InitConfig, InstanceConfig } from '../types'

// KAN-13412: what a saved entry knows (its key, its name) is not lost when addresses change hands.
const MAPLE = 'e5cae5ca'.repeat(8)
const NEWT = 'ead9ead9'.repeat(8)
const OLD = 'http://192.168.1.50'
const NEW = 'http://192.168.137.88'

const saved = (name: string, apiUrl: string, f: Partial<InstanceConfig> = {}): InstanceConfig =>
  ({ name, apiUrl, socketUrl: `${apiUrl.replace(/^http/, 'ws')}/websocket`, active: false, ...f })

function stateWith (instances: InstanceConfig[]) {
  const state = defaultState()
  state.instances = instances
  state.uiSettings = { ...state.uiSettings, general: { ...state.uiSettings.general, instanceName: 'Newt' } }
  localStorage.setItem('appInstances', JSON.stringify(instances))
  return state
}
const facts = (list: InstanceConfig[]) => list.map(i => [i.name, i.apiUrl, i.endpointId])
const move = { apiUrl: OLD, sameAs: MAPLE, changes: { apiUrl: NEW, socketUrl: 'ws://192.168.137.88/websocket' } }

afterEach(() => { localStorage.clear() })

describe('saved printers when addresses change hands', () => {
  it('a printer that moves to an address saved without a key keeps its key and its given name', () => {
    const state = stateWith([saved('Maple', OLD, { endpointId: MAPLE }), saved('fluidd', NEW, { mdnsHost: 'muon-maple-e5ca.local' })])
    mutations.setRelocateInstance(state, move)
    expect(facts(state.instances)).toEqual([['Maple', NEW, MAPLE]])
  })

  it('but does not swallow an entry there that says nothing of which printer it was', () => {
    const state = stateWith([saved('Maple', OLD, { endpointId: MAPLE }), saved('fluidd', NEW)])
    mutations.setRelocateInstance(state, move)
    expect(facts(state.instances)).toEqual([['Maple', NEW, MAPLE], ['fluidd', NEW, undefined]])
  })

  it('the printer at an old address may rename the entry, but the name it was saved with is what counts, until it has a key or a person names it', () => {
    const state = stateWith([saved('Maple', OLD)])
    mutations.setInitInstances(state, { apiConfig: { apiUrl: OLD, socketUrl: 'ws://192.168.1.50/websocket' } } as unknown as InitConfig)
    expect(state.instances).toMatchObject([{ name: 'Newt', ownName: 'Maple' }])
    mutations.setUpdateInstanceName(state, { ...state.instances[0], name: 'Bench', sameAs: '' })
    expect(state.instances[0]).toMatchObject({ name: 'Bench' })
    expect(state.instances[0]).not.toHaveProperty('ownName')
  })

  it('and leaves another printer saved there without a key alone', () => {
    const state = stateWith([saved('Maple', OLD, { endpointId: MAPLE }), saved('Newt', NEW)])
    mutations.setRelocateInstance(state, move)
    expect(facts(state.instances)).toEqual([['Maple', NEW, MAPLE], ['Newt', NEW, undefined]])
  })

  it('opening Newt at the old address of an entry with another serial adds Newt, and Maple stays Maple', () => {
    const state = stateWith([saved('Maple · E5CA', OLD)])
    mutations.setInitInstances(state, { apiConfig: saved('Newt · EAD9', OLD, { endpointId: NEWT }) } as unknown as InitConfig)
    expect(facts(state.instances)).toEqual([['Maple · E5CA', OLD, undefined], ['Newt', OLD, NEWT]])
  })

  it('saving Newt at that address saves it', () => {
    const state = stateWith([saved('Maple · E5CA', OLD)])
    mutations.setSaveInstance(state, saved('Newt · EAD9', OLD, { endpointId: NEWT }))
    expect(facts(state.instances)).toEqual([['Maple · E5CA', OLD, undefined], ['Newt · EAD9', OLD, NEWT]])
  })

  it('the key an entry is only stopped by is saved, and goes with "No" or once it has its own', () => {
    const state = stateWith([saved('Workshop', OLD)])
    const stored = () => JSON.parse(localStorage.getItem('appInstances')!)[0]
    const put = (changes: Partial<InstanceConfig>) => mutations.setRelocateInstance(state, { apiUrl: OLD, sameAs: '', changes })
    put({ stopId: MAPLE, stopGuess: true, stopOwn: true })
    expect(stored()).toMatchObject({ name: 'Workshop', stopId: MAPLE, stopGuess: true })
    put({ notSame: [NEWT] })
    expect(stored().stopId).toBe(MAPLE)
    put({ notSame: [NEWT, MAPLE] })
    expect(stored()).not.toHaveProperty('stopId')
    expect(stored()).not.toHaveProperty('stopGuess')
    expect(stored()).not.toHaveProperty('stopOwn')
    state.instances = [saved('Workshop', OLD, { stopId: MAPLE })]
    put({ endpointId: MAPLE })
    expect(stored()).toMatchObject({ endpointId: MAPLE })
    expect(stored()).not.toHaveProperty('stopId')
  })

  describe.each([['the first', 0], ['the second', 1]])('two entries without a key at one address, and %s is meant', (_, nth) => {
    const two = () => stateWith([saved('Workshop', OLD), saved('Garage', OLD)])
    const only = (state: ReturnType<typeof two>, facts: Partial<InstanceConfig>) => {
      expect(state.instances[nth]).toMatchObject(facts)
      for (const key of Object.keys(facts)) expect(state.instances[1 - nth]).not.toHaveProperty(key)
    }
    it('"No", a kept key and "Yes" are written to that one', () => {
      const state = two()
      mutations.setRelocateInstance(state, notSameAs(state.instances[nth], NEWT))
      only(state, { notSame: [NEWT] })
      mutations.setRelocateInstance(state, stopBy(state.instances[nth], MAPLE))
      only(state, { stopId: MAPLE })
      mutations.setUpdateInstanceName(state, { apiUrl: OLD, sameAs: '', entry: state.instances[nth], mdnsHost: 'muon-maple-e5ca.local' })
      only(state, { mdnsHost: 'muon-maple-e5ca.local' })
      expect(state.instances[nth]).not.toHaveProperty('entry')
      mutations.setRelocateInstance(state, sameAs(state.instances[nth], MAPLE))
      only(state, { endpointId: MAPLE })
    })

    it('also when the list was read again since, and that one is the one removed', () => {
      const state = two()
      const asked = { ...state.instances[nth] }
      const other = state.instances[1 - nth].name
      mutations.setRelocateInstance(state, notSameAs(asked, NEWT))
      only(state, { notSame: [NEWT] })
      mutations.setRemoveInstance(state, asked)
      expect(state.instances.map(i => i.name)).toEqual([other])
    })
  })

  it('nothing is written where two entries are alike and it cannot be told which was meant', () => {
    const state = stateWith([saved('Workshop', OLD), saved('Workshop', OLD)])
    mutations.setRelocateInstance(state, notSameAs({ ...state.instances[1] }, NEWT))
    expect(state.instances.some(i => i.notSame)).toBe(false)
  })

  it('the mark of an entry is its own, stays when it is opened or named, and goes with a key or another address', () => {
    const state = stateWith([saved('Workshop', OLD), saved('Garage', OLD)])
    const marks = () => state.instances.map(i => i.stopMark)
    mutations.setStopMark(state, state.instances[1])
    const [none, mark] = marks()
    expect(none).toBeUndefined()
    expect(mark).toBeTruthy()
    mutations.setStopMark(state, state.instances[0])
    expect(marks()[1]).toBe(mark)
    expect(new Set(marks()).size).toBe(2)
    // Read again from what this browser saved.
    const first = marks()[0]
    mutations.setInitInstances(state, { apiConfig: { apiUrl: OLD, socketUrl: 'ws://192.168.1.50/websocket' } } as unknown as InitConfig)
    expect(marks()).toEqual([first, mark])
    const put = (changes: Partial<InstanceConfig>) => mutations.setRelocateInstance(state, { apiUrl: OLD, sameAs: '', changes })
    put({ name: 'Bench' })
    expect(marks()[0]).toBe(first)
    put({ apiUrl: NEW })
    expect(marks()).toEqual([undefined, mark])
    put({ endpointId: MAPLE })
    expect(marks()).toEqual([undefined, undefined])
  })

  it('a nickname stays when its printer is opened or moves, and gives way to a new name', () => {
    const state = stateWith([saved('Workshop', OLD, { endpointId: MAPLE, ownName: 'Workshop' })])
    mutations.setInitInstances(state, { apiConfig: { apiUrl: OLD, socketUrl: 'ws://192.168.1.50/websocket', endpointId: MAPLE } } as unknown as InitConfig)
    mutations.setRelocateInstance(state, { ...move, changes: { ...move.changes, endpointId: MAPLE } })
    expect(state.instances).toMatchObject([{ name: 'Newt', ownName: 'Workshop', apiUrl: NEW }])
    mutations.setRelocateInstance(state, { apiUrl: NEW, sameAs: MAPLE, changes: { name: 'Bench' } })
    expect(state.instances[0].name).toBe('Bench')
    expect(state.instances[0]).not.toHaveProperty('ownName')
  })
})

describe('the printer of an entry has a new key, and the person said so', () => {
  const SECOND = '1a2b1a2b'.repeat(8)
  it('the entry keeps its place and its names, and nothing else of the old key', () => {
    const state = stateWith([
      saved('Ash', 'http://192.168.1.2'),
      saved('Maple · E5CA', OLD, { endpointId: MAPLE, ownName: 'Workshop', authKey: 'k', stopId: NEWT, notSame: [NEWT] } as Partial<InstanceConfig>),
      saved('Maple', 'http://192.168.1.51', { endpointId: MAPLE }),
      saved('Newt', 'http://192.168.1.3', { endpointId: NEWT })
    ])
    mutations.setNewKey(state, { from: state.instances[1], instance: saved('Maple · E5CA', NEW, { endpointId: SECOND.toUpperCase(), mdnsHost: 'muon-maple-e5ca.local' }) })
    expect(facts(state.instances)).toEqual([['Ash', 'http://192.168.1.2', undefined], ['Maple · E5CA', NEW, SECOND], ['Newt', 'http://192.168.1.3', NEWT]])
    expect(state.instances[1]).toMatchObject({ ownName: 'Workshop', mdnsHost: 'muon-maple-e5ca.local', active: false })
    for (const key of ['authKey', 'stopId', 'notSame']) expect(state.instances[1]).not.toHaveProperty(key)
    expect(JSON.parse(localStorage.getItem('appInstances')!)).toEqual(JSON.parse(JSON.stringify(state.instances)))
  })

  it('takes the place of an entry the printer already has under the new key, which may be the open one', () => {
    const state = stateWith([saved('Maple · E5CA', OLD, { endpointId: MAPLE }), saved('Maple · E5CA', NEW, { endpointId: SECOND, active: true })])
    mutations.setNewKey(state, { from: state.instances[0], instance: state.instances[1] })
    expect(state.instances).toHaveLength(1)
    expect(state.instances[0]).toMatchObject({ apiUrl: NEW, endpointId: SECOND, active: true })
  })

  it('no other entry keeps the old key for its stop, and what a person said it is not holds for the old and the new one', () => {
    const state = stateWith([
      saved('Ash', 'http://192.168.1.2', { stopId: MAPLE, stopGuess: true, stopOwn: true, notSame: [NEWT, MAPLE.toUpperCase()] }),
      saved('Birch', 'http://192.168.1.3', { stopId: NEWT, stopOwn: true, notSame: [MAPLE] }),
      saved('Newt', 'http://192.168.1.4', { endpointId: NEWT }),
      saved('Cedar', 'http://192.168.1.5', { notSame: [SECOND, MAPLE] }),
      saved('Maple · E5CA', NEW, { endpointId: SECOND, notSame: [MAPLE, SECOND] })
    ])
    const newt = state.instances[2]
    mutations.setForgetKey(state, { from: MAPLE, to: SECOND.toUpperCase() })
    expect(state.instances).toEqual([
      saved('Ash', 'http://192.168.1.2', { notSame: [NEWT, MAPLE, SECOND] }),
      saved('Birch', 'http://192.168.1.3', { stopId: NEWT, stopOwn: true, notSame: [MAPLE, SECOND] }),
      saved('Newt', 'http://192.168.1.4', { endpointId: NEWT }),
      saved('Cedar', 'http://192.168.1.5', { notSame: [SECOND, MAPLE] }),
      // It is that printer.
      saved('Maple · E5CA', NEW, { endpointId: SECOND })
    ])
    expect(state.instances[2]).toBe(newt)
    expect(JSON.parse(localStorage.getItem('appInstances')!)).toEqual(JSON.parse(JSON.stringify(state.instances)))
  })

  it('changes nothing without a key, or where the entry is gone', () => {
    const state = stateWith([saved('Maple · E5CA', OLD, { endpointId: MAPLE })])
    mutations.setNewKey(state, { from: state.instances[0], instance: saved('Maple', NEW) })
    mutations.setNewKey(state, { from: saved('Birch', NEW, { endpointId: NEWT }), instance: saved('Maple', NEW, { endpointId: SECOND }) })
    expect(facts(state.instances)).toEqual([['Maple · E5CA', OLD, MAPLE]])
  })
})
