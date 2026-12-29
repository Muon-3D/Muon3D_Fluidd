import ParseGcodeWorker from '@/workers/parseGcode.worker.ts?worker'
import type { ParseGcodeWorkerClientMessage, ParseGcodeWorkerServerMessage } from '@/store/gcodePreview/types'
import type { Toolpath } from '@/services/m1-3d/toolpath'

export const READ_ERROR = 'The preview could not open. There may not be enough memory. Close other tabs or try a smaller file.'

export const READ_TIMEOUT = 'The preview stopped responding. Open the file again to retry.'
const IDLE_MS = 30_000
const cleanup: WeakMap<Worker, () => void> = new WeakMap()

export function stopReader (worker: Worker) {
  cleanup.get(worker)?.()
  cleanup.delete(worker)
  worker.terminate()
}

export function startReader (message: Exclude<ParseGcodeWorkerServerMessage, { action: 'next' }>, receive: (data: ParseGcodeWorkerClientMessage) => void, failed: (reason: string) => void) {
  const worker = new ParseGcodeWorker()
  let timer: ReturnType<typeof setTimeout> | undefined
  const renew = () => {
    clearTimeout(timer)
    if (!document.hidden) {
      timer = setTimeout(() => {
        if (!document.hidden) failed(READ_TIMEOUT)
      }, IDLE_MS)
    }
  }
  const error = () => { if (cleanup.has(worker)) failed(READ_ERROR) }
  try {
    document.addEventListener('visibilitychange', renew)
    cleanup.set(worker, () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', renew)
    })
    worker.addEventListener('error', error)
    worker.addEventListener('messageerror', error)
    worker.addEventListener('message', event => {
      if (!cleanup.has(worker)) return
      renew()
      if (event.data.action !== 'alive') receive(event.data)
    })
    renew()
    worker.postMessage(message, [message.gcode])
    return worker
  } catch (error) {
    stopReader(worker)
    throw error
  }
}

export function readPart (gcode: ArrayBuffer, signal: AbortSignal): Promise<Toolpath | null> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return resolve(null)
    const cancel = () => { stopReader(worker); resolve(null) }
    const finish = (print?: Toolpath, reason = READ_ERROR) => {
      stopReader(worker)
      signal.removeEventListener('abort', cancel)
      if (print) resolve(Object.freeze(print))
      else reject(new Error(reason))
    }
    const worker = startReader({ action: 'part', gcode }, data => {
      if (data.action !== 'progress') finish(data.action === 'part' ? data.print : undefined)
    }, reason => finish(undefined, reason))
    signal.addEventListener('abort', cancel, { once: true })
  })
}
