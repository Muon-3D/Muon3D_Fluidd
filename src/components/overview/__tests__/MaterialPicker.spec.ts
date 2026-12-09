import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MaterialPicker from '@/components/overview/MaterialPicker.vue'
import { clearPendingLoadedColour } from '@/services/control/loaded-colour'

const choices = ['PLA', 'PETG', 'ABS', 'ASA', 'TPU', 'PA', 'PC', 'Bamboo blend'].map(name => ({
  name, nozzle: 215, bed: 60, colour: '#E8A53B', presetId: null
}))

function setup (
  pins: string[] | null = null,
  busy = false,
  variables: Record<string, unknown> = { muon_material: 'PLA' },
  panelTarget = 'printer-a',
  printerState = ''
) {
  const general = Vue.observable({ pinnedMaterials: pins })
  const printer = Vue.observable({ save_variables: { variables }, printing: busy, paused: false })
  const target = Vue.observable({ value: panelTarget })
  const send = vi.fn()
  const dispatch = vi.fn((_action, payload) => { general.pinnedMaterials = payload.value })
  const wrapper = shallowMount(MaterialPicker, {
    propsData: { chip: true },
    mocks: {
      $store: {
        state: { printer: { printer }, config: { uiSettings: { general } } },
        getters: { 'spoolman/getActiveSpool': null, 'printer/getPrinterState': printerState },
        dispatch
      }
    },
    computed: {
      klippyReady: () => true,
      materialChoices: () => choices,
      panelTarget: () => target.value,
      printerPrinting: () => printer.printing,
      printerPaused: () => printer.paused
    },
    methods: { sendGcode: send },
    stubs: {
      'frame-icon': true,
      'v-menu': { template: '<div><slot name="activator" :on="{}" :attrs="{}" /><slot /></div>' },
      'v-dialog': { template: '<div><slot /></div>' },
      'add-material-dialog': true,
      'router-link': { template: '<a><slot /></a>' }
    }
  })
  return {
    wrapper,
    general,
    printer,
    target,
    send,
    dispatch,
    cleanup: () => {
      wrapper.destroy()
    }
  }
}

const names = (wrapper: ReturnType<typeof setup>['wrapper']) =>
  wrapper.find('[data-tid="material-shortlist"]').findAll('[role="option"]').wrappers.map(row => row.find('b').text())

describe('material picker (v3 storyboard)', () => {
  afterEach(() => {
    clearPendingLoadedColour()
  })
  it('shows the pinned materials only, in pin order, defaulting to the four every printer has', () => {
    const { wrapper, cleanup } = setup()
    expect(names(wrapper)).toEqual(['PLA', 'PETG', 'ABS', 'TPU'])
    cleanup()
  })

  it('follows pins and their order as Settings › Materials changes them', async () => {
    const { wrapper, general, cleanup } = setup(['TPU', 'Bamboo blend', 'PLA'])
    expect(names(wrapper)).toEqual(['TPU', 'Bamboo blend', 'PLA'])
    general.pinnedMaterials = ['PLA', 'TPU']
    await wrapper.vm.$nextTick()
    expect(names(wrapper)).toEqual(['PLA', 'TPU'])
    cleanup()
  })

  it('never shows more than six', () => {
    const { wrapper, cleanup } = setup(choices.map(c => c.name))
    expect(names(wrapper)).toHaveLength(6)
    cleanup()
  })

  it('has no "See all materials" catalogue, no pin buttons and no temperatures link', () => {
    const { wrapper, cleanup } = setup()
    expect(wrapper.find('[data-tid="material-see-all"]').exists()).toBe(false)
    expect(wrapper.find('[data-tid="material-catalog"]').exists()).toBe(false)
    expect(wrapper.findAll('[aria-label^="Pin "]').length).toBe(0)
    expect(wrapper.text()).not.toContain("Change the materials' temperatures")
    expect(wrapper.find('[data-tid="material-see-materials"]').text()).toBe('See materials ›')
    cleanup()
  })

  it('+ Add opens the shared Add-a-material popup and closes the picker', async () => {
    const { wrapper, cleanup } = setup()
    const vm = wrapper.vm as unknown as { open: boolean, adding: boolean }
    vm.open = true
    await wrapper.find('[data-tid="material-picker-add"]').trigger('click')
    expect(vm.adding).toBe(true)
    expect(vm.open).toBe(false)
    expect(wrapper.findComponent({ name: 'AddMaterialDialog' }).exists()).toBe(true)
    cleanup()
  })

  it('says busy, not printing, while the printer only homes or runs a macro (KAN-9227)', () => {
    const homing = setup(null, false, undefined, undefined, 'busy')
    expect(homing.wrapper.find('.matp__note').text()).toBe('Not while the printer is busy.')
    expect(homing.wrapper.find('[data-tid="material-PETG"]').attributes('disabled')).toBe('disabled')
    homing.cleanup()
    const printing = setup(null, true)
    expect(printing.wrapper.find('.matp__note').text()).toContain('Not while printing')
    printing.cleanup()
  })

  it('choosing sends the material and is refused while printing', async () => {
    const busy = setup(null, true)
    expect(busy.wrapper.find('[data-tid="material-PETG"]').attributes('disabled')).toBe('disabled')
    busy.cleanup()
    const { wrapper, send, cleanup } = setup()
    await wrapper.find('[data-tid="material-PETG"]').trigger('click')
    expect(send.mock.calls.flat().join('\n')).toContain('muon_material')
    cleanup()
  })

  it('moves the selected colour ring immediately on click before save_variables returns, then follows confirmed status', async () => {
    const { wrapper, printer, send, cleanup } = setup(null, false, { muon_material: 'PLA', muon_material_colour: '2f63c6' })
    const blue = wrapper.find('[data-tid="colour-Blue"]')
    const red = wrapper.find('[data-tid="colour-Red"]')
    const green = wrapper.find('[data-tid="colour-Green"]')

    expect(blue.attributes('aria-selected')).toBe('true')
    expect(blue.classes()).toContain('matp__colour--on')
    expect(red.attributes('aria-selected')).toBe('false')

    await red.trigger('click')
    expect(send).toHaveBeenCalledWith('SAVE_VARIABLE VARIABLE=muon_material_colour VALUE=\'"D13438"\'')
    expect(red.attributes('aria-selected')).toBe('true')
    expect(red.classes()).toContain('matp__colour--on')
    expect(blue.attributes('aria-selected')).toBe('false')
    expect(blue.classes()).not.toContain('matp__colour--on')

    // Confirmed status from the printer remains authoritative (no echo back).
    send.mockClear()
    printer.save_variables.variables = { muon_material: 'PLA', muon_material_colour: '3A9F4F' }
    await wrapper.vm.$nextTick()
    expect(green.attributes('aria-selected')).toBe('true')
    expect(red.attributes('aria-selected')).toBe('false')
    expect(send).not.toHaveBeenCalled()
    cleanup()
  })

  it('does not resurrect stale pending colour when confirmed status returns to the original baseline (ABA)', async () => {
    const { wrapper, printer, cleanup } = setup(null, false, { muon_material: 'PLA', muon_material_colour: '2f63c6' })
    const blue = wrapper.find('[data-tid="colour-Blue"]')
    const red = wrapper.find('[data-tid="colour-Red"]')
    const green = wrapper.find('[data-tid="colour-Green"]')

    await red.trigger('click')
    expect(red.attributes('aria-selected')).toBe('true')

    // Another client sets Green, then later sets Blue (the original baseline) again.
    printer.save_variables.variables = { muon_material: 'PLA', muon_material_colour: '3A9F4F' }
    await wrapper.vm.$nextTick()
    expect(green.attributes('aria-selected')).toBe('true')

    printer.save_variables.variables = { muon_material: 'PLA', muon_material_colour: '2F63C6' }
    await wrapper.vm.$nextTick()
    expect(blue.attributes('aria-selected')).toBe('true')
    expect(red.attributes('aria-selected')).toBe('false')
    cleanup()

    // Same invariant when the original baseline was null (no colour recorded).
    const unset = setup(null, false, { muon_material: 'PLA' })
    const unsetRed = unset.wrapper.find('[data-tid="colour-Red"]')
    await unsetRed.trigger('click')
    expect(unsetRed.attributes('aria-selected')).toBe('true')

    unset.printer.save_variables.variables = { muon_material: 'PLA', muon_material_colour: 'D13438' }
    await unset.wrapper.vm.$nextTick()
    expect(unsetRed.attributes('aria-selected')).toBe('true')

    unset.printer.save_variables.variables = { muon_material: 'PLA' }
    await unset.wrapper.vm.$nextTick()
    expect(unsetRed.attributes('aria-selected')).toBe('false')
    unset.cleanup()
  })

  it('isolates pending colour across different printer objects and panel targets', async () => {
    const first = setup(null, false, { muon_material: 'PLA', muon_material_colour: '2F63C6' }, 'printer-a')
    const second = setup(null, false, { muon_material: 'PLA', muon_material_colour: '2F63C6' }, 'printer-a')

    await first.wrapper.find('[data-tid="colour-Red"]').trigger('click')
    expect(first.wrapper.find('[data-tid="colour-Red"]').attributes('aria-selected')).toBe('true')
    // Different printer store object with the same target must not pick up first's pending colour.
    expect(second.wrapper.find('[data-tid="colour-Blue"]').attributes('aria-selected')).toBe('true')
    expect(second.wrapper.find('[data-tid="colour-Red"]').attributes('aria-selected')).toBe('false')

    // Switching panelTarget on the same printer falls back to confirmed colour.
    first.target.value = 'printer-b'
    await first.wrapper.vm.$nextTick()
    expect(first.wrapper.find('[data-tid="colour-Blue"]').attributes('aria-selected')).toBe('true')
    expect(first.wrapper.find('[data-tid="colour-Red"]').attributes('aria-selected')).toBe('false')

    first.cleanup()
    second.cleanup()
  })

  it('reverts to confirmed colour when pending state is cleared', async () => {
    const { wrapper, cleanup } = setup(null, false, { muon_material: 'PLA', muon_material_colour: '2F63C6' })
    const blue = wrapper.find('[data-tid="colour-Blue"]')
    const red = wrapper.find('[data-tid="colour-Red"]')

    await red.trigger('click')
    expect(red.attributes('aria-selected')).toBe('true')

    clearPendingLoadedColour()
    await wrapper.vm.$nextTick()
    expect(blue.attributes('aria-selected')).toBe('true')
    expect(red.attributes('aria-selected')).toBe('false')
    cleanup()
  })

  describe('the printer keeps a muon_filament record (KAN-9484, option b: Jack)', () => {
    const record = { muon_filament: { v: 1, loaded: true, material: 'PETG', colour: '#2F63C6', name: null, source: 'user' } }

    it('the picker stays usable and sends one MUON_SET_FILAMENT with the kept colour, never SAVE_VARIABLE', async () => {
      const { wrapper, send, cleanup } = setup(null, false, record)
      expect(wrapper.find('[data-tid="material-PLA"]').attributes('disabled')).toBeUndefined()
      await wrapper.find('[data-tid="material-PLA"]').trigger('click')
      expect(send).toHaveBeenCalledTimes(1)
      expect(send).toHaveBeenCalledWith('MUON_SET_FILAMENT MATERIAL=PLA COLOUR="#2F63C6" SOURCE=user')
      cleanup()
    })

    it('a colour keeps the material and quotes the colour', async () => {
      const { wrapper, send, cleanup } = setup(null, false, record)
      ;(wrapper.vm as unknown as { setLoadedColour: (c: string) => void }).setLoadedColour('#112233')
      expect(send).toHaveBeenCalledWith('MUON_SET_FILAMENT MATERIAL=PETG COLOUR="#112233" SOURCE=user')
      cleanup()
    })

    it('after an unload (loaded=false) a colour-only change sends nothing and says to pick a material', () => {
      const unloaded = { muon_filament: { v: 1, loaded: false, material: 'PETG', colour: '#2F63C6', name: null, source: 'user' } }
      const { wrapper, send, cleanup } = setup(null, false, unloaded)
      ;(wrapper.vm as unknown as { setLoadedColour: (c: string) => void }).setLoadedColour('#112233')
      expect(send).not.toHaveBeenCalled()
      cleanup()
    })

    it('invalid input sends nothing', () => {
      const { wrapper, send, cleanup } = setup(null, false, record)
      const vm = wrapper.vm as unknown as { setLoadedMaterial: (c: unknown) => void }
      vm.setLoadedMaterial({ ...choices[0], name: 'A'.repeat(17) })
      vm.setLoadedMaterial({ ...choices[0], name: 'PLA"; M104 S300' })
      expect(send).not.toHaveBeenCalled()
      cleanup()
    })

    it('a printer without the record is unchanged: SAVE_VARIABLE', async () => {
      const { wrapper, send, cleanup } = setup(null, false, { muon_material: 'PETG' })
      await wrapper.find('[data-tid="material-PLA"]').trigger('click')
      expect(send).toHaveBeenCalledWith(expect.stringContaining('SAVE_VARIABLE VARIABLE=muon_material'))
      cleanup()
    })

    it('a malformed record does not count as present', () => {
      const { wrapper, cleanup } = setup(null, false, { muon_filament: { v: 1, loaded: true, material: 'PLA; M104' }, muon_material: 'PETG' })
      expect((wrapper.vm as unknown as { hasFilamentRecord: boolean }).hasFilamentRecord).toBe(false)
      cleanup()
    })
  })
})
