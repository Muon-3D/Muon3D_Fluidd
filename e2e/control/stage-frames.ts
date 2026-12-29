import type { Answer } from '../../src/services/m1-3d/look/serve'

declare global {
  interface Window {
    stageFrames: { over: number, quickAfterOver: number }
  }
}

/** Watch the software worker in this test's page, including frames between printer reports. */
export function watchStageFrames () {
  const frames = { over: 0, quickAfterOver: 0 }
  window.stageFrames = frames
  window.Worker = class extends Worker {
    constructor (...args: ConstructorParameters<typeof Worker>) {
      super(...args)
      let soft = false
      this.addEventListener('message', ({ data }: MessageEvent<Answer>) => {
        if (data?.t === 'ready') soft = data.soft
        if (!soft || data?.t !== 'drawn') return
        // An incomplete 'over' asks the viewer for a frame. A 'quick' counts even though it isn't whole.
        if (data.how === 'over' && data.whole) frames.over++
        if (data.how === 'quick' && frames.over) frames.quickAfterOver++
      })
    }
  }
}
