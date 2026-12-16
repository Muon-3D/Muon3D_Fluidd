import Vue from 'vue'
import { shallowMount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ToolheadMixin from '../toolhead'

function host (getters: Record<string, unknown>) {
  const Probe = Vue.extend({ mixins: [ToolheadMixin as never], render: h => h('i') })
  return shallowMount(Probe, { mocks: { $store: { getters } } }).vm as never as Record<string, any>
}

const extruder = (over: Record<string, unknown> = {}) => ({
  name: 'extruder',
  temperature: 215,
  min_extrude_temp: 170,
  can_extrude: true,
  config: { filament_diameter: 1.75, nozzle_diameter: 0.4, max_extrude_only_velocity: 20, max_extrude_only_distance: 50 },
  ...over
})

describe('ToolheadMixin extruder answers', () => {
  it('passes the store answers through', () => {
    const vm = host({ 'printer/getHasExtruder': true, 'printer/getHasMultipleExtruders': false, 'printer/getActiveExtruder': extruder() })
    expect(vm.hasExtruder).toBe(true)
    expect(vm.hasMultipleExtruders).toBe(false)
    expect(vm.activeExtruder.name).toBe('extruder')
  })

  it('reads the active extruder\'s configured sizes and defaults when unconfigured', () => {
    const vm = host({ 'printer/getActiveExtruder': extruder({ config: { filament_diameter: 2.85, nozzle_diameter: 0.6, max_extrude_only_velocity: 25, max_extrude_only_distance: 80 } }) })
    expect([vm.filamentDiameter, vm.nozzleDiameter, vm.maxExtrudeSpeed, vm.maxExtrudeLength]).toEqual([2.85, 0.6, 25, 80])
    const bare = host({ 'printer/getActiveExtruder': extruder({ config: {} }) })
    expect([bare.filamentDiameter, bare.nozzleDiameter, bare.maxExtrudeSpeed, bare.maxExtrudeLength]).toEqual([1.75, 0.4, 500, 50])
  })

  it('extruderReady trusts can_extrude when the printer reports it', () => {
    expect(host({ 'printer/getActiveExtruder': extruder({ can_extrude: false, temperature: 300 }) }).extruderReady).toBe(false)
    expect(host({ 'printer/getActiveExtruder': extruder({ can_extrude: true, temperature: 20 }) }).extruderReady).toBe(true)
  })

  it('extruderReady falls back to temperature against the minimum when can_extrude is absent', () => {
    const noFlag = (over: Record<string, unknown>) => { const e = extruder(over); delete (e as any).can_extrude; return { 'printer/getActiveExtruder': e } }
    expect(host(noFlag({ temperature: 170, min_extrude_temp: 170 })).extruderReady).toBe(true)
    expect(host(noFlag({ temperature: 169.9, min_extrude_temp: 170 })).extruderReady).toBe(false)
    expect(host({ 'printer/getActiveExtruder': undefined }).extruderReady).toBe(false)
  })
})

describe('ToolheadMixin homing and stepper answers', () => {
  it('asks the store about each axis set', () => {
    const asked: string[] = []
    const vm = host({ 'printer/getHomedAxes': (axes: string) => { asked.push(axes); return axes === 'xyz' } })
    expect(vm.allHomed).toBe(true)
    expect(vm.zHomed).toBe(false)
    expect(asked).toEqual(['xyz', 'z'])
  })

  it('treats a second stepper setting as present and its absence as none', () => {
    const vm = host({ 'printer/getPrinterSettings': (name: string) => name === 'stepper_x1' ? {} : undefined })
    expect([vm.xHasMultipleSteppers, vm.yHasMultipleSteppers, vm.zHasMultipleSteppers]).toEqual([true, false, false])
  })

  it('passes the homing-override and manual-probe flags through', () => {
    const vm = host({
      'printer/getHasHomingOverride': true,
      'printer/getIsManualProbeActive': false,
      'printer/getIsBedScrewsAdjustActive': true,
      'printer/getHasScrewsTiltAdjustResults': false
    })
    expect([vm.hasHomingOverride, vm.isManualProbeActive, vm.isBedScrewsAdjustActive, vm.hasScrewsTiltAdjustResults]).toEqual([true, false, true, false])
  })
})
