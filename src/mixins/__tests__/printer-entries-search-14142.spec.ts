/** KAN-14142: a saved printer is "not found" only where a search was through, not where one waits or was ended. */
import { afterEach, expect, it, vi } from 'vitest'
import PrinterEntriesMixin from '../printer-entries'
import { discoveryState } from '@/services/muon-cloud/discovery'
import { cloudState } from '@/services/muon-cloud/state'
import { printerDirectory } from '@/services/muon-cloud/directory'

vi.mock('@/services/muon-cloud/directory', async () => {
  const actual = await vi.importActual<typeof import('@/services/muon-cloud/directory')>('@/services/muon-cloud/directory')
  return { ...actual, printerDirectory: vi.fn(actual.printerDirectory) }
})

type Get = { get: (this: unknown) => { local: Array<{ detail: string }> } }
const directory = (PrinterEntriesMixin as unknown as { options: { computed: Record<string, Get> } }).options.computed.directory.get
const before = { ...discoveryState }
afterEach(() => { Object.assign(discoveryState, before) })

it.each([
  ['was through', { startedAt: 10, finishedAt: 20 }, 'Not found on this network', true],
  ['was through, and asked only the known and the listed printers (KAN-14152)', { startedAt: 10, finishedAt: 20, heard: 0, whole: false }, 'Not found here', true],
  ['is the first one and still runs', { startedAt: 10, finishedAt: 0, scanning: true }, 'Looking for it on this network…', false],
  ['is the first one and was ended early', { startedAt: 10, finishedAt: 0 }, 'Looking for it on this network…', false],
  ['was ended after an earlier one was through', { startedAt: 30, finishedAt: 20 }, 'Looking for it on this network…', true],
  ['waits for the open printer', { startedAt: 10, finishedAt: 20, waiting: true }, 'Looking for it on this network…', true]
])('KAN-14142: a saved printer that does not answer, when the search %s', (_what, state, says, looked) => {
  Object.assign(discoveryState, { scanning: false, waiting: false, found: [], cloud: [], cloudChecked: true, ...state })
  cloudState.printersAsOf = 1
  const saved = [{ name: 'Alder', apiUrl: 'http://192.168.1.21', socketUrl: 'ws://192.168.1.21/websocket', active: false }]
  const vm = { savedInstances: saved, localLive: null, deletionPending: false, $store: { getters: {}, state: { config: { apiUrl: '' }, socket: {} } } }
  expect(directory.call(vm).local.map(e => e.detail)).toEqual([says])
  expect(vi.mocked(printerDirectory).mock.lastCall![0].looked).toBe(looked)
})

it('KAN-14142: two entries of one printer are put together once a search was through, and no later search takes them apart', () => {
  const [from, to] = ['0a'.repeat(32), '1b'.repeat(32)]
  const name = 'Maple · E5CA'
  cloudState.printersAsOf = 1
  const saved = [{ name, apiUrl: 'http://192.168.1.5', socketUrl: 'ws://192.168.1.5/websocket', active: false, endpointId: from }]
  const vm = { savedInstances: saved, localLive: null, deletionPending: false, $store: { getters: {}, state: { config: { apiUrl: '' }, socket: {} } } }
  Object.assign(discoveryState, {
    found: [],
    cloudChecked: true,
    cloudAt: Date.now(),
    cloud: [{ printerId: to, name, model: 'M1', linked: false, localAddrs: ['172.20.10.4'], secureName: null }]
  })
  const cards = (state: object) => {
    Object.assign(discoveryState, { scanning: false, waiting: false, ...state })
    const { cloud, local, found } = directory.call(vm) as unknown as Record<string, Array<{ key: string, newKey?: object }>>
    return [...cloud, ...local, ...found].map(e => `${e.key}${e.newKey ? ' asks' : ''}`)
  }
  // Not before the first search was through: its question would come too early.
  expect(cards({ startedAt: 10, finishedAt: 0, scanning: true })).toHaveLength(2)
  expect(cards({ startedAt: 10, finishedAt: 0 }).join()).not.toContain('asks')
  const together = cards({ startedAt: 10, finishedAt: 20 })
  expect(together).toHaveLength(1)
  expect(together[0]).toContain('asks')
  for (const later of [{ startedAt: 30, scanning: true }, { startedAt: 30 }, { startedAt: 30, waiting: true }, { startedAt: 30, finishedAt: 40 }]) {
    expect(cards({ finishedAt: 20, ...later })).toEqual(together)
  }
})
