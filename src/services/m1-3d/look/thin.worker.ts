import { outerLines } from './thin'

// Half a million lines take seconds: never on the page, and not where the picture is drawn either.
self.onmessage = (e: MessageEvent<Float32Array>) => {
  const { positions, before } = outerLines(e.data)
  postMessage({ positions, before }, { transfer: before ? [positions.buffer, before.buffer] : [positions.buffer] })
}
