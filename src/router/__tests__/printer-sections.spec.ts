import { describe, expect, it, test, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import Vue from 'vue'
import FrameMixin from '@/mixins/frame'
import { PRINTER_PAGE_PATHS } from '../printerPagePaths'
import {
  PAGE_KEYS,
  SECTIONS,
  cameraAccessOf,
  isCameraOwner,
  sectionForKey,
  sectionOf,
  sectionPath,
  visiblePages,
  visibleSections,
  type SectionContext
} from '../printerSections'

vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'local', isForeignSlug: (slug?: string) => slug === 'foreign' }))
vi.mock('@/api/socketActions', () => ({ SocketActions: {} }))

const simple: SectionContext = { slicer: false, camera: null, history: true, timelapse: false, diagnostics: true, foreign: false }
const everything: SectionContext = { slicer: true, camera: 'front', history: true, timelapse: true, diagnostics: true, foreign: false, bedMesh: true }

const ids = (c: SectionContext) => visibleSections(c).map(s => s.id)

describe("a printer's sections", () => {
  test.each([
    ['/', 'overview'],
    ['/diagnostics', 'overview'],
    ['/jobs', 'jobs'],
    ['/history', 'jobs'],
    ['/preview', 'jobs'],
    ['/wifi', 'settings'],
    ['/camera/front', 'camera'],
    ['/maintenance', 'maintenance'],
    ['/tune', 'maintenance'],
    ['/control', 'control'],
    ['/configure', 'files']
  ])('%s is in %s', (page, id) => {
    expect(sectionOf(page)?.id).toBe(id)
  })

  it('have a home for every printer page, so none is lost from the rail', () => {
    // The Library is the account's, with a rail entry of its own under All printers;
    // the account itself (KAN-532) opens from the header's menu and G A.
    for (const page of PRINTER_PAGE_PATHS.filter(path => !['/library', '/account'].includes(path))) {
      expect(sectionOf(page), page).toBeDefined()
    }
  })

  it('shows native tools with Pro off as well as on', () => {
    expect(ids(simple)).toEqual(['overview', 'jobs', 'control', 'maintenance', 'settings', 'console', 'files'])
    expect(ids(everything)).toEqual(['overview', 'jobs', 'control', 'slice', 'camera', 'maintenance', 'settings', 'console', 'files'])
  })

  it('shows exactly Overview, Jobs, Slice and Camera for a foreign printer', () => {
    expect(ids({ ...everything, foreign: true })).toEqual(['overview', 'jobs', 'slice', 'camera'])
  })

  it('show a page only where it can work', () => {
    const jobs = SECTIONS.find(s => s.id === 'jobs')!
    expect(visiblePages(jobs, simple).map(p => p.path)).toEqual(['/jobs', '/preview', '/history'])
    const overview = SECTIONS.find(s => s.id === 'overview')!
    expect(visiblePages(overview, simple).map(p => p.path)).toEqual(['/', '/diagnostics'])
    expect(visiblePages(overview, simple).map(p => p.path)).toEqual(['/', '/diagnostics'])
    expect(visiblePages(overview, { ...everything, diagnostics: false }).map(p => p.path)).toEqual(['/'])
    expect(visiblePages(overview, everything).map(p => p.path)).toEqual(['/', '/diagnostics'])
    const maintenance = SECTIONS.find(s => s.id === 'maintenance')!
    expect(visiblePages(maintenance, simple).map(p => p.path)).toEqual(['/maintenance'])
    expect(visiblePages(maintenance, everything).map(p => p.path)).toEqual(['/maintenance', '/tune'])
  })

  it('does not add printer-only pages to a foreign printer', () => {
    const overview = SECTIONS.find(s => s.id === 'overview')!
    const wrapper = mount(Vue.extend({ mixins: [FrameMixin], render: h => h('div') }), {
      mocks: { $route: { params: { printer: 'foreign' } }, $store: { getters: {}, state: {} } }
    })
    const vm = wrapper.vm as any
    expect(vm.sections.map((s: any) => s.id)).toEqual(['overview', 'jobs', 'slice', 'camera'])
    expect(vm.pagesOf(overview).map((p: any) => p.path)).toEqual(['/'])
    wrapper.destroy()
  })

  it('counts as owner by the camera rule: not locked, server.info loaded, and protection absent or its status known', () => {
    const known = { loaded: true, hasProtection: true, status: { level: 'open' } }
    expect(isCameraOwner(false, { loaded: true, hasProtection: false, status: null })).toBe(true)
    expect(isCameraOwner(false, known)).toBe(true)
    // Fails closed: server.info not loaded, or protection's status not here yet.
    expect(isCameraOwner(false, { loaded: false, hasProtection: false, status: null })).toBe(false)
    expect(isCameraOwner(false, { loaded: true, hasProtection: true, status: null })).toBe(false)
    expect(isCameraOwner(true, known)).toBe(false)
  })

  it('reads access from the store: info not loaded is not an owner', () => {
    const store = (isMuon: boolean | null, components: string[], status: unknown = null) => ({
      getters: { 'server/isMuonPrinter': isMuon, 'server/componentSupport': (c: string) => components.includes(c) },
      state: { protection: { supported: components.includes('muon_protection') ? true : null, status } }
    })
    expect(isCameraOwner(false, cameraAccessOf(store(null, [])))).toBe(false)
    expect(isCameraOwner(false, cameraAccessOf(store(false, ['file_manager'])))).toBe(true)
    expect(isCameraOwner(false, cameraAccessOf(store(true, ['muon_protection'])))).toBe(false)
    expect(isCameraOwner(false, cameraAccessOf(store(true, ['muon_protection'], { level: 'protected' })))).toBe(true)
  })

  it('shows Camera to everyone where there is a camera, and to nobody where there is none (KAN-13414)', () => {
    expect(ids(simple)).not.toContain('camera')
    expect(ids(everything)).toContain('camera')
  })

  describe('the Camera tab, with no flicker (KAN-13414)', () => {
    const front = { uid: 'front', name: 'Front', enabled: true }
    function tabs (listed: boolean, cameras: unknown[]) {
      const state = Vue.observable({ webcams: { listed }, config: { uiSettings: { general: { enableDiagnostics: false } } } })
      const getters = Vue.observable({ 'webcams/getEnabledWebcams': cameras, 'webcams/getVisibleWebcams': cameras, 'server/componentSupport': () => false, 'mesh/getSupportsBedMesh': false })
      const wrapper = mount(Vue.extend({ mixins: [FrameMixin], render: h => h('div') }), { mocks: { $route: { params: { printer: 'local' } }, $store: { getters, state } } })
      return { state, getters, shown: () => ((wrapper.vm as any).sections as Array<{ id: string }>).some(s => s.id === 'camera'), to: () => (wrapper.vm as any).sectionContext.camera }
    }

    it('is not there before the printer has said, nor once it says it has none', async () => {
      localStorage.clear()
      const t = tabs(false, [])
      expect(t.shown()).toBe(false)
      t.state.webcams.listed = true
      await Vue.nextTick()
      expect(t.shown()).toBe(false)
    })

    it('stays while the list is read again, and goes when the camera is taken away', async () => {
      localStorage.clear()
      const t = tabs(true, [front])
      expect([t.shown(), t.to()]).toEqual([true, 'front'])
      // The connection dropped: the store is emptied.
      t.state.webcams.listed = false
      t.getters['webcams/getEnabledWebcams'] = t.getters['webcams/getVisibleWebcams'] = []
      await Vue.nextTick()
      expect(t.shown()).toBe(true)
      // A reload.
      const again = tabs(false, [])
      expect([again.shown(), again.to()]).toEqual([true, 'front'])
      again.state.webcams.listed = true
      await Vue.nextTick()
      expect(again.shown()).toBe(false)
      expect(tabs(false, []).shown()).toBe(false)
    })
  })

  it("go to the first camera's own page", () => {
    const camera = SECTIONS.find(s => s.id === 'camera')!
    expect(sectionPath(camera, everything)).toBe('/camera/front')
  })

  it('each have their own G key, none of them P', () => {
    const keys = [...SECTIONS.map(s => s.key), ...PAGE_KEYS.map(p => p.key)]
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys).not.toContain('p')
    expect(keys).not.toContain('g')
  })

  it('open from their G key only when shown', () => {
    expect(sectionForKey('j', simple)?.id).toBe('jobs')
    expect(sectionForKey('t', simple)?.id).toBe('console')
    expect(sectionForKey('f', simple)?.id).toBe('files')
    expect(sectionForKey('t', everything)?.id).toBe('console')
    expect(sectionForKey('f', everything)?.id).toBe('files')
    expect(sectionForKey('t', { ...everything, foreign: true })).toBeUndefined()
    expect(sectionForKey('f', { ...simple, foreign: true })).toBeUndefined()
  })
})

it('places Design after Slice with its own page and G D, only where enabled', () => {
  const enabled = { ...everything, design: true }
  expect(ids(enabled).slice(3, 6)).toEqual(['slice', 'design', 'camera'])
  expect(sectionForKey('d', enabled)).toBe(sectionOf('/design'))
  expect(sectionForKey('d', everything)).toBeUndefined()
  expect(sectionForKey('d', { ...enabled, foreign: true })).toBeUndefined()
})
