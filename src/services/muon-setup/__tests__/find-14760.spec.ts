import { afterEach, expect, it, vi } from 'vitest'
import { discoveryState, type CloudNearbyPrinter } from '@/services/muon-cloud/discovery'
import { checkNewPrinters, findNewPrinters } from '../find'

const id = 'ab'.repeat(32)
const other = 'cd'.repeat(32)
const row = (printerId: string, letter: string): CloudNearbyPrinter => ({
  printerId, name: 'M1', model: 'M1', linked: false, localAddrs: [], secureName: letter.repeat(20) + '.muonlan.net'
})
const fresh = row(id, 'a')
const saved = row(other, 'b')
const reply = (endpoint_id: string, setup: string) => new Response(JSON.stringify({ result: { endpoint_id, setup } }))
afterEach(() => {
  discoveryState.cloud = []
  vi.unstubAllGlobals()
})

// A setup link is public. Sharing a name or an address must never be enough.
it('KAN-14760: a public setup link checks each secure identity and takes just the new printer', async () => {
  discoveryState.cloud = [saved, fresh]
  const read = vi.fn(async (url: string) => url.includes(fresh.secureName!) ? reply(id, 'new') : reply(other, 'complete'))
  vi.stubGlobal('fetch', read)
  expect(await findNewPrinters('')).toMatchObject([{ id, origin: 'https://' + fresh.secureName }])
  expect(read).toHaveBeenCalledWith('https://' + fresh.secureName + '/server/muon/identity', expect.objectContaining({ credentials: 'omit', redirect: 'error' }))
  read.mockClear()
  expect(await findNewPrinters(id.slice(0, 16))).toMatchObject([{ id }])
  expect(read).toHaveBeenCalledTimes(1)
  expect(await findNewPrinters('invalid')).toEqual([])
  expect(read).toHaveBeenCalledTimes(1)
})

it('KAN-14760: setup rejects another endpoint even with the same prefix and never probes a locked or foreign name', async () => {
  discoveryState.cloud = [fresh, { ...saved, access: 'locked' }, { ...saved, secureName: 'other.invalid' }]
  const read = vi.fn(async () => reply(id.slice(0, 16) + other.slice(16), 'new'))
  vi.stubGlobal('fetch', read)
  expect(await findNewPrinters('')).toEqual([])
  expect(read).toHaveBeenCalledTimes(1)
})

it('KAN-14760: a second new printer leaves the choice open and a changed identity loses its setup action', async () => {
  discoveryState.cloud = [fresh, saved]
  vi.stubGlobal('fetch', async (url: string) => reply(url.includes(fresh.secureName!) ? id : other, 'in_progress'))
  expect(await findNewPrinters('')).toHaveLength(2)
  expect(discoveryState.cloud[0].setup).toBe('in_progress')
  vi.stubGlobal('fetch', async () => reply(other, 'complete'))
  expect(await findNewPrinters(id)).toEqual([])
  expect(discoveryState.cloud[0].setup).toBeUndefined()
})

// The legacy link asks for a specific suffix. A different device on the same network cannot take its place.
it('KAN-14760: the setup suffix and the endpoint must agree in the same reply', async () => {
  discoveryState.cloud = [fresh]
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ endpoint_id: id, setup: 'new', suffix: 'abcd' })))
  expect(await findNewPrinters('', undefined, 'abcd')).toHaveLength(1)
  expect(await findNewPrinters('', undefined, 'bcde')).toEqual([])
})

// A card discovered on a printer-served LAN must work even without a service entry.
it('KAN-14760: a locally discovered setup card rechecks its private address without a service row', async () => {
  const host = '192.168.1.20'
  const lan = { name: 'New', endpointId: id, setup: 'new', link: { phase: 'unlinked' }, host, apiUrl: 'http://' + host }
  discoveryState.found = [lan]
  const read = vi.fn(async () => reply(id, 'new'))
  vi.stubGlobal('fetch', read)
  try {
    expect(await findNewPrinters(id)).toMatchObject([{ id, origin: lan.apiUrl }])
    discoveryState.cloud = [{ ...fresh, access: 'locked' }]
    expect(await findNewPrinters(id)).toEqual([])
    expect(read).toHaveBeenCalledTimes(1)
  } finally {
    discoveryState.found = []
  }
})

// The list must not raise a permission prompt, repeat status work for a saved printer or probe on each repaint.
it('KAN-14760: Home checks only unsaved candidates, once per list and only with permission', async () => {
  discoveryState.cloud = [{ ...fresh }, { ...saved }]
  vi.stubGlobal('location', { protocol: 'https:' })
  const query = vi.fn().mockResolvedValue({ state: 'prompt' })
  vi.stubGlobal('navigator', { permissions: { query } })
  const read = vi.fn(async () => reply(id, 'new'))
  vi.stubGlobal('fetch', read)
  await checkNewPrinters([other])
  expect(read).not.toHaveBeenCalled()
  query.mockResolvedValue({ state: 'granted' })
  await Promise.all([checkNewPrinters([other]), checkNewPrinters([other])])
  expect(read).toHaveBeenCalledOnce()
  expect(discoveryState.cloud[0].setup).toBe('new')
})

// A second candidate may keep the finder waiting after the first replied. The first answer belongs to the old list too.
it('KAN-14760: a network change while another identity is pending discards the whole setup choice', async () => {
  discoveryState.cloud = [{ ...fresh, setup: undefined }, { ...saved, setup: undefined }]
  let finish!: (r: Response) => void
  const later = new Promise<Response>(resolve => { finish = resolve })
  vi.stubGlobal('fetch', async (url: string) => url.includes(fresh.secureName!) ? reply(id, 'new') : later)
  const looking = findNewPrinters('')
  await vi.waitFor(() => expect(discoveryState.cloud[0].setup).toBe('new'))
  discoveryState.cloud = [{ ...fresh, access: 'locked' }]
  finish(reply(other, 'complete'))
  expect(await looking).toEqual([])
})

// KAN-14831: Home already asks for identity. A completed setup still proves reach, a namesake does not.
it('KAN-14831: a live identity check belongs only to the listed endpoint and the current list', async () => {
  const p = row(id, 'a')
  discoveryState.cloud = [p]
  let finish!: (r: Response) => void
  vi.stubGlobal('fetch', () => new Promise<Response>(resolve => { finish = resolve }))
  const pending = findNewPrinters(id)
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
  expect(p).toMatchObject({ identityCheck: 'checking' })
  finish(reply(id, 'complete'))
  expect(await pending).toEqual([])
  expect(p).toMatchObject({ identityCheck: 'answered' })
  vi.stubGlobal('fetch', async () => reply(other, 'complete'))
  await findNewPrinters(id)
  expect(p).toMatchObject({ identityCheck: 'silent' })
})

it('KAN-14831: no room for a local request does not count as a failed check', async () => {
  const budget = await import('@/services/muon-cloud/ask-budget')
  const slot = vi.spyOn(budget, 'untilAsk').mockResolvedValue(null)
  const read = vi.fn()
  vi.stubGlobal('fetch', read)
  discoveryState.cloud = [row(id, 'a')]
  try {
    expect(await findNewPrinters('')).toEqual([])
    expect(read).not.toHaveBeenCalled()
    expect(discoveryState.cloud[0].identityCheck).toBeUndefined()
  } finally { slot.mockRestore() }
})

it('uses the name in the checked identity even when the listing only knows the model', async () => {
  discoveryState.cloud = [fresh]
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ endpoint_id: id, name: 'Osprey', setup: 'new', suffix: '85ca' })))
  expect(await findNewPrinters(id)).toMatchObject([{ id, name: 'Osprey', suffix: '85ca' }])
})
