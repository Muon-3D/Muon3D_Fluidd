import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import { Component, Mixins } from 'vue-property-decorator'
import { DEFAULT_LIGHT, type LightPreset, type LightState } from '@/services/control/lights'
import { lightsStore } from '@/services/control/lights-store'
import LightsMixin from '../lights-mixin'

// The Control mixin is replaced by a stub holding the three things
// LightsMixin reads from it; made observable so its computed values (and the
// commandTarget watcher) react when a test changes them.
const control = vi.hoisted(() => ({ ready: true, printing: false, paused: false, target: 'printer-a' }))
vi.mock('@/mixins/control', async () => {
  const VueActual = (await vi.importActual('vue')).default as any
  VueActual.observable(control)
  const ControlStub = VueActual.extend({
    computed: {
      controlReady: () => control.ready,
      printerPrinting: () => control.printing,
      printerPaused: () => control.paused,
      commandTarget: () => control.target
    }
  })
  return { default: ControlStub }
})

// The lights store singleton is replaced by a recording fake: what the mixin
// asks it, and what it hands back, are each test's to set.
const fake = vi.hoisted(() => {
  const effects = [
    { id: 'solid', label: 'Solid', blurb: '', colours: 1, speed: false },
    { id: 'gradient', label: 'Gradient', blurb: '', colours: 2, speed: false },
    { id: 'rainbow', label: 'Rainbow', blurb: '', colours: 0, speed: true },
    { id: 'breathe', label: 'Breathe', blurb: '', colours: 1, speed: true }
  ]
  const caps = { zones: false, maxColours: 2, effects, frames: false, speedMin: 5, writesPerSecond: 3, saturation: false }
  return {
    caps,
    currentLight: null as LightState | null,
    presets: [] as LightPreset[],
    capsFor: vi.fn(() => caps),
    current: vi.fn(() => fake.currentLight),
    matchingResult: null as string | null,
    matching: vi.fn(() => fake.matchingResult),
    set: vi.fn(),
    setOn: vi.fn(),
    applyPreset: vi.fn(),
    observe: vi.fn(),
    reset: vi.fn(),
    ensureLibrary: vi.fn()
  }
})
vi.mock('@/services/control/lights-store', () => ({ lightsStore: fake }))

// Reactive, so computeds that read the fake's answers re-read them when a test changes one.
Vue.observable(fake)

@Component({ template: '<div />' })
class Host extends Mixins(LightsMixin) {}

const preset = (over: Partial<LightPreset> = {}): LightPreset => ({
  id: 'p1', name: 'Mine', effect: 'gradient', colors: ['#ff0000'], ...over
})

const lit = (over: Partial<LightState> = {}): LightState => ({
  on: true, effect: 'gradient', colors: ['#ff0000', '#0000ff'], brightness: 80, speed: 55, ...over
})

describe('LightsMixin', () => {
  const mounted: Array<{ destroy: () => void }> = []

  const mountHost = (printer: Record<string, any> = { 'gcode_macro LED_MODE': { mode: 'gradient' } }) => {
    const objects = Vue.observable(printer)
    const wrapper = mount(Host as any, {
      mocks: { $store: { state: { printer: { printer: objects } } } }
    })
    mounted.push(wrapper)
    return { vm: wrapper.vm as any, printer: objects, wrapper }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    control.ready = true
    control.printing = false
    control.paused = false
    control.target = 'printer-a'
    fake.currentLight = lit()
    fake.presets = [preset(), preset({ id: 'p2', name: 'Next', effect: 'solid', colors: ['#00ff00'] })]
    fake.matchingResult = null
  })

  afterEach(() => {
    while (mounted.length) mounted.pop()?.destroy()
  })

  it('exposes the store, the printer objects and the LED_MODE report verbatim', () => {
    const { vm, printer } = mountHost()
    expect(vm.lights).toBe(lightsStore)
    expect(vm.printerObjects).toBe(printer)
    expect(vm.ledReport).toBe(printer['gcode_macro LED_MODE'])
  })

  it('reads caps and the current light through the store for this printer', () => {
    const { vm, printer } = mountHost()
    expect(vm.caps).toBe(fake.caps)
    expect(fake.capsFor).toHaveBeenCalledWith(printer)
    expect(vm.light).toEqual(lit())
    expect(fake.current).toHaveBeenCalledWith(printer)
    expect(vm.shown).toEqual(lit())
    expect(vm.known).toBe(true)
  })

  it('with no light reported it shows the defaults and knows nothing', () => {
    fake.currentLight = null
    const { vm } = mountHost()
    expect(vm.light).toBeNull()
    expect(vm.shown).toEqual(DEFAULT_LIGHT)
    expect(vm.known).toBe(false)
    expect(vm.lightName).toBe('')
  })

  it('effect comes from the caps, falling back to the first offered effect', () => {
    fake.currentLight = lit({ effect: 'comet' as LightState['effect'] })
    const { vm } = mountHost()
    expect(vm.effect.id).toBe('solid')
  })

  it('usedColours is however many colours the effect takes', () => {
    const cases: Array<[LightState['effect'], string[]]> = [
      ['solid', ['#ff0000']],
      ['gradient', ['#ff0000', '#0000ff']],
      ['rainbow', []],
      ['breathe', ['#ff0000']]
    ]
    for (const [effect, colours] of cases) {
      fake.currentLight = lit({ effect })
      const { vm, wrapper } = mountHost()
      expect(vm.usedColours).toEqual(colours)
      wrapper.destroy()
    }
  })

  it('canSet needs both readiness and a known light', () => {
    const { vm } = mountHost()
    expect(vm.canSet).toBe(true)
    control.ready = false
    expect(vm.canSet).toBe(false)
  })

  it('canSet is false with no known light even when ready', () => {
    fake.currentLight = null
    const { vm } = mountHost()
    expect(vm.canSet).toBe(false)
  })

  it('busyPrinting is printing or paused', () => {
    const { vm } = mountHost()
    expect(vm.busyPrinting).toBe(false)
    control.printing = true
    expect(vm.busyPrinting).toBe(true)
    control.printing = false
    control.paused = true
    expect(vm.busyPrinting).toBe(true)
  })

  it('lightName is Off when off, the preset name when matched, else the effect label', () => {
    const { vm } = mountHost()
    fake.matchingResult = 'p1'
    expect(vm.lightName).toBe('Mine')

    fake.matchingResult = null
    expect(vm.lightName).toBe('Gradient')

    fake.currentLight = lit({ on: false })
    expect(vm.lightName).toBe('Off')
  })

  it('presetId is what the store matches the current light to', () => {
    const { vm } = mountHost()
    fake.matchingResult = 'p2'
    expect(vm.presetId).toBe('p2')
    expect(fake.matching).toHaveBeenCalledWith(lit())
  })

  it('change, toggleOn and pick go through the store for this printer when they may', () => {
    const { vm, printer } = mountHost()

    vm.change({ brightness: 40 })
    expect(fake.set).toHaveBeenCalledWith(printer, { brightness: 40 })

    vm.toggleOn()
    expect(fake.setOn).toHaveBeenCalledWith(printer, false)

    fake.currentLight = lit({ on: false })
    vm.toggleOn()
    expect(fake.setOn).toHaveBeenLastCalledWith(printer, true)

    vm.pick(fake.presets[1])
    expect(fake.applyPreset).toHaveBeenCalledWith(printer, fake.presets[1])
  })

  it('none of change, toggleOn or pick reach the store when they may not', () => {
    control.ready = false
    const { vm } = mountHost()
    vm.change({ brightness: 40 })
    vm.toggleOn()
    vm.pick(fake.presets[0])
    expect(fake.set).not.toHaveBeenCalled()
    expect(fake.setOn).not.toHaveBeenCalled()
    expect(fake.applyPreset).not.toHaveBeenCalled()
  })

  it('and none of them reach the store on a printer with no known light', () => {
    fake.currentLight = null
    const { vm } = mountHost()
    vm.change({ brightness: 40 })
    vm.toggleOn()
    vm.pick(fake.presets[0])
    expect(fake.set).not.toHaveBeenCalled()
    expect(fake.setOn).not.toHaveBeenCalled()
    expect(fake.applyPreset).not.toHaveBeenCalled()
  })

  it('nextPreset picks the one after the matched preset, wrapping at the end', () => {
    const { vm, printer } = mountHost()

    fake.matchingResult = 'p1'
    vm.nextPreset()
    expect(fake.applyPreset).toHaveBeenLastCalledWith(printer, fake.presets[1])

    fake.matchingResult = 'p2'
    vm.nextPreset()
    expect(fake.applyPreset).toHaveBeenLastCalledWith(printer, fake.presets[0])
  })

  it('nextPreset with nothing matched picks the first preset', () => {
    const { vm, printer } = mountHost()
    fake.matchingResult = null
    vm.nextPreset()
    expect(fake.applyPreset).toHaveBeenCalledWith(printer, fake.presets[0])
  })

  it('nextPreset does nothing with no presets, or when it may not set', () => {
    const { vm } = mountHost()
    fake.presets = []
    vm.nextPreset()
    expect(fake.applyPreset).not.toHaveBeenCalled()

    fake.presets = [preset()]
    control.ready = false
    vm.nextPreset()
    expect(fake.applyPreset).not.toHaveBeenCalled()
  })

  it('created ensures the library, and the immediate LED report watcher observes at once', () => {
    const { printer } = mountHost()
    expect(fake.ensureLibrary).toHaveBeenCalledTimes(1)
    expect(fake.observe).toHaveBeenCalledWith(printer)
  })

  it('a change in the LED report is observed again', async () => {
    const { printer } = mountHost()
    fake.observe.mockClear()
    printer['gcode_macro LED_MODE'].mode = 'solid'
    await Vue.nextTick()
    expect(fake.observe).toHaveBeenCalledTimes(1)
    expect(fake.observe).toHaveBeenCalledWith(printer)
  })

  it('changing printer resets the store and ensures the library again', async () => {
    mountHost()
    fake.reset.mockClear()
    fake.ensureLibrary.mockClear()
    control.target = 'printer-b'
    await Vue.nextTick()
    expect(fake.reset).toHaveBeenCalledTimes(1)
    expect(fake.ensureLibrary).toHaveBeenCalledTimes(1)
  })
})
