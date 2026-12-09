import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import HeaterTile from '../tiles/HeaterTile.vue'
import { resetSocket, sent, tileMount, tileStore } from './fixture'

vi.mock('@/services/printer-pages', async orig => ({ ...(await orig() as object), activeSlug: () => 'boxwood-367a' }))
vi.mock('@/api/socketActions', async () => ({ SocketActions: (await import('./fixture')).socket }))

const mountHeater = (store: ReturnType<typeof tileStore>, kind: 'hotend' | 'bed') => mount(HeaterTile, { ...tileMount(store), propsData: { kind } })
const enter = async (input: any, value: string) => { await input.setValue(value); await input.trigger('keydown', { key: 'Enter' }) }
afterEach(() => resetSocket())

describe('HeaterTile', () => {
  it.each(['hotend', 'bed'] as const)('renders %s with no data as a dash, with nothing to press', kind => {
    const w = mountHeater(tileStore({ empty: true }), kind)
    expect(w.text()).toContain(kind === 'hotend' ? 'Hotend' : 'Bed')
    expect(w.text()).toContain('—')
    expect(w.find('[data-tid="tile-door"]').attributes('disabled')).toBeDefined()
    w.destroy()
  })

  it('shows the live hotend: temperature, target, and how close it is', () => {
    const store = tileStore()
    const w = mountHeater(store, 'hotend')
    expect(w.find('[data-tid="heater-value"]').text()).toContain('214.6°')
    expect((w.find('input[aria-label="Hotend target"]').element as HTMLInputElement).value).toBe('215')
    expect(w.find('[data-tid="tile-state"]').text()).toBe('At temperature')
    w.destroy()
  })

  it('shows the live bed heating', () => {
    const store = tileStore()
    Vue.set(store.getters, 'printer/getHeaters', [{ name: 'extruder', temperature: 214.6, target: 215, power: 0.4, maxTemp: 265 }, { name: 'heater_bed', temperature: 31, target: 60, power: 0.9, maxTemp: 110 }])
    const w = mountHeater(store, 'bed')
    expect(w.find('[data-tid="heater-value"]').text()).toContain('31.0°')
    expect(w.find('[data-tid="tile-state"]').text()).toBe('Heating')
    w.destroy()
  })

  it('opens a popover with the exact target, presets and the Pro depth', async () => {
    const store = tileStore()
    const w = mountHeater(store, 'hotend')
    expect(w.find('[data-tid="tile-popover"]').exists()).toBe(false)
    await w.find('[data-tid="tile-door"]').trigger('click')
    expect(w.find('[data-tid="tile-popover"]').exists()).toBe(true)
    await enter(w.find('input[aria-label="Hotend target"]'), '220')
    expect(sent()).toEqual(['SET_HEATER_TEMPERATURE HEATER=extruder TARGET=220'])
    await w.find('[data-preset="PETG"]').trigger('click')
    expect(sent()[1]).toBe('SET_HEATER_TEMPERATURE HEATER=extruder TARGET=240')
    await w.find('[data-tid="heater-off"]').trigger('click')
    expect(sent()[2]).toBe('SET_HEATER_TEMPERATURE HEATER=extruder TARGET=0')
    expect(w.find('[data-row="pid"]').exists()).toBe(true)
    expect(w.find('[data-row="presets"]').exists()).toBe(true)
    expect(w.find('[data-tid="heater-load"]').exists()).toBe(true)
    expect(w.find('[data-tid="heater-unload"]').exists()).toBe(true)
    w.destroy()
  })

  it('sets the bed from its own popover and links the bed mesh', async () => {
    const w = mountHeater(tileStore(), 'bed')
    await w.find('[data-tid="tile-door"]').trigger('click')
    await w.find('[data-preset="PETG"]').trigger('click')
    expect(sent()).toEqual(['SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET=80'])
    expect(w.find('[data-row="mesh"]').attributes('href')).toBe('/boxwood-367a/tune')
    w.destroy()
  })

  it('gates every control when the printer is not ready', async () => {
    const store = tileStore()
    Vue.set(store.getters, 'printer/getKlippyReady', false)
    const w = mountHeater(store, 'hotend')
    await w.find('[data-tid="tile-door"]').trigger('click')
    expect(w.find('input[aria-label="Hotend target"]').attributes('disabled')).toBeDefined()
    await w.find('[data-preset="PETG"]').trigger('click')
    await w.find('[data-tid="heater-off"]').trigger('click')
    expect(sent()).toEqual([])
    w.destroy()
  })

  it('asks before cooling down while the printer is busy', async () => {
    const store = tileStore({ printing: true })
    const w = mountHeater(store, 'hotend')
    await w.find('[data-tid="tile-door"]').trigger('click')
    ;((w.vm as any).$confirm as ReturnType<typeof vi.fn>).mockResolvedValue(false)
    await w.find('[data-tid="cool-down"]').trigger('click')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(sent()).toEqual([])
    w.destroy()
  })

  it('shows a disconnected bed as a card and does not take a target', async () => {
    const store = tileStore()
    Vue.set(store.state.printer.printer, 'bed_removal_detector', { bedRemoved: true })
    const w = mountHeater(store, 'bed')
    expect(w.text()).toContain('Bed disconnected')
    expect(w.find('[data-tid="tile-door"]').attributes('disabled')).toBeDefined()
    w.destroy()
  })

  it('has no three-dots menu, and lists the options in order with PID and limits last', async () => {
    const store = tileStore()
    const w = mountHeater(store, 'hotend')
    expect(w.find('[data-tid="tile-more"]').exists()).toBe(false)
    await w.find('[data-tid="tile-door"]').trigger('click')
    const labels = w.findAll('.hp .ot__row').wrappers.map(r => r.text().replace(/\s+/g, ' ').trim())
    expect(labels).toEqual(['Cool down', 'Show on graph', 'Load filament', 'Unload filament', 'Edit temperature presets…', 'PID tune and limits…'])
    await w.findAll('.hp .ot__row').wrappers[1].find('input, button, [role="switch"]').trigger('click')
    expect(store.dispatch).toHaveBeenCalledWith('charts/saveSelectedLegends', expect.objectContaining({ extruder: expect.any(Boolean) }))
    w.destroy()
  })

  it('selects the target when the popup opens', async () => {
    const w = mount(HeaterTile, { ...tileMount(tileStore()), propsData: { kind: 'hotend' }, attachTo: document.body })
    await w.find('[data-tid="tile-door"]').trigger('click')
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    const input = w.find('input[aria-label="Hotend target"]').element as HTMLInputElement
    expect(document.activeElement).toBe(input)
    expect(input.selectionStart).toBe(0)
    expect(input.selectionEnd).toBe(input.value.length)
    w.destroy()
  })

  it('has a sparkline at M, where there is room, and none at S', () => {
    const store = tileStore()
    Vue.set(store.getters, 'charts/getChartData', [0, 30, 60].map(s => ({ date: new Date(1_800_000_000_000 + s * 1000), extruder: 200 + s / 10, extruderTarget: 215 })))
    const m = mount(HeaterTile, { ...tileMount(store), propsData: { kind: 'hotend', size: 'M' } })
    expect(m.find('[data-tid="heater-spark"]').attributes('data-state')).toBe('line')
    m.destroy()
    const s = mount(HeaterTile, { ...tileMount(store), propsData: { kind: 'hotend', size: 'S' } })
    expect(s.find('[data-tid="heater-spark"]').exists()).toBe(false)
    s.destroy()
  })

  it('Load sends the load command and closes the popup', async () => {
    const store = tileStore()
    Vue.set(store.getters, 'macros/getMacros', [{ name: 'LOAD_FILAMENT', config: { gcode: '' } }, { name: 'UNLOAD_FILAMENT', config: { gcode: '' } }])
    const w = mountHeater(store, 'hotend')
    await w.find('[data-tid="tile-door"]').trigger('click')
    await w.find('[data-tid="heater-load"]').trigger('click')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(sent().length).toBe(1)
    expect(sent()[0]).toMatch(/LOAD_FILAMENT/)
    expect(w.find('.hp').exists()).toBe(false)
    w.destroy()
  })

  it('Load and Unload are disabled, with a reason, while printing', async () => {
    const w = mountHeater(tileStore({ printing: true }), 'hotend')
    await w.find('[data-tid="tile-door"]').trigger('click')
    for (const tid of ['heater-load', 'heater-unload']) {
      const b = w.find(`[data-tid="${tid}"]`)
      expect(b.attributes('disabled')).toBeDefined()
      expect(b.attributes('title')).toMatch(/Not available now/)
      await b.trigger('click')
    }
    expect(sent()).toEqual([])
    w.destroy()
  })

  it('Escape or a click outside sends no target', async () => {
    const w = mount(HeaterTile, { ...tileMount(tileStore()), propsData: { kind: 'hotend' }, attachTo: document.body })
    await w.find('[data-tid="tile-door"]').trigger('click')
    await w.vm.$nextTick()
    await w.find('section').trigger('keydown', { key: 'Escape' })
    expect(w.find('.hp').exists()).toBe(false)
    await w.find('[data-tid="tile-door"]').trigger('click')
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    await w.vm.$nextTick()
    expect(sent().filter(c => c.startsWith('SET_HEATER_TEMPERATURE'))).toEqual([])
    w.destroy()
  })

  describe('target focus on open (cos Q19)', () => {
    const withPointer = (coarse: boolean) => { window.matchMedia = ((q: string) => ({ matches: coarse && q.includes('coarse'), media: q, addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {} })) as any }
    const open = async (coarse: boolean) => {
      withPointer(coarse)
      const w = mount(HeaterTile, { ...tileMount(tileStore()), propsData: { kind: 'hotend' }, attachTo: document.body })
      await w.find('[data-tid="tile-door"]').trigger('click')
      await w.vm.$nextTick(); await w.vm.$nextTick()
      return w
    }
    it('touch: highlighted but not focused', async () => {
      const w = await open(true)
      const input = w.find('input[aria-label="Hotend target"]').element
      expect(document.activeElement).not.toBe(input)
      expect(w.classes()).toContain('ht--hl')
      w.destroy()
    })
    it('desktop: focused and selected', async () => {
      const w = await open(false)
      expect(document.activeElement).toBe(w.find('input[aria-label="Hotend target"]').element)
      expect(w.classes()).not.toContain('ht--hl')
      w.destroy()
    })
  })

  describe('one section: current -> [target box], coloured while heating or cooling (KAN-9460)', () => {
    const at = (temperature: number, target: number) => {
      const store = tileStore()
      Vue.set(store.getters, 'printer/getHeaters', [{ name: 'extruder', temperature, target, power: 0.4, maxTemp: 265 }, { name: 'heater_bed', temperature: 30, target: 0, power: 0, maxTemp: 110 }])
      return mountHeater(store, 'hotend')
    }
    it.each([
      ['off', 30, 0, ''],
      ['heating', 100, 215, 'ht--heating'],
      ['cooling', 215, 100, 'ht--cooling'],
      ['at target', 215, 215, ''],
      ['just inside the deadband below', 213.1, 215, ''],
      ['just inside the deadband above', 216.9, 215, ''],
      ['just outside the deadband below', 212.9, 215, 'ht--heating'],
      ['just outside the deadband above', 217.1, 215, 'ht--cooling']
    ])('%s', (_name, now, target, cls) => {
      const w = at(now, target)
      expect(w.classes().filter(c => /^ht--(heating|cooling)$/.test(c))).toEqual(cls ? [cls] : [])
      w.destroy()
    })

    it('puts the target box in the tile next to the reading, and the popup has no readout of its own', async () => {
      const w = at(100, 215)
      expect(w.find('.ht__row [data-tid="heater-value"]').exists()).toBe(true)
      expect(w.find('.ht__row [data-tid="heater-arrow"]').exists()).toBe(true)
      expect(w.find('.ht__row input[aria-label="Hotend target"]').exists()).toBe(true)
      await w.find('[data-tid="tile-door"]').trigger('click')
      expect(w.find('.hp input[aria-label="Hotend target"]').exists()).toBe(false)
      expect(w.find('.hp .hp__now').exists()).toBe(false)
      expect(w.findAll('.hp .hp__card').length).toBe(1)
      w.destroy()
    })

    it('a press on the tile body focuses the target box; a press on a button does not steal it', async () => {
      const w = mount(HeaterTile, { ...tileMount(tileStore()), propsData: { kind: 'hotend' }, attachTo: document.body })
      await w.find('[data-tid="heater-body"]').trigger('click')
      await w.vm.$nextTick(); await w.vm.$nextTick()
      expect(document.activeElement).toBe(w.find('input[aria-label="Hotend target"]').element)
      w.destroy()
    })

    it('typing a target in the tile sends it; a disconnected heater shows no box', async () => {
      const w = at(100, 215)
      await enter(w.find('input[aria-label="Hotend target"]'), '230')
      expect(sent()).toEqual(['SET_HEATER_TEMPERATURE HEATER=extruder TARGET=230'])
      w.destroy()
      const store = tileStore()
      Vue.set(store.state.printer.printer, 'bed_removal_detector', { bedRemoved: true })
      const bed = mountHeater(store, 'bed')
      expect(bed.find('input').exists()).toBe(false)
      bed.destroy()
    })
  })

  describe('off but hot, and no reading (KAN-9460 follow-up, KAN-9475)', () => {
    const at = (temperature: number, target: number) => {
      const store = tileStore()
      Vue.set(store.getters, 'printer/getHeaters', [{ name: 'extruder', temperature, target, power: 0, maxTemp: 265 }, { name: 'heater_bed', temperature: 30, target: 0, power: 0, maxTemp: 110 }])
      return mountHeater(store, 'hotend')
    }
    it('off at 51 °C shows blue Cooling', () => {
      const w = at(51, 0)
      expect(w.classes()).toContain('ht--cooling')
      expect(w.find('[data-tid="tile-state"]').text()).toBe('Cooling')
      w.destroy()
    })
    it.each([50, 49])('off at %s °C shows Off, uncoloured', t => {
      const w = at(t, 0)
      expect(w.classes().some(c => /^ht--(heating|cooling)$/.test(c))).toBe(false)
      expect(w.find('[data-tid="tile-state"]').text()).toBe('Off')
      w.destroy()
    })
    it('holds Cooling down to 48 on the way down, then Off', async () => {
      const store = tileStore()
      const heaters = [{ name: 'extruder', temperature: 52, target: 0, power: 0, maxTemp: 265 }]
      Vue.set(store.getters, 'printer/getHeaters', heaters)
      const w = mountHeater(store, 'hotend')
      expect(w.classes()).toContain('ht--cooling')
      for (const [t, cooling] of [[49, true], [48.5, true], [48, false]] as const) {
        heaters[0].temperature = t
        Vue.set(store.getters, 'printer/getHeaters', [{ ...heaters[0] }])
        await w.vm.$nextTick()
        expect(w.classes().includes('ht--cooling')).toBe(cooling)
      }
      w.destroy()
    })
    it.each([215, 0])('a NaN reading (target %s) shows a dash, no colour and a neutral label', t => {
      const w = at(NaN, t)
      expect(w.find('[data-tid="heater-value"]').text()).toBe('—')
      expect(w.classes().some(c => /^ht--(heating|cooling)$/.test(c))).toBe(false)
      expect(w.find('[data-tid="tile-state"]').text()).toBe('No reading')
      w.destroy()
    })
  })
})
