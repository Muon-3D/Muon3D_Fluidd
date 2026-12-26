import { vi } from 'vitest'

/** What a stand-in printer does with one call: an answer, or nothing. */
type Says = (method: string, params?: Record<string, unknown>) => { result: unknown } | { error: { code: number, message: string } } | undefined

export const names = (id: string, name = id): Says => method => method === 'server.muon.identity'
  ? { result: { endpoint_id: id, display: name } }
  : { result: 'ok' }

/**
 * The browser's WebSocket for a test of the stop's own connection (KAN-14154): nothing opens before the test says so, or
 * with `opensAs` at once. Everything that was sent is kept.
 */
export class FakeSocket {
  static all: FakeSocket[] = []
  /** What answers at an address, for each socket made from now on. Undefined: it stays unanswered. */
  static at: (url: string) => Says | undefined = () => undefined

  readyState = 0
  sent: Array<{ method: string, id: number, params?: Record<string, unknown> }> = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  private says: Says = () => undefined

  constructor (readonly url: string) {
    FakeSocket.all.push(this)
    const says = FakeSocket.at(url)
    if (says) setTimeout(() => this.open(says), 1)
  }

  /** It opens now, unless it was closed before. */
  open (says: Says) {
    if (this.readyState !== 0) return
    this.says = says
    this.readyState = 1
    this.onopen?.()
  }

  /** Answers the last call of `method`. */
  answer (method: string, answer: ReturnType<Says>) {
    this.reply([...this.sent].reverse().find(c => c.method === method)?.id, answer)
  }

  private reply (id: number | undefined, answer: ReturnType<Says>) {
    if (id && answer && this.readyState === 1) this.onmessage?.({ data: JSON.stringify({ jsonrpc: '2.0', id, ...answer }) })
  }

  send (text: string) {
    if (this.readyState !== 1) throw new Error('InvalidStateError')
    const call = JSON.parse(text)
    this.sent.push(call)
    setTimeout(() => this.reply(call.id, this.says(call.method, call.params)), 1)
  }

  close () {
    if (this.readyState > 1) return
    this.readyState = 3
    queueMicrotask(() => this.onclose?.())
  }

  static get stops () {
    return this.all.flatMap(s => s.sent.filter(c => c.method === 'printer.emergency_stop').map(() => s.url))
  }
}

/** Puts it in the browser's place, with none made so far. */
export function useFakeSockets () {
  FakeSocket.all = []
  FakeSocket.at = () => undefined
  vi.stubGlobal('WebSocket', FakeSocket)
}
