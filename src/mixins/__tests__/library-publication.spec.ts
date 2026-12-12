import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'

const client = vi.hoisted(() => ({
  savesOf: vi.fn(),
  save: vi.fn(),
  unsave: vi.fn(),
  addToCollection: vi.fn(),
  createCollection: vi.fn(),
  removeFromCollection: vi.fn()
}))
vi.mock('@/services/library/store', () => ({ libraryClient: () => client }))

const pub = vi.hoisted(() => ({ loadPublication: vi.fn() }))
vi.mock('@/services/library/shelves', async (original) => ({
  ...await original() as object,
  loadPublication: pub.loadPublication
}))

const dl = vi.hoisted(() => ({ downloadSharedGcode: vi.fn(), gcodeFileName: vi.fn(() => 'print.gcode'), saveToComputer: vi.fn() }))
vi.mock('@/services/library/print-on', () => dl)

// eslint-disable-next-line import/first
import { Component, Mixins } from 'vue-property-decorator'
// eslint-disable-next-line import/first
import LibraryPublicationMixin from '../library-publication'

@Component({ template: '<div />' })
class Host extends Mixins(LibraryPublicationMixin) {}

const card = (over: Record<string, unknown> = {}) => ({
  key: 'pub:p1',
  kind: 'publication',
  id: 'p1',
  slug: 'desk-bracket',
  title: 'Desk bracket',
  picture: 'https://example.com/a.jpg',
  creator: 'Jack',
  handle: 'jack',
  makes: 2,
  remixes: 1,
  saves: 3,
  facts: '1 h · PLA',
  m1: true,
  tags: ['home', 'tools'],
  remixOf: null,
  makeOf: null,
  ...over
} as never)

const publication = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  slug: 'desk-bracket',
  title: 'Desk bracket',
  version: 2,
  description: '  A bracket.  ',
  tags: ['home'],
  counts: { makes: 9, remixes: 8, saves: 7 },
  colours: ['#FF0000', 'not-a-colour'],
  images: [{ id: 'i1', name: 'front', url: 'https://example.com/b.jpg' }],
  files: [{ id: 'g1', role: 'gcode', sha256: 'abc', size_bytes: 10, setup: { printer_model: 'Muon3D M1', material: 'PLA', nozzle_mm: 0.4 }, print_seconds: 3661, filament_g: 20 }],
  ...over
} as never)

const flush = async () => { for (let i = 0; i < 3; i++) { await Vue.nextTick(); await new Promise(resolve => setTimeout(resolve, 0)) } }

let mounted: Array<{ destroy: () => void }> = []
function mountHost (props: Record<string, unknown> = {}, storeState?: Record<string, unknown>) {
  const w = shallowMount(Host, {
    propsData: { card: card(), signedIn: true, ...props },
    mocks: { $store: { state: storeState ?? { printer: { printer: {} } } } }
  })
  mounted.push(w)
  return { w, vm: w.vm as any }
}

beforeEach(() => {
  vi.clearAllMocks()
  pub.loadPublication.mockResolvedValue(publication())
  client.savesOf.mockResolvedValue({ saves: [{ target: { id: 'p1' }, save_id: 's1' }] })
  client.save.mockResolvedValue({ id: 's-new' })
  client.unsave.mockResolvedValue({})
  client.addToCollection.mockResolvedValue({})
  client.createCollection.mockResolvedValue({ id: 'c-new', name: 'Mine' })
})
afterEach(() => { mounted.forEach(w => w.destroy()); mounted = [] })

describe('LibraryPublicationMixin reading', () => {
  it('reads the publication and its save state for a signed-in viewer', async () => {
    const { vm } = mountHost()
    await flush()
    expect(pub.loadPublication).toHaveBeenCalledWith('p1')
    expect(vm.publication.id).toBe('p1')
    expect(vm.saveId).toBe('s1')
    expect(vm.busy).toBe(false)
  })

  it('catalogue cards are not read', async () => {
    mountHost({ card: card({ kind: 'catalogue' }), signedIn: false })
    await flush()
    expect(pub.loadPublication).not.toHaveBeenCalled()
  })

  it('a failed read says why', async () => {
    pub.loadPublication.mockRejectedValueOnce(new Error("The Library didn't answer."))
    const { vm } = mountHost()
    await flush()
    expect(vm.error).toContain("didn't answer")
    expect(vm.publication).toBeNull()
  })

  it('a failed save lookup leaves the heart unsaved but working', async () => {
    client.savesOf.mockRejectedValueOnce(new Error('down'))
    const { vm } = mountHost()
    await flush()
    expect(vm.saveId).toBe('')
    await vm.toggleSave()
    expect(client.save).toHaveBeenCalledWith('p1')
    expect(vm.saveId).toBe('s-new')
  })

  it('a heart tap during the lookup wins over the lookup', async () => {
    let answer: (v: unknown) => void = () => {}
    client.savesOf.mockImplementationOnce(() => new Promise(resolve => { answer = resolve }))
    const { vm } = mountHost()
    await vm.toggleSave()
    answer({ saves: [{ target: { id: 'p1' }, save_id: 's1' }] })
    await flush()
    expect(vm.saveId).toBe('s-new')
  })
})

describe('LibraryPublicationMixin heart and collections', () => {
  it('toggleSave saves, then unsaves, emitting saved each time', async () => {
    const { vm, w } = mountHost()
    await flush()
    await vm.toggleSave()
    expect(client.unsave).toHaveBeenCalledWith('s1')
    expect(vm.saveId).toBe('')
    await vm.toggleSave()
    expect(client.save).toHaveBeenCalledWith('p1')
    expect(vm.saveId).toBe('s-new')
    expect(w.emitted('saved')).toHaveLength(2)
  })

  it('toggleSave failure says why and keeps the state', async () => {
    const { vm } = mountHost()
    await flush()
    client.unsave.mockRejectedValueOnce(Object.assign(new Error('nope'), { status: 500 }))
    await vm.toggleSave()
    expect(vm.saveId).toBe('s1')
    expect(vm.note).toBeTruthy()
    expect(vm.saving).toBe(false)
  })

  it('collect saves first when needed, then adds to the collection', async () => {
    const { vm } = mountHost({ collections: [{ id: 'c1', name: 'Garage' }] })
    await flush()
    vm.saveId = ''
    await vm.collect({ target: { value: 'c1' } })
    expect(client.save).toHaveBeenCalledWith('p1')
    expect(client.addToCollection).toHaveBeenCalledWith('c1', 's-new')
    expect(vm.note).toBe('Added to Garage.')
  })

  it('collect with an unknown collection does nothing', async () => {
    const { vm } = mountHost({ collections: [] })
    await vm.collect({ target: { value: 'nope' } })
    expect(client.addToCollection).not.toHaveBeenCalled()
  })

  it('createAndAdd reuses a made collection on retry, and forgets it after success', async () => {
    const { vm } = mountHost()
    vm.newName = '  Mine  '
    await vm.createAndAdd()
    expect(client.createCollection).toHaveBeenCalledWith('Mine')
    expect(client.addToCollection).toHaveBeenCalledWith('c-new', 's-new')
    expect(vm.made).toBeNull()
    expect(vm.naming).toBe(false)
    expect(vm.note).toBe('Added to Mine.')
  })

  it('uncollect removes from the opened collection and says so', async () => {
    const { vm, w } = mountHost({ inCollection: { id: 'c1', name: 'Garage', saveId: 's1' } })
    await flush()
    await vm.uncollect()
    expect(client.removeFromCollection).toHaveBeenCalledWith('c1', 's1')
    expect(w.emitted('removed')).toEqual([['c1']])
  })

  it('uncollect without a collection does nothing', async () => {
    const { vm } = mountHost()
    await vm.uncollect()
    expect(client.removeFromCollection).not.toHaveBeenCalled()
  })
})

describe('LibraryPublicationMixin shown facts', () => {
  it('counts, tags, pictures and description prefer the publication', async () => {
    const { vm } = mountHost()
    await flush()
    expect([vm.makes, vm.remixes, vm.saves]).toEqual([9, 8, 7])
    expect(vm.tags).toEqual(['home'])
    expect(vm.pictures).toContain('https://example.com/a.jpg')
    expect(vm.pictures).toContain('https://example.com/b.jpg')
    expect(vm.shown).toBe(vm.pictures[0])
    expect(vm.description).toBe('A bracket.')
    expect(vm.colours).toEqual(['#ff0000'])
  })

  it('falls back to the card before the publication loads', () => {
    const { vm } = mountHost({ signedIn: false })
    expect(vm.makes).toBe(2)
    expect(vm.colours).toEqual([])
    expect(vm.remixHref).toContain('/p/desk-bracket/remix')
  })

  it('specs come from the print\'s first setup, else the card facts', async () => {
    const { vm } = mountHost()
    await flush()
    expect(vm.specs.map((s: any) => s.label)).toEqual(['Printer', 'Material', 'Nozzle', 'Time', 'Filament'])
    const bare = mountHost({ card: card({ kind: 'catalogue', facts: '2 h · PLA' }), signedIn: false })
    expect(bare.vm.specs).toEqual([{ label: 'Print', value: '2 h · PLA' }])
  })

  it('sliceTo carries the publication id and version', async () => {
    const { vm } = mountHost()
    await flush()
    expect(vm.sliceTo).toEqual({ path: '/slice', query: { library: 'p1', version: '2' } })
  })

  it('loadedLine is empty with no printer, and names what is loaded with one', async () => {
    const none = mountHost({ printerName: null })
    expect(none.vm.loadedLine).toBe('')
    const state = { printer: { printer: { save_variables: { variables: { muon_material: 'PLA', muon_material_colour: '#FF0000' } } } } }
    const loaded = mountHost({ printerName: 'Boxwood' }, state)
    expect(loaded.vm.loaded.material).toBe('PLA')
    expect(loaded.vm.loadedLine).toContain('Boxwood has')
    expect(loaded.vm.loadedLine).toContain('loaded')
  })

  it('colourLabel shows the hex for a custom colour', () => {
    const { vm } = mountHost({ signedIn: false })
    expect(vm.colourLabel('#123456')).toBe('#123456')
  })

  it('go emits the print then close for a publication with a print', async () => {
    const { vm, w } = mountHost()
    await flush()
    vm.go()
    expect(w.emitted('print')).toHaveLength(1)
    expect(w.emitted('close')).toHaveLength(1)
  })

  it('download fetches the checked G-code and saves it', async () => {
    dl.downloadSharedGcode.mockResolvedValueOnce({ bytes: new Uint8Array([1]) })
    const { vm } = mountHost()
    await flush()
    await vm.download()
    expect(dl.downloadSharedGcode).toHaveBeenCalled()
    expect(dl.saveToComputer).toHaveBeenCalled()
    expect(vm.downloading).toBe(false)
  })

  it('download failure says why', async () => {
    dl.downloadSharedGcode.mockRejectedValueOnce(Object.assign(new Error('changed'), { status: 409 }))
    const { vm } = mountHost()
    await flush()
    await vm.download()
    expect(vm.note).toBeTruthy()
    expect(vm.downloading).toBe(false)
  })

  it('download without a print does nothing', async () => {
    const { vm } = mountHost({ card: card({ kind: 'catalogue' }), signedIn: false })
    await vm.download()
    expect(dl.downloadSharedGcode).not.toHaveBeenCalled()
  })
})
