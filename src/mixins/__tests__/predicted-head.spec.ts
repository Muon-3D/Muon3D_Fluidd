import Vue from 'vue'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PredictedHeadMixin from '../predicted-head'

function host (printer: Record<string, unknown>) {
  const Probe = Vue.extend({ mixins: [PredictedHeadMixin as never], render: h => h('i') })
  const w = mount(Probe, { mocks: { $store: Vue.observable({ state: { printer: { printer: Vue.observable(printer) } } }) } })
  return w
}

const idlePrinter = (over: Record<string, unknown> = {}) => ({
  print_stats: { state: 'standby' },
  toolhead: { position: [10, 20, 30, 0] },
  ...over
})

afterEach(() => { vi.restoreAllMocks() })

describe('PredictedHeadMixin.headReport', () => {
  it('uses motion_report live position and velocity with the commanded target while idle', () => {
    const w = host(idlePrinter({ motion_report: { live_position: [1, 2, 3, 0], live_velocity: 42 } }))
    expect((w.vm as any).headReport).toEqual({ live: [1, 2, 3, 0], velocity: 42, commanded: [10, 20, 30, 0] })
    w.destroy()
  })

  it('drops the commanded target while printing, so the look-ahead end is not chased', () => {
    const w = host(idlePrinter({ print_stats: { state: 'printing' }, motion_report: { live_position: [1, 2, 3, 0], live_velocity: 5 } }))
    expect((w.vm as any).headReport.commanded).toBeNull()
    w.destroy()
  })

  it('reports nulls when the printer reports nothing usable', () => {
    const w = host({ print_stats: { state: 'standby' }, toolhead: { position: 'nowhere' } })
    expect((w.vm as any).headReport).toEqual({ live: null, velocity: null, commanded: null })
    w.destroy()
  })
})

describe('PredictedHeadMixin drawing', () => {
  it('draws the toolhead position when there is no motion_report', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0)
    const w = host(idlePrinter())
    expect((w.vm as any).predictedHead).toEqual(expect.arrayContaining([10, 20, 30]))
    w.destroy()
  })

  it('keeps the last drawing until a report moves it by at least 0.01mm', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0)
    const w = host(idlePrinter())
    ;(w.vm as any).drawHead(performance.now() + 100000)
    const shown = (w.vm as any).predictedHead
    expect(shown).toEqual(expect.arrayContaining([10, 20, 30]))
    w.destroy()
  })

  it('stops cleanly on destroy without drawing again', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0)
    const w = host(idlePrinter({ motion_report: { live_position: [5, 5, 5, 0], live_velocity: 100 } }))
    w.destroy()
    expect(() => (w.vm as any).drawHead(performance.now())).not.toThrow()
  })
})
