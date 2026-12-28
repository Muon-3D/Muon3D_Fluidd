import { expect, it } from 'vitest'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { printersPage } from '../model'

function entry (id: string, key = id): DirectoryEntry {
  return {
    key,
    name: key,
    section: 'cloud',
    endpointId: null,
    health: 'online',
    detail: 'Ready',
    host: null,
    active: null,
    linkedTo: 'mine',
    saved: [],
    cloud: { id, name: key, model: 'M1', version: '1', linked_at: 0, last_seen: 0, online: true, online_since: null }
  }
}

function page (cloud: DirectoryEntry[], groups: string[][], local: DirectoryEntry[] = []) {
  return printersPage({
    directory: { cloud, local, found: [] },
    groups: groups.map((printers, index) => ({ id: String(index), name: String(index), printers })),
    status: {},
    activeJob: null,
    signedIn: true
  })
}

it('reads at most one extra pass of the directory to place all current group members', () => {
  const rows = Array.from({ length: 256 }, (_, i) => entry(String(i)))
  const reversed = rows.map(e => e.key).reverse()
  const groups = Array.from({ length: 16 }, (_, i) => reversed.slice(i * 16, i * 16 + 16))
  let reads = 0
  const cloud = new Proxy(rows, {
    get (target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++
      return Reflect.get(target, key, receiver)
    }
  })
  page(cloud, [])
  const ordinaryReads = reads
  reads = 0
  page(cloud, [['0']])
  expect(reads - ordinaryReads).toBeLessThanOrEqual(1)
  reads = 0
  const result = page(cloud, groups)
  expect(result.groups.flatMap(group => group.tiles.map(tile => tile.key))).toEqual(reversed)
  expect(reads - ordinaryReads).toBeLessThanOrEqual(rows.length)
})

it('keeps the first exact match, old-key fallback, pending question and group order on each rebuild', () => {
  const first = entry('a', 'first')
  const second = entry('a', 'second')
  const other = { ...entry('b'), older: [entry('a'), entry('c'), entry('d')], newKey: { from: 'd', to: 'b' } }
  const local = { ...entry('local'), section: 'local' as const, cloud: undefined, older: [entry('e')] }
  const groups = [['a', 'missing', 'e'], ['a', 'd'], ['c']]
  const cloud = [other, first, second]
  const grouped = () => page(cloud, groups, [local]).groups.filter(group => group.editable)
    .map(group => group.tiles.map(tile => tile.entry))
  expect(grouped()).toEqual([[first, local], [], [other]])
  cloud.reverse()
  expect(grouped()).toEqual([[second, local], [], [other]])
})
