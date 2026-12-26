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
}
