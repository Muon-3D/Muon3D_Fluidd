import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Design from '../Design.vue'
import { fakeService } from '@/services/library/__tests__/fakeService'
import { libraryPromise } from '@/services/library/promise'
import { FEATURE_LIBRARY_WORDS, type LibrarySave } from '@/services/slicer-bridge/vendor/printer-client/bridge/protocol'

const cloud = vi.hoisted(() => ({ state: null as unknown as { account: { id: string } | null } }))
vi.mock('@/services/muon-cloud/state', async () => {
  const { default: V } = await import('vue')
  cloud.state = V.observable({ account: { id: 'fixture' } as { id: string } | null })
  return { cloudState: cloud.state, cloudPrinterConnection: vi.fn() }
})

/** The frame's host, replaced: what Design.vue gives it and sends it is what is under test. */
const frame = vi.hoisted(() => ({ features: [] as string[], options: null as any, sent: [] as any[] }))
vi.mock('@/services/design-bridge/host', () => ({
  startDesignHost: (options: any) => {
    frame.options = options
    return {
      connected: true,
      get clientFeatures () { return frame.features },
      libraryStatus: (status: any) => frame.sent.push(status),
      libraryOpen: () => {},
      close: () => {}
    }
  }
}))
vi.mock('@/services/design-bridge/designUrl', () => ({
  configuredDesignUrl: () => new URL('https://design.test/embed.html'),
  designPresence: { state: 'present' },
  probeDesign: async () => true
}))

const store = await import('@/services/library/store')

const OLD = ['library', 'library.source']
const NEW = [...OLD, FEATURE_LIBRARY_WORDS]
const VERSION = '2026-10-13'
const save: LibrarySave = {
  item: null, name: 'Bracket', origin: 'card', consent: VERSION, project: new TextEncoder().encode('PK\u0003\u0004project').buffer as ArrayBuffer, outputs: [], thumbnail: null, summary: {}
}
const signal = new AbortController().signal

async function mountDesign (features: string[]) {
  frame.features = features
  const service = fakeService({ enabled: false })
  service.queue(/^\/v1\/library$/, 200, { enabled: false, promise_version: VERSION, account: null, used_bytes: 0, quota_bytes: 1 })
  store.setLibraryClient(service.client())
  const wrapper = shallowMount(Design, {
    mocks: { $route: { query: {}, fullPath: '/design' }, $vuetify: { theme: { dark: true } } }
  })
  await new Promise(resolve => setTimeout(resolve, 0))
  await Vue.nextTick()
  return { service, wrapper }
}

describe('the Library promise and Design', () => {
  beforeEach(() => {
    store.resetLibrary('fixture')
    frame.options = null
    frame.sent = []
  })

  it.each([['an older Design', OLD], ['one that lists nothing', []]])('%s gets no promise, in an answer or an event, and its consent is refused', async (_, features) => {
    const { service, wrapper } = await mountDesign(features)
    expect((await frame.options.library.status(signal)).promise).toBeNull()

    frame.sent = []
    store.libraryState.usedBytes = 1
    await Vue.nextTick()
    expect(frame.sent.map(status => status.promise)).toEqual([null])

    const before = service.calls.length
    await expect(frame.options.library.save(save, { signal, onStep: () => {} })).rejects.toMatchObject({ detail: 'consent_required' })
    expect(service.calls.slice(before)).toEqual([])
    expect(store.libraryState.enabled).toBe(false)
    wrapper.destroy()
  })

  it('a Design that shows the words gets them whole, in an answer and an event', async () => {
    const { wrapper } = await mountDesign(NEW)
    const words = { version: VERSION, summary: libraryPromise(VERSION)?.summary }
    expect((await frame.options.library.status(signal)).promise).toMatchObject(words)

    frame.sent = []
    store.libraryState.usedBytes = 1
    await Vue.nextTick()
    expect(frame.sent.at(-1).promise).toMatchObject(words)
    wrapper.destroy()
  })
})
