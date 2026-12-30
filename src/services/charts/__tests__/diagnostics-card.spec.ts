import { mount } from '@vue/test-utils'
import Vue from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import { getInstanceByDom } from 'echarts/core'
import DiagnosticsCard from '@/components/widgets/diagnostics/DiagnosticsCard.vue'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('plots the diagnostics card data with the SVG renderer, area fill, pointer and inside zoom', async () => {
  vi.stubGlobal('ResizeObserver', class {
    observe () {}
    disconnect () {}
  })
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(360)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(180)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const style = { lineColor: '#123456', fillOpacity: 40, displayLegend: true, lineStyle: 'solid' }
  const axes = [{ enabled: true, showLegend: true, unit: '%', metrics: [{ name: 'Load', collector: 'load', style }] }]
  const charts = Vue.observable({ diagnostics: [{ date: 1000, load: 20 }, { date: 2000, load: 30 }] })
  const wrapper = mount(DiagnosticsCard, {
    propsData: { bare: true, config: { axes, height: 180 } },
    mocks: {
      $vuetify: { breakpoint: { mobile: true }, theme: { currentTheme: { primary: '#123456' } } },
      $store: { state: { charts, config: { uiSettings: { theme: { isDark: false } } } }, getters: { 'charts/getChartRetention': 60 } },
      $filters: { formatTimeWithSeconds: String }
    }
  })
  try {
    await vi.waitFor(() => expect(wrapper.find('svg').exists()).toBe(true))
    const chart = getInstanceByDom(wrapper.get('[_echarts_instance_]').element as HTMLElement)!
    expect(chart.getOption().tooltip).toMatchObject([{ axisPointer: { type: 'line' } }])
    expect(chart.getOption().series).toMatchObject([{ type: 'line', areaStyle: { opacity: 0.4 } }])
    expect(chart.getOption().dataset).toMatchObject([{ source: charts.diagnostics }])
    charts.diagnostics = [...charts.diagnostics, { date: 3000, load: 40 }]
    await Vue.nextTick()
    expect(chart.getOption().dataset).toMatchObject([{ source: charts.diagnostics }])
    await wrapper.setProps({ window: 30 })
    await Vue.nextTick()
    expect(chart.getOption().dataset).toMatchObject([{ source: charts.diagnostics }])
    chart.dispatchAction({ type: 'dataZoom', start: 10, end: 90 })
    expect(chart.getOption().dataZoom).toMatchObject([{ type: 'inside', start: 10, end: 90 }])
    expect(wrapper.find('svg path[fill="#123456"]').exists()).toBe(true)
  } finally {
    wrapper.destroy()
  }
})
