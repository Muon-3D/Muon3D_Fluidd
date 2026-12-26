import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import MacrosMixin, { QUICK_COMMANDS_MAX } from '../macros'

function host (over: { settings?: Record<string, unknown>, config?: Record<string, unknown>, stored?: unknown[], console_?: unknown[], history?: string[], quick?: unknown, printState?: string } = {}) {
  const Probe = Vue.extend({ mixins: [MacrosMixin as never], render: h => h('i') })
  const store = {
    state: {
      printer: { printer: { configfile: { settings: over.settings ?? {}, config: over.config ?? {} }, print_stats: { state: over.printState ?? 'standby' } } },
      console: { console: over.console_ ?? [], commandHistory: over.history ?? [] },
      config: { uiSettings: { general: { quickCommands: over.quick } } }
    },
    getters: { 'macros/getMacros': over.stored ?? [] },
    dispatch: vi.fn()
  }
  const w = shallowMount(Probe, { mocks: { $store: store } })
  return { vm: w.vm as never as Record<string, any>, store, w }
}

const macro = (name: string, gcode = '', extra: Record<string, unknown> = {}) => ({ [`gcode_macro ${name}`]: { gcode, ...extra } })

describe('MacrosMixin.arrangedMacros', () => {
  it('lists published macros, hides private and Settings-hidden ones, and applies the stored group', () => {
    const { vm, w } = host({
      settings: { ...macro('PARK', 'G1 X0'), ...macro('_SECRET', 'G1 X0'), ...macro('HIDDEN', 'G1 X0'), ...macro('LOAD', 'G1 E10') },
      stored: [
        { name: 'HIDDEN', visible: false },
        { name: 'LOAD', visible: true, category: { name: 'Filament' }, color: '#abc', disabledWhilePrinting: true }
      ]
    })
    const names = vm.arrangedMacros.map((m: any) => m.name)
    expect(names).toContain('PARK')
    expect(names).not.toContain('_SECRET')
    expect(names).not.toContain('HIDDEN')
    const load = vm.arrangedMacros.find((m: any) => m.name === 'LOAD')
    expect(load).toMatchObject({ userGroup: 'Filament', disabledWhilePrinting: true, color: '#abc' })
    w.destroy()
  })

  it('is empty with no configfile settings', () => {
    const { vm, w } = host()
    expect(vm.arrangedMacros).toEqual([])
    w.destroy()
  })
})

describe('MacrosMixin offering and grouping', () => {
  it('offers every macro while idle and hides plain moves while printing', () => {
    const settings = { ...macro('PARK', 'G28\nG1 X0 Y0'), ...macro('WIPE_NOZZLE', 'G1 X10') }
    const idle = host({ settings })
    expect(idle.vm.offeredMacros.length).toBe(idle.vm.arrangedMacros.length)
    idle.w.destroy()
    const printing = host({ settings, printState: 'printing' })
    expect(printing.vm.printingNow).toBe(true)
    expect(printing.vm.offeredMacros.some((m: any) => m.group === 'moving')).toBe(false)
    printing.w.destroy()
  })

  it('groups user groups first, then the built-in groups, each sorted best first', () => {
    const { vm, w } = host({
      settings: { ...macro('PARK', 'G1 X0'), ...macro('LOAD', 'G1 E10'), ...macro('HEAT_SOAK', 'M104 S200') },
      stored: [{ name: 'LOAD', visible: true, category: { name: 'Filament' } }]
    })
    const groups = vm.macroGroups
    expect(groups[0].label).toBe('Filament')
    expect(groups[0].macros.map((m: any) => m.name)).toEqual(['LOAD'])
    expect(groups.some((g: any) => g.macros.length > 0)).toBe(true)
    w.destroy()
  })

  it('labels a known group and falls back to the id for an unknown one', () => {
    const { vm, w } = host()
    expect(typeof vm.macroGroupLabel('moving')).toBe('string')
    expect(vm.macroGroupLabel('no-such-group')).toBe('no-such-group')
    w.destroy()
  })
})

describe('MacrosMixin quick commands', () => {
  it('shows the automatic pick at the largest size, capped at the maximum', () => {
    const { vm, w } = host({ settings: { ...macro('PARK', 'G1 X0'), ...macro('LOAD', 'G1 E10') } })
    expect(QUICK_COMMANDS_MAX).toBe(11)
    expect(vm.autoQuickCommandNames.length).toBeGreaterThan(0)
    expect(vm.autoQuickCommandNames.length).toBeLessThanOrEqual(QUICK_COMMANDS_MAX)
    w.destroy()
  })

  it('saves a pick in the printer settings, in order', () => {
    const { vm, store, w } = host({ settings: { ...macro('PARK', 'G1 X0') } })
    vm.setQuickCommand('PARK', true)
    expect(store.dispatch).toHaveBeenCalledWith('config/saveByPath', expect.objectContaining({ path: 'uiSettings.general.quickCommands', server: true }))
    w.destroy()
  })

  it('topMacroList never returns more than asked for', () => {
    const { vm, w } = host({ settings: { ...macro('PARK', 'G1 X0'), ...macro('LOAD', 'G1 E10'), ...macro('HEAT', 'M104') } })
    expect(vm.topMacroList(2).length).toBeLessThanOrEqual(2)
    expect(vm.topMacroList(0)).toHaveLength(0)
    w.destroy()
  })
})
