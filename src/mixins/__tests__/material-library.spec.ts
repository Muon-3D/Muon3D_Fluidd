import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

const lib = vi.hoisted(() => ({ load: vi.fn() }))
vi.mock('@/services/materials/library', async (original) => {
  const actual = await original() as Record<string, unknown>
  return { ...actual, materialLibrary: { load: lib.load } }
})

// eslint-disable-next-line import/first
import MaterialLibraryMixin from '../material-library'
// eslint-disable-next-line import/first
import { EventBus } from '@/eventBus'

function setup (over: { presets?: unknown[], pins?: string[], heaters?: unknown[], confirm?: boolean } = {}) {
  const Probe = Vue.extend({ mixins: [MaterialLibraryMixin], render: h => h('div') })
  const store = {
    state: { config: { uiSettings: { general: { pinnedMaterials: over.pins ?? [] } } } },
    getters: {
      'config/getTempPresets': over.presets ?? [],
      'config/getDisplayName': 'Boxwood (M1)',
      'printer/getHeaters': over.heaters ?? [{ name: 'extruder' }, { name: 'heater_bed' }]
    },
    dispatch: vi.fn().mockResolvedValue(undefined)
  }
  const confirm = vi.fn().mockResolvedValue(over.confirm ?? true)
  const w = mount(Probe, { mocks: { $store: store, $confirm: confirm } })
  return { w, vm: w.vm as any, store, confirm }
}

const entry = (over: Record<string, unknown> = {}) => ({
  id: 'lib-1',
  name: 'Sunny PLA',
  material: 'PLA',
  nozzle: 215,
  bed: 60,
  abrasive: false,
  colour: '#f80',
  ...over
} as never)

afterEach(() => { lib.load.mockClear(); vi.restoreAllMocks() })

describe('MaterialLibraryMixin.loadLibrary', () => {
  it('goes loading -> ready with the entries', async () => {
    lib.load.mockResolvedValueOnce([entry()])
    const { vm, w } = setup()
    const pending = vm.loadLibrary()
    expect(vm.libraryState).toBe('loading')
    await pending
    expect(vm.libraryState).toBe('ready')
    expect(vm.libraryEntries).toHaveLength(1)
    w.destroy()
  })

  it('goes offline when the library cannot be read', async () => {
    lib.load.mockRejectedValueOnce(new Error('no network'))
    const { vm, w } = setup()
    await vm.loadLibrary()
    expect(vm.libraryState).toBe('offline')
    w.destroy()
  })
})

describe('MaterialLibraryMixin pins', () => {
  it('reads the pinned names and whether the list is full', () => {
    const { vm, w } = setup({ pins: ['PLA', 'PETG'] })
    expect(vm.pins).toEqual(['PLA', 'PETG'])
    expect(vm.pinsFull).toBe(false)
    expect(vm.presetPinned('pla')).toBe(true)
    w.destroy()
    const full = setup({ pins: ['A', 'B', 'C', 'D', 'E', 'F'] })
    expect(full.vm.pinsFull).toBe(true)
    full.w.destroy()
  })

  it('pins and unpins through the settings save', () => {
    const { vm, store, w } = setup({ pins: ['PLA'] })
    vm.togglePresetPin('PETG')
    expect(store.dispatch).toHaveBeenCalledWith('config/saveByPath', expect.objectContaining({ path: 'uiSettings.general.pinnedMaterials', value: expect.arrayContaining(['PLA', 'PETG']) }))
    w.destroy()
  })
})

describe('MaterialLibraryMixin adding entries', () => {
  it('adds a library entry as a preset and announces it', async () => {
    const emit = vi.spyOn(EventBus, '$emit')
    const { vm, store, w } = setup()
    expect(await vm.addEntry(entry())).toBe(true)
    expect(store.dispatch).toHaveBeenCalledWith('config/updatePreset', expect.objectContaining({ name: expect.any(String) }))
    expect(emit).toHaveBeenCalled()
    w.destroy()
  })

  it('does not add an entry already on the printer', async () => {
    const { vm, store, w } = setup({ presets: [{ name: 'Sunny PLA', libraryId: 'lib-1' }] })
    expect(vm.onPrinter(entry())).toBeTruthy()
    expect(await vm.addEntry(entry())).toBe(false)
    expect(store.dispatch).not.toHaveBeenCalledWith('config/updatePreset', expect.anything())
    w.destroy()
  })

  it('asks first for a carbon-filled entry and honours a no', async () => {
    const no = setup({ confirm: false })
    expect(await no.vm.confirmAbrasive(entry({ abrasive: true }))).toBe(false)
    expect(await no.vm.addEntry(entry({ abrasive: true }))).toBe(false)
    no.w.destroy()
    const plain = setup()
    expect(await plain.vm.confirmAbrasive(entry())).toBe(true)
    expect(plain.confirm).not.toHaveBeenCalled()
    plain.w.destroy()
  })

  it('keeps a pin across a rename, and drops it on delete', async () => {
    const { vm, store, w } = setup({ pins: ['PLA'] })
    await vm.savePreset({ name: 'PLA+', bed: 60, ext: 215 } as never, 'PLA')
    expect(store.dispatch).toHaveBeenCalledWith('config/saveByPath', expect.objectContaining({ value: ['PLA+'] }))
    store.dispatch.mockClear()
    await vm.deletePreset({ name: 'PLA+' } as never)
    expect(store.dispatch).toHaveBeenCalledWith('config/removePreset', { name: 'PLA+' })
    w.destroy()
  })
})
