import { execFileSync } from 'node:child_process'
import { Worker } from 'node:worker_threads'

// Run the real worker in a separate isolate, including transfer and termination.
// Bundle once before timing any work on the page.
const source = execFileSync(process.execPath, ['-e', `
  require('esbuild').buildSync({
    entryPoints: ['src/workers/parseGcode.worker.ts'],
    alias: { '@': './src' },
    bundle: true,
    format: 'iife'
  })
`], { encoding: 'utf8' })

export const readers: PreviewWorker[] = []

export class PreviewWorker extends EventTarget {
  private readonly worker = new Worker(`
    const { parentPort } = require('node:worker_threads')
    globalThis.self = globalThis
    globalThis.postMessage = (data, options) => parentPort.postMessage(data, options?.transfer ?? options)
    ${source}
    parentPort.on('message', data => self.onmessage({ data }))
  `, { eval: true })

  ended = false
  longest = 0
  batches = 0
  pressed = false
  pressedBetween = false

  constructor () {
    super()
    readers.push(this)
    this.worker.on('error', error => this.dispatchEvent(new ErrorEvent('error', { error })))
    this.worker.on('message', data => {
      const start = performance.now()
      if (data.action === 'moves') {
        if (++this.batches === 1) setImmediate(() => { this.pressed = true })
        else if (this.pressed) this.pressedBetween = true
      }
      this.dispatchEvent(new MessageEvent('message', { data }))
      // Include the Vue watchers flushed in the same turn.
      queueMicrotask(() => { this.longest = Math.max(this.longest, performance.now() - start) })
    })
  }

  postMessage (message: unknown, transfer: ArrayBuffer[] = []) {
    this.worker.postMessage(message, transfer)
  }

  terminate () {
    this.ended = true
    return this.worker.terminate()
  }
}
