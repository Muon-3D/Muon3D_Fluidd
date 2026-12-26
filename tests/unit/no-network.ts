/**
 * KAN-13965: a unit test never reaches the network. A test once asked the real service, and the branch was red whenever
 * the answer was slow. Every fetch, XMLHttpRequest, WebSocket, EventSource and sendBeacon that a test has not replaced
 * itself fails at once. Not covered: node:http, workers and WebRTC.
 *
 * Much of the code swallows a failed request, so the request is also noted, and a test is red for it. That is the test
 * running when the check comes: a request made late, by a timer or an answer of an earlier test, is noted in a later
 * one. Each request is therefore listed with the test that was running when it was made.
 */
import { afterAll, afterEach, expect } from 'vitest'

const SAYS = 'unit tests never use the network (tests/unit/no-network.ts): replace what asks, with vi.mock or vi.stubGlobal'

const asked: string[] = []
/** Which test was running when each was made. */
const during = new Map<string, string>()

/** Servers a test started itself, in its own process. */
const own = new Set<string>()

/** A test that serves HTTP on the loopback address says so, with the origin it listens on. Nothing else is allowed. */
export function allowOwnServer (origin: string) {
  const { hostname, origin: exact } = new URL(origin)
  if (hostname !== '127.0.0.1') throw new Error(`${SAYS}: a test's own server is on 127.0.0.1, not ${hostname}`)
  own.add(exact)
}

/** Nothing leaves the process for these. */
const local = (url: string) => /^(data|blob):/i.test(url) || own.has(originOf(url))

function originOf (url: string): string {
  try { return new URL(url).origin } catch { return '' }
}

function refuse (how: string, url: string): Error {
  asked.push(`${how} ${url}`)
  during.set(`${how} ${url}`, expect.getState().currentTestName ?? 'no test (the file was loading or ending)')
  return new Error(`${SAYS}: ${how} ${url}`)
}

/** Fails the test (or, between tests, the file) that asked, also when the code swallowed the failure. */
export function failIfAsked () {
  const all = asked.splice(0)
  if (!all.length) return
  const lines = [...new Set(all)].map(one => `${one}  (made while "${during.get(one)}" ran)`)
  throw new Error(`${SAYS}. Asked, by this test or by an earlier one of this file that was still working:\n  ${lines.join('\n  ')}`)
}

/** For the test of this file alone: what was noted, taken off the list. */
export const takeAsked = () => asked.splice(0)

const realFetch = globalThis.fetch

function noFetch (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (local(url) && realFetch) return realFetch(input, init)
  return Promise.reject(refuse('fetch', url))
}

class NoWebSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3

  constructor (url: string | URL) {
    throw refuse('WebSocket', String(url))
  }
}

const set = (target: object, name: string, value: unknown) =>
  Object.defineProperty(target, name, { configurable: true, writable: true, value })

const targets: object[] = typeof window !== 'undefined' && window !== globalThis ? [globalThis, window] : [globalThis]
class NoEventSource {
  constructor (url: string | URL) {
    throw refuse('EventSource', String(url))
  }
}

for (const target of targets) {
  set(target, 'fetch', noFetch)
  set(target, 'WebSocket', NoWebSocket)
  if ('EventSource' in target) set(target, 'EventSource', NoEventSource)
}

if (typeof navigator !== 'undefined' && 'sendBeacon' in navigator) {
  set(navigator, 'sendBeacon', (url: string | URL) => {
    refuse('sendBeacon', String(url))
    return false
  })
}

if (typeof XMLHttpRequest !== 'undefined') {
  const urls = new WeakMap<XMLHttpRequest, string>()
  const open = XMLHttpRequest.prototype.open
  const send = XMLHttpRequest.prototype.send
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: any[]) {
    urls.set(this, String(url))
    return (open as any).call(this, method, url, ...rest)
  } as typeof open
  XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, body?: Parameters<typeof send>[0]) {
    const url = urls.get(this) ?? ''
    if (local(url)) return send.call(this, body)
    throw refuse('XMLHttpRequest', url)
  }
}

afterEach(failIfAsked)
afterAll(() => {
  own.clear()
  failIfAsked()
})
