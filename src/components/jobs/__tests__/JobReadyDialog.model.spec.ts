import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { EventBus } from '@/eventBus'
import { dropHeldModels, heldModels, heldPreparation } from '@/services/slicer-bridge/handover'
import { noteSlicerFeatures, resetSlicerFeatures } from '@/services/slicer-bridge/features'
import FilamentChoice from '../FilamentChoice.vue'
import JobReadyDialog from '../JobReadyDialog.vue'

const { computed, methods } = (JobReadyDialog as any).options
const material = (name: string) => ({ name, nozzle: 215, bed: 60, colour: '#e8a53b', presetId: null })
const MATERIALS = [material('PLA'), material('PETG'), material('TPU')]

/** The dialog's own getters and methods over what the mixins would say of the printer. */
function dialog (printer: { loaded?: boolean, name?: string | null, printing?: string, source?: string } = {}) {
  const name = printer.name ?? null
  const vm: any = {
    models: [],
    chosen: null,
    modelFiles: [],
    slicePath: '/walnut/slice',
    materialChoices: MATERIALS,
    loadedMaterial: name ? MATERIALS.find(m => m.name === name) ?? material(name) : null,
    loadedFilament: { loaded: printer.loaded ?? !!name, name },
    printingWith: printer.printing ? { name: printer.printing, colour: null } : null,
    $store: { state: { printer: { printer: { save_variables: { variables: printer.source ? { muon_filament: { v: 1, loaded: true, material: name, colour: null, name: null, source: printer.source } } : {} } } } } },
    $router: { push: vi.fn(async () => {}) },
    close: vi.fn()
  }
  for (const key of ['loadedName', 'feedingName', 'filament', 'filamentChoices', 'hostedSlicer', 'sliceable', 'unsliceable']) {
    Object.defineProperty(vm, key, { get: () => computed[key].get.call(vm) })
  }
  return Object.assign(vm, { showModels: methods.showModels, openInSlice: methods.openInSlice, askSlicer: vi.fn() })
}
const stl = (name = 'bracket.stl') => new File(['solid'], name)

afterEach(() => {
  dropHeldModels()
  resetSlicerFeatures()
  vi.restoreAllMocks()
})

describe('a model dropped or picked (KAN-12617)', () => {
  it('starts on the filament that is loaded', () => {
    const vm = dialog({ name: 'PETG' })
    vm.showModels([stl()])
    expect([vm.filament, vm.loadedName]).toEqual(['PETG', 'PETG'])
  })

  it('follows what the printer says is loaded, which may come after the drop, until a filament is chosen', () => {
    const vm = dialog()
    vm.showModels([stl()])
    expect(vm.filament).toBeNull()
    vm.loadedFilament = { loaded: true, name: 'PLA' }
    expect(vm.filament).toBe('PLA')
    vm.chosen = 'TPU'
    vm.loadedFilament = { loaded: true, name: 'PETG' }
    expect(vm.filament).toBe('TPU')
    // The next model starts on what is loaded again.
    vm.showModels([stl()])
    expect(vm.filament).toBe('PETG')
  })

  it('starts on a filament picked in the slicer, and does not call it loaded', () => {
    const vm = dialog({ name: 'PETG', source: 'file' })
    vm.showModels([stl()])
    expect([vm.filament, vm.loadedName]).toEqual(['PETG', null])
    expect(dialog({ name: 'PETG', source: 'user' }).loadedName).toBe('PETG')
  })

  it('offers what is loaded even when it is none of Control\'s materials', () => {
    const vm = dialog({ name: 'PLA+' })
    vm.showModels([stl()])
    expect(vm.filament).toBe('PLA+')
    expect(vm.filamentChoices.map((c: any) => c.name)).toEqual(['PLA+', 'PLA', 'PETG', 'TPU'])
  })

  it('starts on what the print under way is feeding when nobody has said what is loaded', () => {
    const vm = dialog({ printing: 'petg' })
    vm.showModels([stl()])
    expect([vm.filament, vm.loadedName]).toEqual(['PETG', null])
  })

  it('guesses nothing on an empty printer: Auto slice waits for a choice, and Open Slice does not', () => {
    const vm = dialog({ loaded: false, name: 'PLA' })
    vm.showModels([stl()])
    expect(vm.filament).toBeNull()
    vm.openInSlice(true)
    expect(vm.$router.push).not.toHaveBeenCalled()
    vm.openInSlice(false)
    expect(vm.$router.push).toHaveBeenCalledWith('/walnut/slice')
    expect(heldPreparation()).toBeNull()
  })

  it('Auto slice hands over the models the slicer opens, with the filament chosen; Open Slice the same without Auto', () => {
    const vm = dialog({ name: 'PLA' })
    vm.showModels([stl(), stl('case.step')])
    vm.chosen = 'PETG'
    vm.openInSlice(true)
    expect(heldModels().map(f => f.name)).toEqual(['bracket.stl'])
    expect(heldPreparation()).toEqual({ filament: 'PETG', auto: true })
    vm.showModels([stl()])
    vm.openInSlice(false)
    expect(heldPreparation()).toEqual({ filament: 'PLA', auto: false })
  })

  it('stays, and says why, when there are too many to hand over', () => {
    const said = vi.spyOn(EventBus, '$emit').mockImplementation(() => {})
    const vm = dialog({ name: 'PLA' })
    vm.showModels(Array.from({ length: 17 }, () => stl()))
    vm.openInSlice(true)
    expect(vm.$router.push).not.toHaveBeenCalled()
    expect(said.mock.calls[0][0]).toMatch(/at most 16 models/)
  })

  it('offers Auto slice only once the slicer has said it can', () => {
    const canAuto = () => computed.canAuto.get.call({})
    expect(canAuto()).toBe(false)
    noteSlicerFeatures(['ui.look', 'models.open'])
    expect(canAuto()).toBe(false)
    noteSlicerFeatures(['models.open', 'models.prepare'])
    expect(canAuto()).toBe(true)
  })

  it('points to the hosted slicer, told the filament, where the printer has no Slice', () => {
    const vm = dialog({ name: 'PETG' })
    vm.showModels([stl()])
    expect(vm.hostedSlicer).toBe('https://slicer.muon3d.com/?filament=PETG&auto=1')
    vm.loadedFilament = { loaded: false, name: null }
    expect(vm.hostedSlicer).toBe('https://slicer.muon3d.com/')
  })
})

describe('FilamentChoice', () => {
  it('is one group of radios, with the loaded one said in words, and gives the name chosen', async () => {
    const wrapper = mount(FilamentChoice, { propsData: { choices: MATERIALS, value: 'PLA', loaded: 'PLA' } })
    const radios = wrapper.findAll('input[type="radio"]')
    expect(wrapper.find('legend').text()).toBe('Filament')
    expect(new Set(radios.wrappers.map(r => r.attributes('name'))).size).toBe(1)
    expect((radios.at(0).element as HTMLInputElement).checked).toBe(true)
    expect(wrapper.find('[data-tid="filament-PLA"]').text()).toMatch(/PLA\s+loaded/)
    expect(wrapper.find('[data-tid="filament-PETG"]').text()).toBe('PETG')
    await radios.at(1).setChecked()
    expect(wrapper.emitted('input')).toEqual([['PETG']])
  })
})
