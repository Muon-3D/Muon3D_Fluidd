import { describe, expect, it, vi } from 'vitest'
import { printerDirectory, type DirectorySources } from '../directory'
import type { CloudPrinter } from '../api'
import type { CloudNearbyPrinter } from '../discovery'
import type { InstanceConfig } from '@/store/config/types'
import { cardStopTarget } from '@/services/control/card-stop'
import { printersPage, type PageSources } from '@/services/printers-page/model'
import { switcherGroups } from '../switcher-groups'
import { pickable } from '@/services/printers-page/pick'
import { keepAnswer, networkNameOf, newKeys } from '../new-key'

vi.mock('@/store', () => ({ default: { state: { config: {} } } }))

// KAN-13412: a printer that was set up again has a new key, and its older entry was a second "Maple" beside it.
const OLD = 'e5cae5ca'.repeat(8)
const NEW = '1a2b1a2b'.repeat(8)
const THIRD = 'ead9ead9'.repeat(8)
const NAME = 'Maple · E5CA'

const saved = (endpointId: string | undefined, host = '192.168.1.5', name = NAME, f: Partial<InstanceConfig> = {}): InstanceConfig =>
  ({ name, apiUrl: `http://${host}`, socketUrl: `ws://${host}/websocket`, active: false, ...(endpointId ? { endpointId } : {}), ...f })
const owned = (id: string, name = NAME, online = false): CloudPrinter =>
  ({ id, name, model: 'M1', version: '1', linked_at: 0, last_seen: 0, online, online_since: null })
const beside = (printerId: string, name = NAME, f: Partial<CloudNearbyPrinter> = {}): CloudNearbyPrinter =>
  ({ printerId, name, model: 'M1', linked: false, localAddrs: ['172.20.10.4'], secureName: null, ...f })

function dir (o: Partial<DirectorySources>) {
  const d = printerDirectory({
    account: [], status: {}, email: null, saved: [], found: [], cloudNearby: [], nearby: [], activeCloudId: null, local: null, searching: false, looked: true, ...o
  })
  return { ...d, all: [...d.cloud, ...d.local, ...d.found] }
}
const both = { saved: [saved(OLD)], cloudNearby: [beside(NEW)] }

describe('one card for a printer with a new key', () => {
  it('is the card of the printer that answers, with the older entry in it and the question', () => {
    const { all } = dir(both)
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({ endpointId: NEW, newKey: { from: OLD, to: NEW }, older: [{ endpointId: OLD }] })
  })

  it('the same for an older entry that only the account holds', () => {
    const { all } = dir({ account: [owned(OLD)], cloudNearby: [beside(NEW)] })
    expect(all).toHaveLength(1)
    expect(all[0]).toMatchObject({ endpointId: NEW, older: [{ cloud: { id: OLD } }] })
  })

  it.each<[string, Partial<DirectorySources>]>([
    ['another serial', { saved: [saved(OLD, '192.168.1.5', 'Maple · 11AA')], cloudNearby: [beside(NEW)] }],
    ['another name', { saved: [saved(OLD, '192.168.1.5', 'Birch · E5CA')], cloudNearby: [beside(NEW)] }],
    ['a name somebody typed', { saved: [saved(OLD, '192.168.1.5', 'Maple')], cloudNearby: [beside(NEW)] }],
    ['the old key on this network', { saved: [saved(OLD)], cloudNearby: [beside(NEW), beside(OLD, NAME, { localAddrs: ['172.20.10.5'] })] }],
    ['the old key online in the account', { account: [owned(OLD, NAME, true)], cloudNearby: [beside(NEW)] }],
    ['a new one that does not answer either', { saved: [saved(OLD), saved(NEW, '192.168.1.6')] }],
    ['a new one that is locked', { saved: [saved(OLD)], cloudNearby: [beside(NEW, NAME, { access: 'locked' })] }],
    ['two that could be it', { saved: [saved(OLD)], cloudNearby: [beside(NEW), beside(THIRD, NAME, { localAddrs: ['172.20.10.6'] })] }],
    ['a search that is not over', { ...both, looked: false }]
  ])('two cards as before with %s', (_, o) => {
    const { all } = dir(o)
    expect(all.length).toBeGreaterThan(1)
    expect(all.some(e => e.older || e.newKey)).toBe(false)
  })

  it('after No they are two cards for good, and no other new key is ever asked about', () => {
    const said = [{ from: OLD, to: NEW, same: false }]
    for (const id of [NEW, THIRD]) {
      const { all } = dir({ ...both, newKeys: said, cloudNearby: [beside(id)] })
      expect(all).toHaveLength(2)
      expect(all.some(e => e.older || e.newKey)).toBe(false)
    }
    // Whatever was said of it before.
    expect(dir({ ...both, newKeys: [{ from: OLD, to: THIRD, same: true }, ...said], cloudNearby: [beside(THIRD)] }).all).toHaveLength(2)
  })

  it('a No takes the place of what was said before, here and in another tab', () => {
    keepAnswer(OLD, THIRD, true)
    keepAnswer(OLD, NEW, false)
    expect(newKeys.answers).toEqual([{ from: OLD, to: NEW, same: false }])
    const said = [{ from: THIRD, to: NEW, same: false }]
    localStorage.setItem('muon.newKeys', JSON.stringify(said))
    window.dispatchEvent(new StorageEvent('storage', { key: 'muon.newKeys' }))
    expect(newKeys.answers).toEqual(said)
    localStorage.clear()
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    expect(newKeys.answers).toEqual([])
  })

  it('an old key that answered when it was asked makes them two, though no list names it', () => {
    const { all, apart } = dir({ ...both, heardKeys: [OLD] })
    expect(all).toHaveLength(2)
    expect(apart).toEqual(expect.arrayContaining([OLD, NEW]))
    expect(dir(both).apart).toEqual([])
  })

  it('is not picked for a print before the question is answered', () => {
    const tile = (e: object) => ({ state: 'ready', label: 'Ready', entry: e }) as never
    const [card] = dir(both).all
    expect(pickable(tile(card))).toEqual({ ok: false, reason: 'Answer the question first' })
    expect(pickable(tile({ ...card, newKey: undefined })).ok).toBe(true)
  })

  it('after Yes an account entry stays in the card without a question, until its key answers', () => {
    const o = { account: [owned(OLD)], saved: [saved(NEW, '172.20.10.4')], cloudNearby: [beside(NEW)], newKeys: [{ from: OLD, to: NEW, same: true }] }
    const { all, newKeysOver } = dir(o)
    expect(all).toHaveLength(1)
    expect(all[0].older).toHaveLength(1)
    expect(all[0].newKey).toBeUndefined()
    expect(newKeysOver).toEqual([])
    const again = dir({ ...o, account: [owned(OLD, NAME, true)] })
    expect(again.all).toHaveLength(2)
    expect(again.newKeysOver).toEqual([{ from: OLD, to: NEW }])
  })

  it('the stop of the card is for the printer with the new key, and that of the older entry for its own', () => {
    const [card] = dir(both).all
    const $store = { state: { config: { instances: both.saved } } } as never
    expect(cardStopTarget(card, NAME, $store)).toMatchObject({ id: NEW })
    expect(JSON.stringify(cardStopTarget(card, NAME, $store))).not.toContain(OLD)
    expect(JSON.stringify(cardStopTarget(card, NAME, $store))).not.toContain('192.168.1.5')
    expect(cardStopTarget(card.older![0], NAME, $store)).toMatchObject({ id: OLD, apiUrl: 'http://192.168.1.5', moved: true })
  })

  it('the card stands in the group its older entry has in the account only once the person said yes', () => {
    const o = { account: [owned(OLD)], saved: [saved(NEW, '172.20.10.4')], cloudNearby: [beside(NEW)] }
    const page = (d: ReturnType<typeof dir>) => printersPage({ directory: d, status: {}, groups: [{ id: 'g', name: 'Shop', printers: [OLD] }], activeJob: null, signedIn: true } as unknown as PageSources)
    const keys = (p: ReturnType<typeof page>) => p.groups.map(g => [g.id, g.tiles.length])
    expect(keys(page(dir(o)))).toContainEqual(['saved', 1])
    const after = keys(page(dir({ ...o, newKeys: [{ from: OLD, to: NEW, same: true }] })))
    expect(after).toContainEqual(['g', 1])
    expect(after.some(([id]) => id === 'saved')).toBe(false)
  })

  it('the switcher follows the same rule', () => {
    const card = { ...dir({ account: [owned(OLD), owned(NEW, NAME, true)] }).all[0] }
    expect(card).toMatchObject({ cloud: { id: NEW }, newKey: { from: OLD } })
    const groups = [{ id: 'g', name: 'Shop', printers: [OLD] }]
    const ids = (e: typeof card) => switcherGroups([e] as never, groups as never).map(g => g.id)
    expect(ids(card)).not.toContain('g')
    expect(ids({ ...card, newKey: undefined })).toContain('g')
  })
})

describe("a printer's own network name", () => {
  it.each([
    [{ saved: [saved(OLD, 'muon-maple-e5ca.local', 'Bench')] }, 'maple-e5ca'],
    [{ saved: [saved(OLD, '192.168.1.5', 'Bench', { mdnsHost: 'muon-maple-e5ca.local' })] }, 'maple-e5ca'],
    [{ saved: [saved(OLD, '192.168.1.5', 'Maple e5ca')] }, 'maple-e5ca'],
    [{ saved: [saved(OLD, '192.168.1.5', 'Room 1234')] }, null],
    [{ saved: [saved(OLD, '192.168.1.5', 'Bench', { ownName: 'Maple · E5CA' })] }, null]
  ])('%# is read only where the printer made it', (o, name) => {
    expect(networkNameOf(dir(o).all[0])).toBe(name)
  })
})
