import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FEATURE_LIBRARY_WORDS, parseLibraryStatus, type LibrarySave } from '../vendor/printer-client/bridge/protocol'
import { fakeService } from '@/services/library/__tests__/fakeService'
import { libraryPromise } from '@/services/library/promise'

const cloud = vi.hoisted(() => ({ state: null as unknown as { account: { id: string } | null } }))
vi.mock('@/services/muon-cloud/state', async () => {
  const { default: V } = await import('vue')
  cloud.state = V.observable({ account: { id: 'fixture' } as { id: string } | null })
  return { cloudState: cloud.state, cloudPrinterConnection: vi.fn() }
})

const store = await import('@/services/library/store')
const { createFluiddLibrary, showsPromiseWords } = await import('../library')

/**
 * The slicer's card is a place where a person agrees to the Library's promise,
 * so it gets the promise only if it shows the words, and gets them whole
 * (KAN-12605).
 */
const OLD = ['ui.look', 'printer.setup', 'printer.material', 'library', 'account']
const NEW = [...OLD, FEATURE_LIBRARY_WORDS]
const versions = ['2026-09-26', '2026-10-13', '2026-12-10']

const save = (consent: string | null): LibrarySave => ({
  item: null, name: 'Bracket', origin: 'card', consent, project: new TextEncoder().encode('PK\u0003\u0004project').buffer as ArrayBuffer, outputs: [], thumbnail: null, summary: {}
})

function library (features: readonly string[], version: string) {
  const service = fakeService({ enabled: false })
  store.setLibraryClient(service.client())
  Object.assign(store.libraryState, { checked: true, promiseVersion: version })
  return { service, host: createFluiddLibrary({ showsWords: () => showsPromiseWords(features), browse: () => {} }) }
}
const signal = new AbortController().signal

beforeEach(() => store.resetLibrary('fixture'))

describe('the Library promise and the slicer', () => {
  it.each(versions)('a slicer that shows the words gets the whole text of %s, uncut on both sides of the bridge', async version => {
    const { service, host } = library(NEW, version)
    service.queue(/^\/v1\/library$/, 200, { enabled: false, promise_version: version, account: null, used_bytes: 0, quota_bytes: 1 })
    const words = libraryPromise(version)?.summary
    const atTheSlicer = parseLibraryStatus(parseLibraryStatus(await host.status(signal)))
    expect(atTheSlicer?.promise).toMatchObject({ version, summary: words })
  })

  it.each([['an older slicer', OLD], ['one that lists nothing', []]])('%s gets no promise, so it has nothing to agree to', async (_, features) => {
    const { host } = library(features, '2026-10-13')
    const status = await host.status(signal)
    expect(status.promise).toBeNull()
    expect(status).toMatchObject({ signedIn: true, enabled: false })
  })

  it('a consent from a slicer that does not show the words is refused before anything is sent', async () => {
    const { service, host } = library(OLD, '2026-10-13')
    await expect(host.save(save('2026-10-13'), { signal, onStep: () => {} })).rejects.toMatchObject({ detail: 'consent_required' })
    expect(service.calls).toEqual([])
    expect(store.libraryState.enabled).toBe(false)
  })

  it('a consent from a slicer that shows them is still the version the service asks for, or refused', async () => {
    const { service, host } = library(NEW, '2026-10-13')
    await expect(host.save(save('2026-12-10'), { signal, onStep: () => {} })).rejects.toMatchObject({ detail: 'promise_changed' })
    expect(service.calls.filter(call => call.path === '/v1/library/consent')).toEqual([])
  })
})

it('refuses a saved project larger than its listing and tells the page', async () => {
  const service = fakeService()
  store.setLibraryClient(service.client())
  const readFailed = vi.fn()
  const host = createFluiddLibrary({ showsWords: () => true, browse: vi.fn(), readFailed })
  const saved = await host.save(save(null), { signal, onStep: vi.fn() })
  const file = service.items.get(saved.item)!._versions[0].files[0]
  service.stored.set(file.sha256, new Uint8Array(file.size_bytes + 1))
  await expect(host.get(saved.item, saved.version, signal)).rejects.toBeDefined()
  expect(readFailed).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('too large') }))
})
