/**
 * The printer session (KAN-9775, KAN-9771 phase 1). A printer with the muon-link gate decides what a LAN caller may do
 * by the role in a session: signed in, Control gets a LAN claim from the account service, posts it to the printer's
 * `POST /muon/session` and sends the answer as `X-Muon-Session` (HTTP) or a one-shot `muon_ticket=` from `/muon/session/ws-ticket` (WebSocket URL; the session itself is never in a URL).
 * Contract: docs/LAN_GATE_CONTRACT.md in Muon-3D/muon-link PR 190.
 *
 * Rules that keep every other path as it is today:
 * - Nothing is sent to a printer until a plain `GET /muon/session` (no custom headers, so no preflight) answered 200
 *   with a JSON body that has the `gate` field. A 404, an HTML page (an old printer's nginx serves index.html), bad JSON,
 *   an error, or a network/CORS failure means an old printer: no header, no query, the same requests as before.
 * - Only a printer whose endpoint id Control knows (registerSessionPrinter) is ever asked; a LAN scan never mints.
 * - Signed out: nothing is sent. An open printer then treats the caller as an open guest; a locked one shows discovery.
 * - The session and tickets are never logged and the session is never put in a URL.
 */
import { cloudApi, storedToken } from './api'

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>

export const SESSION_HEADER = 'X-Muon-Session'
export const TICKET_QUERY = 'muon_ticket'
const SESSION_PATH = '/muon/session'
/** The probe answer is kept this long, then asked again. A reconnect asks again at once. */
export const PROBE_TTL_MS = 5 * 60_000
/** A probe that failed (not a clean 404) or a claim that was refused is not repeated sooner than this. */
export const FAILURE_TTL_MS = 30_000
/** A session is replaced this long before it expires. */
export const RENEW_BEFORE_MS = 60_000
const REQUEST_TIMEOUT_MS = 4000

interface Held { token: string, expiresAt: number }

const endpoints = new Map<string, string>()
let resolveEndpoint: ((origin: string) => string | null | undefined) | null = null

/** Where to look for a printer's endpoint id when none was registered: the saved printers (set once, by discovery.ts). */
export function setEndpointResolver (resolver: ((origin: string) => string | null | undefined) | null) {
  resolveEndpoint = resolver
}

function endpointOf (origin: string): string | undefined {
  const known = endpoints.get(origin)
  if (known) return known
  const found = resolveEndpoint?.(origin)
  return found ? found.toLowerCase() : undefined
}
const probes = new Map<string, { gate: boolean, until: number }>()
const sessions = new Map<string, Held>()
const refused = new Map<string, number>()
const probing = new Map<string, Promise<boolean>>()
const minting = new Map<string, Promise<string | null>>()

/** A v2 claim for a printer, from the account service (`POST /v1/printers/:id/lan-claim`, KAN-9773). A printer's id is its endpoint id. */
export async function fetchLanClaim (endpointId: string): Promise<string | null> {
  const answer = await cloudApi.lanClaim(endpointId)
  return typeof answer?.claim === 'string' && answer.claim ? answer.claim : null
}

/**
 * `fetch` for a LAN address as `lanFetch` (discovery.ts) sends it, without a printer session: the probe, the claim post,
 * the ticket call. On an HTTPS page a plain-http request declares itself local (Chromium's Local Network Access).
 */
export function lanFetchNoSession (url: string, init: RequestInit = {}): Promise<Response> {
  let plainHttp = false
  try { plainHttp = new URL(url).protocol === 'http:' } catch { /* relative or unparsable: nothing added */ }
  const local = location.protocol === 'https:' && plainHttp ? { targetAddressSpace: 'local' } : {}
  return fetch(url, { ...init, ...local } as RequestInit)
}

export function originOf (url: string): string | null {
  try {
    const u = new URL(url)
    const protocol = u.protocol === 'ws:' ? 'http:' : u.protocol === 'wss:' ? 'https:' : u.protocol
    if (protocol !== 'http:' && protocol !== 'https:') return null
    return `${protocol}//${u.host}`
  } catch {
    return null
  }
}

/** Tells this module which printer answers at `url`, so a claim can be asked for it. */
export function registerSessionPrinter (url: string | null | undefined, endpointId: string | null | undefined) {
  const origin = url ? originOf(url) : null
  if (origin && endpointId) endpoints.set(origin, endpointId.toLowerCase())
}

/** Forgets what is known of a printer's gate and session (a reconnect, a sign-out). No argument: all of them. */
export function forgetPrinterSession (url?: string) {
  if (url === undefined) {
    probes.clear(); sessions.clear(); refused.clear()
    return
  }
  const origin = originOf(url)
  if (!origin) return
  probes.delete(origin); sessions.delete(origin); refused.delete(origin)
}

/** For tests. */
export function resetPrinterSessions () {
  endpoints.clear(); resolveEndpoint = null; forgetPrinterSession(); probing.clear(); minting.clear()
}

async function timed (fetcher: Fetcher, url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    return await fetcher(url, { ...init, signal: controller.signal, cache: 'no-store' })
  } finally {
    clearTimeout(timer)
  }
}

async function hasGate (origin: string, fetcher: Fetcher): Promise<boolean> {
  const known = probes.get(origin)
  if (known && known.until > Date.now()) return known.gate
  let pending = probing.get(origin)
  if (!pending) {
    pending = (async () => {
      let gate = false
      let ttl = FAILURE_TTL_MS
      try {
        const response = await timed(fetcher, `${origin}${SESSION_PATH}`, {})
        if (response.status === 404) { ttl = PROBE_TTL_MS } else if (response.ok) {
          const body = await response.json().catch(() => null)
          gate = !!body && typeof body === 'object' && 'gate' in body
          ttl = PROBE_TTL_MS
        }
      } catch { /* an old printer, or one that cannot be reached now: today's requests */ }
      probes.set(origin, { gate, until: Date.now() + ttl })
      return gate
    })().finally(() => probing.delete(origin))
    probing.set(origin, pending)
  }
  return pending
}

async function mint (origin: string, endpointId: string, fetcher: Fetcher): Promise<string | null> {
  try {
    const claim = await fetchLanClaim(endpointId)
    if (!claim) return null
    const response = await timed(fetcher, `${origin}${SESSION_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ claim })
    })
    if (!response.ok) return null
    const body = await response.json().catch(() => null)
    if (!body || typeof body.session !== 'string' || !body.session) return null
    const expiresAt = typeof body.expires_at === 'number' ? body.expires_at * 1000 : Date.now() + 900_000
    sessions.set(origin, { token: body.session, expiresAt })
    return body.session
  } catch {
    return null
  }
}

/**
 * The session to send to the printer at `url`, or null: send nothing, exactly as before. `renew` replaces a session
 * the printer has just refused.
 */
export async function printerSessionFor (url: string, fetcher: Fetcher, renew = false): Promise<string | null> {
  const origin = originOf(url)
  const endpointId = origin ? endpointOf(origin) : undefined
  if (!origin || !endpointId || !storedToken()) return null
  const held = sessions.get(origin)
  if (held && !renew && held.expiresAt - RENEW_BEFORE_MS > Date.now()) return held.token
  if (!(await hasGate(origin, fetcher))) return null
  if (!storedToken()) return null
  const again = refused.get(origin)
  if (again && again > Date.now()) return null
  let pending = minting.get(origin)
  if (!pending) {
    sessions.delete(origin)
    pending = mint(origin, endpointId, fetcher).then(token => {
      if (token) refused.delete(origin)
      else refused.set(origin, Date.now() + FAILURE_TTL_MS)
      return token
    }).finally(() => minting.delete(origin))
    minting.set(origin, pending)
  }
  return pending
}

/** Whether a session could be had for `url` at all (signed in, endpoint id known): no network, so a caller can skip waiting. */
export function mayHaveSession (url: string): boolean {
  const origin = originOf(url)
  return !!origin && !!endpointOf(origin) && !!storedToken()
}

/** The session held now and still good, with no network (for the axios hook). Null when none. */
export function heldSessionFor (url: string): string | null {
  const origin = originOf(url)
  const held = origin ? sessions.get(origin) : undefined
  return held && held.expiresAt > Date.now() && storedToken() ? held.token : null
}

function isSessionRefusal (response: Response): Promise<boolean> {
  if (response.status !== 401) return Promise.resolve(false)
  return response.clone().json().then(b => b?.error === 'session_invalid', () => false)
}

/** `fetcher(url, init)` with the session on it when there is one; a refused session is replaced once. */
export async function fetchWithSession (url: string, init: RequestInit, fetcher: Fetcher): Promise<Response> {
  // The session endpoint itself, and requests that cannot carry a header, go as they are.
  if (init.mode === 'no-cors' || url.includes(SESSION_PATH)) return fetcher(url, init)
  const session = await printerSessionFor(url, fetcher)
  if (!session) return fetcher(url, init)
  const send = (token: string) => {
    const headers = new Headers(init.headers)
    headers.set(SESSION_HEADER, token)
    return fetcher(url, { ...init, headers })
  }
  const response = await send(session)
  if (!(await isSessionRefusal(response))) return response
  const origin = originOf(url)
  if (origin) sessions.delete(origin)
  const fresh = await printerSessionFor(url, fetcher, true)
  return fresh ? send(fresh) : response
}

/**
 * The WebSocket address for the next open (KAN-9771 contract change). The session itself never goes in a URL: Control
 * asks the printer for a one-shot ticket (`POST /muon/session/ws-ticket`, session in the header when there is one,
 * none for an open guest) and puts only that ticket on the upgrade as `muon_ticket=`. A ticket is used once, so every
 * open, reconnects included, asks for a fresh one. An old printer (no gate) or a refusal: the address unchanged.
 */
export async function socketUrlWithTicket (url: string, fetcher: Fetcher): Promise<string> {
  const origin = originOf(url)
  // Only a printer Control knows as a Muon printer (an endpoint id from its identity) can have the gate. Any other
  // address, a plain Moonraker, opens as it always did, with no probe and no wait.
  if (!origin || !endpointOf(origin) || !(await hasGate(origin, fetcher))) return url
  const ask = async (renew: boolean) => {
    const session = await printerSessionFor(url, fetcher, renew)
    const response = await timed(fetcher, `${origin}${SESSION_PATH}/ws-ticket`, {
      method: 'POST',
      ...(session ? { headers: { [SESSION_HEADER]: session } } : {})
    })
    return { response, session }
  }
  try {
    let { response, session } = await ask(false)
    if (session && await isSessionRefusal(response)) {
      sessions.delete(origin);
      ({ response } = await ask(true))
    }
    if (!response.ok) return url
    const body = await response.json().catch(() => null)
    if (!body || typeof body.ticket !== 'string' || !body.ticket) return url
    return `${url}${url.includes('?') ? '&' : '?'}${TICKET_QUERY}=${encodeURIComponent(body.ticket)}`
  } catch {
    return url
  }
}
