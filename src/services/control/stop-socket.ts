/**
 * A connection of the stop's own to a printer's address (KAN-14154): a new WebSocket for each press, beside every other
 * way. No other request stands before it. It asks on this very connection who is there, and what may be sent then is
 * decided where it is for every other way (stop-ways.ts, emergency-stop.ts).
 *
 * The page's sign-in goes out only once this printer has said here that it is this one, right before the stop. A printer
 * that says nobody without a sign-in may ask gets it earlier in one case: at its own secure name, whose certificate has
 * shown which printer it is, and then it has to say so still. Never over `ws://`, and never to one that stays silent: that
 * one gets the stop alone.
 *
 * It subscribes to nothing, and nothing is tried a second time on it. It is closed when the press ends, answered or not,
 * so what it carries does not arrive at a printer that has been started again. From an https page only to an https
 * address: no `ws://` there, which takes the tab's lock away.
 *
 * A browser makes one connection at a time to one address, all its tabs together (measured 26 Dec 2026, Chromium 158 and
 * WebKit 27.2). So the page's own attempt that hangs there makes room (socketClient.ts, `makeWay`), and so does an
 * earlier press's. Another tab's cannot be ended from here: this way then waits its turn, and the others go as ever.
 */
import Vue from 'vue'
import { requestRefused } from '@/services/managed-transport/refusal'
import { PRINTER_SOCKET_OPEN } from '@/services/managed-transport/types'
import { compareIdentity, provesItself, type IdentityVerdict } from '@/services/muon-cloud/identity-check'
import { isPrinterSecureOrigin } from '@/services/secure-origin'
import type { StopAnswer, StopSaid } from './emergency-stop'

/** How long the printer may take to say who it is, from the opening on. */
export const SAYS_WITHIN_MS = 1500
/** An attempt at the same address that has been at it for this long hangs. A younger one is this press's own fresh dial. */
export const HANGS_AFTER_MS = 1000
/**
 * The most connections being made at once to addresses other than the printer's own, and how long each may take to open.
 * Up to four cost the next one nothing in Chromium, eight some 40 ms, twelve half a second.
 */
export const BESIDE_AT_ONCE = 4
export const BESIDE_OPENS_WITHIN_MS = 1500

/** An answer to one call. */
interface Answer { result?: unknown, error?: { code?: number, message?: string } }
type Take = (answer: Answer | null) => void

/**
 * Whether closing an attempt lets the next one go at once. In Chromium it does (12 to 16 ms). In WebKit the next one then
 * takes 5.3 s, so there nothing is closed for it: one that is only slow would be lost.
 */
const closingMakesRoom = () => /Chrom(e|ium)\//.test(navigator.userAgent)

/** The socket of the printer at `apiUrl`, or null where this page opens none. */
export function socketOf (apiUrl: string): string | null {
  try {
    const url = new URL(apiUrl)
    if (url.protocol !== 'https:' && (url.protocol !== 'http:' || location.protocol === 'https:')) return null
    return `${apiUrl.replace(/^http/i, 'ws').replace(/\/+$/, '')}/websocket`
  } catch {
    return null
  }
}

/** One socket. Two presses at once share it only while it is still being made. */
interface Wire {
  /** Whether it opened. */
  opened: Promise<boolean>;
  /** What it answered to who it is; null when it said nothing in time. */
  who: () => Promise<Answer | null>;
  isOpen: () => boolean;
  /** Null when no answer came. */
  call: (method: string, params?: object) => Promise<Answer | null>;
  /** Sends the page's sign-in for this address, if there is one: once, and not waited for. */
  signIn: () => void;
  join: (press: object) => void;
  /** The last one to leave closes it. */
  leave: (press: object) => void;
}

/** One still being made: when that began, and how to start over. */
interface Making {
  wire: Wire;
  since: number;
  again: () => void;
}
const making = new Map<string, Making>()
let nextId = 5_000_000 + Math.floor(Math.random() * 1_000_000)

/** May throw, as the browser may for an address it opens nothing to. */
function wireTo (url: string, signIn?: Record<string, string>): Wire {
  const there = making.get(url)
  if (there) {
    if (Date.now() - there.since >= HANGS_AFTER_MS && closingMakesRoom()) there.again()
    return there.wire
  }
  const presses = new Set<object>()
  const waiting = new Map<number, Take>()
  let settle!: (open: boolean) => void
  const opened = new Promise<boolean>(resolve => { settle = resolve })
  let who: Promise<Answer | null> = Promise.resolve(null)
  let socket: WebSocket | undefined

  const isOpen = () => socket?.readyState === PRINTER_SOCKET_OPEN
  const call: Wire['call'] = (method, params) => new Promise(resolve => {
    if (!socket || !isOpen()) return resolve(null)
    const id = nextId++
    waiting.set(id, resolve)
    socket.send(JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}), id }))
  })
  let signedIn = false
  const giveSignIn = () => {
    if (!signIn || signedIn) return
    signedIn = true
    call('server.connection.identify', identifyAs(signIn))
  }
  /** Asked again once signed in, where the printer's own secure name refuses it before. All of it within one limit. */
  const askWho = async (): Promise<Answer | null> => {
    const late = new Promise<null>(resolve => setTimeout(resolve, SAYS_WITHIN_MS, null))
    const ask = () => Promise.race([call('server.muon.identity'), late])
    const answer = await ask()
    if (!signIn || !refused(answer?.error) || !isOwnSecureName(url)) return answer
    giveSignIn()
    return ask()
  }
  const ended = () => {
    if (making.get(url)?.wire === wire) making.delete(url)
    settle(false)
    for (const answer of waiting.values()) answer(null)
    waiting.clear()
  }
  const dial = () => {
    const mine = new WebSocket(url)
    const before = socket
    socket = mine
    mine.onopen = () => {
      if (socket !== mine) return
      if (making.get(url)?.wire === wire) making.delete(url)
      // Every press it was for is over: it carries nothing.
      if (!presses.size) return mine.close()
      who = askWho()
      settle(true)
    }
    mine.onmessage = event => {
      let answer: (Answer & { id?: number }) | null = null
      try { answer = JSON.parse(String(event.data)) } catch { return }
      const resolve = typeof answer?.id === 'number' ? waiting.get(answer.id) : undefined
      if (!resolve) return
      waiting.delete(answer!.id!)
      resolve(answer)
    }
    mine.onclose = mine.onerror = () => { if (socket === mine) ended() }
    // Closed only once the next one waits for its turn: there is never a moment with none.
    before?.close()
  }
  const wire: Wire = {
    opened,
    who: () => who,
    isOpen,
    call,
    signIn: giveSignIn,
    join: press => { presses.add(press) },
    leave: press => {
      if (!presses.delete(press) || presses.size) return
      ended()
      socket?.close()
    }
  }
  dial()
  const entry: Making = { wire, since: Date.now(), again: () => { dial(); entry.since = Date.now() } }
  making.set(url, entry)
  try {
    Vue.$socket?.makeWay?.(url, opened, closingMakesRoom() ? HANGS_AFTER_MS : null)
  } catch (error) {
    console.error('Emergency stop: the page\'s own attempt could not be held back', error)
  }
  return wire
}

/** The sign-in the page already sends to this very address (sign-in.ts), as a socket takes it. */
function identifyAs (signIn: Record<string, string>) {
  const token = /^Bearer\s+(.+)$/i.exec(signIn.Authorization ?? '')?.[1]
  return {
    client_name: 'Control',
    version: '1',
    type: 'web',
    url: location.origin,
    ...(token ? { access_token: token } : signIn['X-Api-Key'] ? { api_key: signIn['X-Api-Key'] } : {})
  }
}

/** Whether `url` is a printer's secure name, so that its certificate says which printer answers there. */
const isOwnSecureName = (url: string) => /^wss:/i.test(url) && isPrinterSecureOrigin({ protocol: 'https:', hostname: new URL(url).hostname })

/** A printer's no. Moonraker says 401 over its socket as "Invalid params", with these words. */
const refused = (error: Answer['error']) => requestRefused(error) || /\bunauthorized\b|authentication required/i.test(error?.message ?? '')

let beside = 0
const queue: Array<() => void> = []
/** A turn among BESIDE_AT_ONCE. Resolves with the way to give it back, or null once `signal` has ended. */
function turn (signal: AbortSignal): Promise<(() => void) | null> {
  return new Promise(resolve => {
    const take = () => {
      signal.removeEventListener('abort', gone)
      beside += 1
      let back = false
      resolve(() => {
        if (back) return
        back = true
        beside -= 1
        queue.shift()?.()
      })
    }
    const gone = () => {
      const at = queue.indexOf(take)
      if (at >= 0) queue.splice(at, 1)
      resolve(null)
    }
    if (signal.aborted) return resolve(null)
    if (beside < BESIDE_AT_ONCE) return take()
    signal.addEventListener('abort', gone, { once: true })
    queue.push(take)
  })
}

/** The connection of one press to one address, open. */
export interface StopLine {
  /** Who it says it is, against `ids`: with the verdicts of the same question over HTTP (identity-check.ts). */
  who: (ids: string[]) => Promise<IdentityVerdict>;
  /** What it called itself on this connection, null where it did not say. */
  said: () => Promise<StopSaid | null>;
  /** The name it gave without an id, if it did: that says who it is not, and never who it is. */
  called: () => Promise<string | undefined>;
  isOpen: () => boolean;
  /**
   * Sends the stop now, or nothing where the press is over or the connection has gone. `sending`: it is leaving. `known`:
   * the printer has said here that it is the one the stop is for, by an id of its own. Then the sign-in goes before it.
   */
  stop: (sending?: () => void, known?: boolean) => Promise<StopAnswer>;
  close: () => void;
}

/**
 * Opens one for the press that `signal` ends. Null when it did not open. `own`: to the printer's own address, which is
 * never waited with. Never rejects.
 */
export async function openLine (apiUrl: string, signal: AbortSignal, own: boolean, signIn?: Record<string, string>): Promise<StopLine | null> {
  const url = socketOf(apiUrl)
  const giveBack = own ? null : await turn(signal)
  if (!url || signal.aborted || (!own && !giveBack)) {
    giveBack?.()
    return null
  }
  const press = {}
  let wire: Wire
  try {
    // Nothing secret where anyone on the network can read it.
    wire = wireTo(url, /^wss:/i.test(url) ? signIn : undefined)
  } catch {
    // The browser opens nothing to this address.
    giveBack?.()
    return null
  }
  wire.join(press)
  const close = () => {
    signal.removeEventListener('abort', close)
    wire.leave(press)
  }
  signal.addEventListener('abort', close, { once: true })
  const limit = own ? undefined : setTimeout(close, BESIDE_OPENS_WITHIN_MS)
  const open = await wire.opened
  clearTimeout(limit)
  giveBack?.()
  if (!open || signal.aborted) {
    close()
    return null
  }
  return {
    async who (ids) {
      const answer = await wire.who()
      if (answer && 'result' in answer) return compareIdentity(answer.result, ids)
      if (answer?.error?.code === -32601) return { verdict: 'unknown', cannot: true }
      return { verdict: answer?.error && refused(answer.error) && !provesItself(apiUrl) ? 'refused' : 'unknown' }
    },
    async said () {
      const found = compareIdentity((await wire.who())?.result, ['-'])
      return found.verdict === 'mismatch' ? { id: found.foundId, name: found.foundName } : null
    },
    async called () {
      const found = compareIdentity((await wire.who())?.result, ['-'])
      return found.verdict === 'unknown' ? found.foundName : undefined
    },
    isOpen: wire.isOpen,
    async stop (sending, known) {
      if (signal.aborted || !wire.isOpen()) return 'lost'
      // The stop doesn't wait for the sign-in's answer. Moonraker takes a socket's messages in their order, and nothing on the
      // sign-in's way pauses before it has signed the socket in (`authenticate`), so that is done when it looks at the stop.
      if (known) wire.signIn()
      sending?.()
      const answer = await wire.call('printer.emergency_stop')
      if (!answer) return 'lost'
      return 'result' in answer ? 'stopped' : refused(answer.error) ? 'refused' : 'error'
    },
    close
  }
}
