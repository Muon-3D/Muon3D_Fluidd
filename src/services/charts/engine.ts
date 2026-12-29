/**
 * The drawing engine for the temperature graph: ECharts on a canvas, with only
 * the parts a line graph needs. It loads on first use, so pages without a graph
 * never pay for it.
 */
export interface GraphHandle {
  setOption (option: Record<string, unknown>): void
  resize (): void
  dispose (): void
}

/** Whether this browser can give a 2D canvas context (jsdom and some locked-down browsers cannot). */
export function canvasAvailable (): boolean {
  try { return !!document.createElement('canvas').getContext?.('2d') } catch { return false }
}

export async function createGraph (el: HTMLElement): Promise<GraphHandle> {
  if (!canvasAvailable()) throw new Error('No 2D canvas available')
  const { init } = await import('./line-chart')
  if (!el.isConnected) throw new Error('Graph element is gone')
  const chart = init(el, undefined, { renderer: 'canvas' })
  return {
    // Everything is redrawn from scratch each second from the decimated buffer, so nothing needs merging.
    setOption: option => chart.setOption(option as never, { notMerge: true, lazyUpdate: true }),
    resize: () => chart.resize(),
    dispose: () => chart.dispose()
  }
}
