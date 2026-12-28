/** @vitest-environment node */
import { expect, it, vi } from 'vitest'
import AppChart from '@/components/ui/AppChart.vue'
import { init } from 'echarts/core'

vi.mock('vue-echarts', () => ({ default: { name: 'VueECharts' } }))
const webgl = vi.hoisted(() => vi.fn())
vi.mock('echarts-gl/components', () => { webgl(); return {} })
vi.mock('echarts-gl/charts', () => { webgl(); return {} })

it('loads the diagnostics SVG chart on demand without loading WebGL', async () => {
  const { components } = (AppChart as unknown as { options: { components: { EChart: () => Promise<{ default: unknown }> } } }).options
  expect(components.EChart).toBeTypeOf('function')
  const { default: renderer } = await components.EChart()
  expect(renderer).toEqual({ name: 'VueECharts' })
  expect(webgl).not.toHaveBeenCalled()

  const chart = init(null, undefined, { renderer: 'svg', ssr: true, width: 360, height: 180 })
  try {
    chart.setOption({
      animation: false,
      grid: {},
      dataset: { source: [[1, 20], [2, 30], [3, 40]] },
      tooltip: { trigger: 'axis' },
      legend: { show: false },
      xAxis: { type: 'time' },
      yAxis: { type: 'value' },
      dataZoom: [{ type: 'inside', zoomOnMouseWheel: 'shift' }],
      series: [{ type: 'line', encode: { x: 0, y: 1 } }]
    })
    chart.dispatchAction({ type: 'dataZoom', start: 10, end: 90 })
    expect(chart.getOption().dataZoom).toMatchObject([{ type: 'inside', start: 10, end: 90 }])
    expect(chart.renderToSVGString()).toContain('<path')
  } finally {
    chart.dispose()
  }
})
