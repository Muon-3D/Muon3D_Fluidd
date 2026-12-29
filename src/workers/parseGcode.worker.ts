import type { ParseGcodeWorkerClientMessage, ParseGcodeWorkerServerMessage } from '@/store/gcodePreview/types'
import { fileMaxFlow, peakFlow } from '@/services/control/speed'
import { BATCH, packMoves } from '@/services/gcode-preview/move-batch'
import { toolpathFrom, toolpathFromGcode } from '@/services/m1-3d/toolpath'
import { motionPathFrom } from '@/services/m1-3d/motion'
import parseGcode from './parseGcode'

const MAX_FOLLOWED_MOVES = 2_000_000

function send (message: ParseGcodeWorkerClientMessage, transfer: Transferable[] = []) {
  postMessage(message, { transfer })
}

const alive = () => send({ action: 'alive' })

// The suspended generator should hold only the parsed records and paths.
// Leave the bytes and decoded string behind before the first acknowledgement.
function prepare (bytes: ArrayBuffer) {
  const text = new TextDecoder().decode(bytes)
  alive()
  // Slicers write their settings at the start or the end.
  const maxFlow = fileMaxFlow(text.length > 400_000 ? `${text.slice(0, 100_000)}\n${text.slice(-300_000)}` : text)
  const { moves, layers, parts } = parseGcode(text, filePosition => send({ action: 'progress', filePosition }))
  return { moves, layers, parts, maxFlow }
}

function release<T> (items: (T | undefined)[], start: number) {
  items.fill(undefined, start, start + BATCH)
}

function * read ({ moves, layers, parts, maxFlow }: ReturnType<typeof prepare>, diameter: number) {
  const peak = peakFlow(moves, diameter)
  alive()
  const print = toolpathFrom(moves)
  alive()
  const motion = moves.length <= MAX_FOLLOWED_MOVES ? motionPathFrom(moves) : null
  alive()

  for (let start = 0; start < moves.length; start += BATCH) {
    const data = packMoves(moves, start)
    release(moves, start)
    send({ action: 'moves', data, start, total: moves.length }, [data.buffer])
    yield
  }
  for (let i = 0; i < layers.length; i += BATCH) {
    send({ action: 'layers', layers: layers.slice(i, i + BATCH) })
    release(layers, i)
    yield
  }
  // A part can have more points than a whole batch. Slice the polygon
  // itself so a single structured clone never carries an unbounded outline.
  for (const { polygon } of parts) {
    for (let i = 0; i < Math.max(1, polygon.length); i += BATCH) {
      send({ action: 'outline', points: polygon.slice(i, i + BATCH), continuation: i > 0 })
      release(polygon, i)
      yield
    }
  }

  const transfer = [print.positions.buffer, print.ends.buffer]
  if (motion) transfer.push(motion.x.buffer, motion.y.buffer, motion.z.buffer, motion.file.buffer, motion.t.buffer, motion.drawn.buffer, motion.extrudes.buffer)
  send({ action: 'result', paths: { print, motion }, peakFlow: peak, maxFlow }, transfer)
}

let reader: ReturnType<typeof read> | undefined
self.onmessage = ({ data }: MessageEvent<ParseGcodeWorkerServerMessage>) => {
  try {
    if (data.action === 'part') {
      const print = toolpathFromGcode(new Uint8Array(data.gcode))
      send({ action: 'part', print }, [print.positions.buffer, print.ends.buffer])
      return
    }
    if (data.action === 'parse') reader = read(prepare(data.gcode), data.diameter)
    reader?.next()
  } catch {
    send({ action: 'error' })
  }
}
