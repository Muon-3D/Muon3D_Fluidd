import { afterEach, expect, it, vi } from 'vitest'
import { createGraph } from '../engine'

const engine = vi.hoisted(() => ({
  use: vi.fn(),
  init: vi.fn(() => ({ setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn() }))
}))
vi.mock('echarts/core', () => engine)
vi.mock('echarts/charts', () => ({ LineChart: 'line' }))
vi.mock('echarts/components', () => ({ GridComponent: 'grid', TooltipComponent: 'tooltip', MarkLineComponent: 'marker' }))
vi.mock('echarts/renderers', () => ({ CanvasRenderer: 'canvas' }))

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

it('loads the line renderer on demand and registers it only once across graph mounts', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D)
  expect(engine.use).not.toHaveBeenCalled()
  const plots = [document.createElement('div'), document.createElement('div')]
  document.body.append(...plots)
  const graphs = [await createGraph(plots[0]), await createGraph(plots[1])]
  expect(engine.use).toHaveBeenCalledOnce()
  expect(engine.use).toHaveBeenCalledWith(['line', 'grid', 'tooltip', 'marker', 'canvas'])
  expect(engine.init).toHaveBeenCalledTimes(2)
  graphs.forEach((graph, index) => {
    graph.setOption({ series: [] })
    graph.resize()
    graph.dispose()
    const chart = engine.init.mock.results[index].value
    expect(chart.setOption).toHaveBeenCalledWith({ series: [] }, { notMerge: true, lazyUpdate: true })
    expect(chart.resize).toHaveBeenCalledOnce()
    expect(chart.dispose).toHaveBeenCalledOnce()
  })
})
