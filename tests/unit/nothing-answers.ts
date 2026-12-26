/**
 * A network on which nothing answers, for a test file of something that asks around on its way: what it saw before, when
 * the real request went out and was refused, without the request (KAN-13965). Called once, at the top of the file; what a
 * test stubs over it is its own, and `vi.unstubAllGlobals` comes back to this and not to the block.
 */
export function nothingAnswers () {
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: async (): Promise<Response> => { throw new TypeError('Failed to fetch') }
  })
  noSocketOpens()
}

/** The same for a browser's WebSocket alone: it stays being made until it is closed, or fails at once (`refused`) (KAN-14154). */
export function noSocketOpens (refused = false) {
  Object.defineProperty(globalThis, 'WebSocket', {
    configurable: true,
    writable: true,
    value: class {
      readyState = 0
      onclose: (() => void) | null = null
      constructor () { if (refused) queueMicrotask(() => this.close()) }
      addEventListener () {}
      send () { throw new Error('InvalidStateError') }
      close () {
        if (this.readyState > 1) return
        this.readyState = 3
        this.onclose?.()
      }
    }
  })
}
