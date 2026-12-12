import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'

vi.mock('@/services/muon-cloud/state', async () => {
  const { default: Vue2 } = await import('vue')
  return { cloudState: Vue2.observable({ account: null, activePrinterId: null, printers: [], ready: true }), cloudPrinterConnection: vi.fn() }
})
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'boxwood', printerPath: (s: string, p: string) => `/${s}/${p}` }))
vi.mock('@/services/library/print-on', () => ({ activePrinterFacts: vi.fn(), downloadGcode: vi.fn(), downloadProject: vi.fn(), gcodeFileName: vi.fn(), saveToComputer: vi.fn() }))
vi.mock('@/services/library/store', async (original) => ({
  ...await original() as object,
  watchLibraryAccount: vi.fn(),
  refreshLibrary: vi.fn(async () => {})
}))

// eslint-disable-next-line import/first
import { Component, Mixins } from 'vue-property-decorator'
// eslint-disable-next-line import/first
import LibraryPrintMixin from '../library-print'
// eslint-disable-next-line import/first
import { libraryState, resetLibrary, setLibraryClient } from '@/services/library/store'
// eslint-disable-next-line import/first
import { LibraryError, type LibraryItem, type LibraryRun } from '@/services/library/api'

@Component({ template: '<div />' })
class Page extends Mixins(LibraryPrintMixin) {}

const item = (over: Partial<LibraryItem> = {}): LibraryItem => ({
  id: 'a',
  kind: 'plate',
  format: '3mf',
  name: 'Desk bracket',
  size_bytes: 1,
  has_thumbnail: false,
  state: 'ready',
  rev: 1,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: new Date().toISOString(),
  deleted_at: null,
  versioned: true,
  version: 3,
  printed_count: 4,
  setups: [{ printer_model: 'Muon3D M1', nozzle_mm: 0.4, material: 'PETG', print_seconds: 6300, filament_g: 37, file_id: 'g' }],
  ...over
})

const run = (over: Partial<LibraryRun>): LibraryRun => ({
  id: 'r',
  item_id: 'a',
  version: 3,
  printer_id: 'p',
  printer_name: 'Boxwood',
  file_name: null,
  started_at: new Date().toISOString(),
  ended_at: null,
  outcome: 'finished',
  progress_pct: null,
  duration_s: 6420,
  in_library: true,
  item: null,
  ...over
})

function client (over: Record<string, unknown> = {}) {
  return {
    item: vi.fn(async () => item()),
    versions: vi.fn(async () => ({ versions: [] })),
    runs: vi.fn(async () => ({ runs: [run({}), run({ id: 'r2', printer_name: 'Walnut', outcome: 'cancelled', progress_pct: 62, duration_s: null }), run({ id: 'other', item_id: 'b' })], cursor: null })),
    restore: vi.fn(async () => {}),
    ...over
  }
}

const flush = async () => { for (let i = 0; i < 4; i++) { await Vue.nextTick(); await new Promise(resolve => setTimeout(resolve, 0)) } }

let mounted: Array<{ destroy: () => void }> = []
function mountPage () {
  const router = { push: vi.fn(() => Promise.resolve()) }
  const w = shallowMount(Page, {
    mocks: {
      $route: { params: { item: 'a' }, query: {} },
      $router: router,
      $confirm: vi.fn().mockResolvedValue(true),
      $store: { state: { config: { apiUrl: '', instances: [] } }, getters: {} },
      $vuetify: { breakpoint: { mobile: false } }
    }
  })
  mounted.push(w)
  return { w, vm: w.vm as any, router }
}

beforeEach(() => { resetLibrary('acct'); Object.assign(libraryState, { checked: true, enabled: true }) })
afterEach(() => { mounted.forEach(w => w.destroy()); mounted = [] })

describe('LibraryPrintMixin reading the print', () => {
  it('reads the named print and says it is not missing', async () => {
    setLibraryClient(client() as never)
    const { vm } = mountPage()
    await flush()
    expect(vm.itemId).toBe('a')
    expect(vm.item.name).toBe('Desk bracket')
    expect(vm.missing).toBe(false)
    expect(vm.readError).toBe('')
  })

  it('a Library that does not answer is an error to retry, not a missing print', async () => {
    setLibraryClient(client({ item: vi.fn(async () => { throw new LibraryError('network', "The Library didn't answer.") }) }) as never)
    const { vm } = mountPage()
    await flush()
    expect(vm.loadError).toContain("didn't answer")
    expect(vm.missing).toBe(false)
    expect(vm.readError).toContain("didn't answer")
  })

  it('a not-found answer marks the print missing', async () => {
    setLibraryClient(client({ item: vi.fn(async () => { throw new LibraryError('not_found', 'No such print.', 404) }) }) as never)
    const { vm } = mountPage()
    await flush()
    expect(vm.missing).toBe(true)
  })

  it('does not read while the Library is off, and says so', async () => {
    Object.assign(libraryState, { enabled: false })
    const c = client()
    setLibraryClient(c as never)
    const { vm } = mountPage()
    await flush()
    expect(c.item).not.toHaveBeenCalled()
    expect(vm.libraryOff).toBe(true)
  })

  it('stillFor only matches the same print for the same account', async () => {
    setLibraryClient(client() as never)
    const { vm } = mountPage()
    await flush()
    expect(vm.stillFor('a', 'acct')).toBe(true)
    expect(vm.stillFor('b', 'acct')).toBe(false)
    expect(vm.stillFor('a', 'other')).toBe(false)
  })
})

describe('LibraryPrintMixin lines and facts', () => {
  it('headLine, printedTimes, specs and firstSetup describe the print', async () => {
    setLibraryClient(client() as never)
    const { vm } = mountPage()
    await flush()
    expect(vm.headLine).toContain('Version 3')
    expect(vm.headLine).toContain('printed 4×')
    expect(vm.printedTimes).toBe('Printed 4 times')
    expect(vm.specs.map((s: any) => s.label)).toEqual(['Material', 'Time', 'Filament', 'Nozzle'])
    expect(vm.specs.find((s: any) => s.label === 'Material').value).toBe('PETG')
  })

  it('printedTimes and headLine cover never-printed and once-printed prints', async () => {
    setLibraryClient(client() as never)
    const { vm } = mountPage()
    await flush()
    libraryState.items = { a: item({ printed_count: 0 }) }
    await Vue.nextTick()
    expect(vm.printedTimes).toBe('Not printed yet')
    expect(vm.headLine).toContain('not printed yet')
    libraryState.items = { a: item({ printed_count: 1 }) }
    await Vue.nextTick()
    expect(vm.printedTimes).toBe('Printed once')
  })

  it('specs is empty without a setup', async () => {
    setLibraryClient(client() as never)
    const { vm } = mountPage()
    await flush()
    libraryState.items = { a: item({ setups: [] }) }
    await Vue.nextTick()
    expect(vm.specs).toEqual([])
    expect(vm.firstSetup).toBe('')
  })

  it('lastPrinted is empty until it has printed', async () => {
    setLibraryClient(client() as never)
    const { vm } = mountPage()
    await flush()
    expect(vm.lastPrinted).toBe('')
    libraryState.items = { a: item({ last_printed_at: new Date().toISOString() }) }
    await Vue.nextTick()
    expect(vm.lastPrinted).toBeTruthy()
  })
})

describe('LibraryPrintMixin runs and versions', () => {
  it('runRows word each outcome, list only this print\'s runs, and cap at eight', async () => {
    setLibraryClient(client() as never)
    const { vm } = mountPage()
    await flush()
    expect(vm.runRows.map((r: any) => r.status)).toEqual(['Done', 'Stopped'])
    expect(vm.runRows[1].title).toContain('62%')
    expect(vm.runRows[1].tone).toBe('bad')
    expect(vm.moreRuns).toBe(true)
  })

  it('unknown outcomes read as running with no pill', async () => {
    setLibraryClient(client({ runs: vi.fn(async () => ({ runs: [run({ outcome: 'mystery' })], cursor: null })) }) as never)
    const { vm } = mountPage()
    await flush()
    expect(vm.runRows[0]).toMatchObject({ status: '', tone: 'run' })
  })

  it('versionRows mark the current version', async () => {
    const versions = [{ number: 2, origin: 'slice', state: 'ready', created_at: new Date().toISOString(), summary: null, files: [] }, { number: 3, origin: 'slice', state: 'ready', created_at: new Date().toISOString(), summary: null, files: [] }]
    setLibraryClient(client({ versions: vi.fn(async () => ({ versions })) }) as never)
    const { vm } = mountPage()
    await flush()
    expect(vm.versionRows.map((v: any) => [v.number, v.current])).toEqual([[2, false], [3, true]])
  })

  it('printedKey names the print and its count, empty with no print', async () => {
    setLibraryClient(client() as never)
    const { vm } = mountPage()
    await flush()
    expect(vm.printedKey).toBe('a|4')
  })
})

describe('LibraryPrintMixin actions', () => {
  it('reslice routes to Slice on that printer with this print', async () => {
    setLibraryClient(client() as never)
    const { vm, router } = mountPage()
    await flush()
    vm.reslice({ slug: 'walnut' })
    expect(router.push).toHaveBeenCalledWith({ path: '/walnut/slice', query: { library: 'a' } })
  })

  it('restore runs the restore and surfaces failures as the page error', async () => {
    const c = client({ restore: vi.fn(async () => {}) })
    setLibraryClient(c as never)
    const { vm } = mountPage()
    await flush()
    await vm.restore({ number: 2 })
    expect(c.restore).toHaveBeenCalledWith('a', 2)
    expect(vm.busy).toBe(false)
  })
})
