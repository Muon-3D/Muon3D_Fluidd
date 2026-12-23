/**
 * The printer session (KAN-9775, KAN-9771 phase 1). A printer with the muon-link gate decides what a LAN caller may do
 * by the role in a session: signed in, Control gets a LAN claim from the account service, posts it to the printer's
 * `POST /muon/session` and sends the answer as `X-Muon-Session` (HTTP). For the WebSocket it asks the printer for a
 * one-shot ticket (`POST /muon/session/ws-ticket`) and puts only that on the upgrade as `muon_ticket=`.
 * Contract: docs/LAN_GATE_CONTRACT.md in Muon-3D/muon-link PR 190.
 *
 * Rules that keep every other path as it is today:
 * - Nothing is sent to a printer until a plain `GET /muon/session` (no custom headers, so no preflight) answered 200
 *   with a JSON body that has the `gate` field. A 404, an HTML page (an old printer's nginx serves index.html), bad JSON,
 *   an error, or a network/CORS failure means an old printer: no header, no query, the same requests as before.
 * - A claim is asked for only when the address is bound to a printer id by an AUTHENTICATED source (setEndpointResolver:
 *   the account service's nearby record, or a secure name whose certificate Muon issued). The printer's own answer to
 *   /server/muon/identity is NOT one: any host on the LAN can say it is any printer, and would be handed that printer's
 *   claim to replay.
 * - Signed out: nothing is sent. An open printer then treats the caller as an open guest; a locked one shows discovery.
 * - A session belongs to the account that asked for it: sign-out or another account forgets it.
 * - The session and tickets are never logged and the session is never put in a URL.
 */
import { cloudApi, storedToken } from './api'
import { currentAccount, onAccountCleared } from './account-events'
import { plainAddress } from '@/services/printer-credentials'

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>

export const SESSION_HEADER = 'X-Muon-Session'
export const TICKET_QUERY = 'muon_ticket'
const SESSION_PATH = '/muon/session'
/** The probe answer is kept this long, then asked again. A reconnect asks again at once. */
export const PROBE_TTL_MS = 5 * 60_000
/** A probe that failed (not a clean 404) or a claim that was refused is not repeated sooner than this. */
export const FAILURE_TTL_MS = 30_000
/** A session is replaced this long before it expires, and in the background at this share of its life. */
export const RENEW_BEFORE_MS = 60_000
export const RENEW_AT = 0.8
/** The most a request waits for a session to be minted; after that it goes without, and the mint carries on. */
export const MINT_WAIT_MS = 2000
const REQUEST_TIMEOUT_MS = 4000
/** The gate's session lives 900 s, absolute (gate.rs SESSION_LIFETIME); an expires_at further off than this is the printer's clock, not its life. */
const SESSION_LIFETIME_MS = 900_000
/** The longest a printer's Retry-After is obeyed. */
const MAX_RETRY_AFTER_MS = 600_000

/** The gate's own 401 codes (gate.rs). A 403 claim_rejected and a 429 are the gate's too, but are handled where they are met (mint). Only these are the gate speaking; anything else is Moonraker's. */
export const GATE_ERROR_CODES: ReadonlySet<string> = new Set(['session_required', 'session_invalid', 'session_ambiguous', 'ticket_invalid'])
export const isGateErrorCode = (code: unknown): boolean => typeof code === 'string' && GATE_ERROR_CODES.has(code)

interface Held { token: string, expiresAt: number, account: string | null, margin: number }
/** A renewal is never scheduled sooner than this after the last session was minted. */
const MIN_RENEW_MS = 20_000
/** A claim the account service answered 404 (this account is not a member) is not asked again sooner than this. */
const NOT_MEMBER_TTL_MS = 600_000

/** Where the printer id of an address comes from: set once, by discovery.ts, from authenticated records only. */
let resolveEndpoint: ((origin: string) => string | null | undefined) | null = null
/** Loads that record when it is not there yet (the nearby list), once per account. */
let loadBindings: (() => Promise<void>) | null = null
let bindingsTried = false

export function setEndpointResolver (resolver: ((origin: string) => string | null | undefined) | null, loader: (() => Promise<void>) | null = null) {
  resolveEndpoint = resolver
  loadBindings = loader
}

function endpointOf (origin: string): string | undefined {
  const found = resolveEndpoint?.(origin)
  return found ? found.toLowerCase() : undefined
}

const probes = new Map<string, { gate: boolean, until: number }>()
const sessions = new Map<string, Held>()
const refused = new Map<string, number>()
const probing = new Map<string, Promise<boolean>>()
const minting = new Map<string, Promise<string | null>>()
const renewals = new Map<string, ReturnType<typeof setTimeout>>()
const renewVia = new Map<string, Fetcher>()
/** When a printer that answered 429 (rate_limited, locked_out) may be asked for a claim again. */
const coolDown = new Map<string, number>()

/** The gate accepts the canonical text form only: lower-case hex (gate.rs open_session). */
function canonicalClaim (claim: string): string {
  const text = claim.trim()
  return /^[0-9a-f]+$/i.test(text) ? text.toLowerCase() : text
}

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

function dropTimer (origin: string) {
  const t = renewals.get(origin)
  if (t !== undefined) clearTimeout(t)
  renewals.delete(origin); renewVia.delete(origin)
}

/**
 * Forgets what is known of a printer's gate and session (a reconnect, a gate close). No argument: everything, a refused
 * claim included: that is for a sign-in change. A refused claim survives forgetting one printer, so a loop of
 * reconnects never turns into a loop of claims.
 */
export function forgetPrinterSession (url?: string) {
  if (url === undefined) {
    probes.clear(); sessions.clear(); refused.clear(); coolDown.clear(); probing.clear(); minting.clear()
    for (const origin of [...renewals.keys()]) dropTimer(origin)
    bindingsTried = false
    return
  }
  const origin = originOf(url)
  if (!origin) return
  probes.delete(origin); sessions.delete(origin); probing.delete(origin); minting.delete(origin); dropTimer(origin)
}

onAccountCleared(() => forgetPrinterSession())

/** For tests: forgets every session; the resolver is the caller's to set. */
export function resetPrinterSessions () {
  forgetPrinterSession()
}

async function timed (fetcher: Fetcher, url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    // A redirect never carries a claim, a ticket call or a session header to another address.
    return await fetcher(url, { ...init, signal: controller.signal, cache: 'no-store', redirect: 'error' })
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

function scheduleRenewal (origin: string, endpointId: string, expiresAt: number, fetcher: Fetcher) {
  dropTimer(origin)
  const wait = Math.max(MIN_RENEW_MS, (expiresAt - Date.now()) * RENEW_AT)
  const timer = setTimeout(() => {
    renewals.delete(origin)
    if (!storedToken() || endpointOf(origin) !== endpointId) return
    printerSessionFor(`${origin}/`, fetcher, true).catch(() => {})
  }, wait)
  ;(timer as unknown as { unref?: () => void }).unref?.()
  renewals.set(origin, timer)
  renewVia.set(origin, fetcher)
}

async function mint (origin: string, endpointId: string, fetcher: Fetcher): Promise<string | null> {
  const account = currentAccount().id
  try {
    const claim = await fetchLanClaim(endpointId)
    if (!claim || currentAccount().id !== account) return null
    const response = await timed(fetcher, `${origin}${SESSION_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ claim: canonicalClaim(claim) })
    })
    if (response.status === 429) {
      const seconds = Number(response.headers.get('retry-after'))
      if (Number.isFinite(seconds) && seconds > 0) coolDown.set(origin, Date.now() + Math.min(seconds * 1000, MAX_RETRY_AFTER_MS))
    }
    if (!response.ok) return null
    const body = await response.json().catch(() => null)
    if (!body || typeof body.session !== 'string' || !body.session) return null
    if (currentAccount().id !== account) return null
    // expires_at is the printer's clock. A clock that is off by more than the session's whole life says nothing about it: take the
    // full life from now, and a session the printer has dropped early is replaced by the session_invalid retry.
    const printerSays = typeof body.expires_at === 'number' ? body.expires_at * 1000 : 0
    const left = printerSays - Date.now()
    const expiresAt = left > 0 && left <= SESSION_LIFETIME_MS + RENEW_BEFORE_MS ? printerSays : Date.now() + SESSION_LIFETIME_MS
    // A short life is renewed 20% before its end, not 60 s before: a life under 60 s would otherwise be re-minted on every request.
    sessions.set(origin, { token: body.session, expiresAt, account, margin: Math.min(RENEW_BEFORE_MS, (expiresAt - Date.now()) * 0.2) })
    scheduleRenewal(origin, endpointId, expiresAt, fetcher)
    return body.session
  } catch (error) {
    if ((error as { status?: number } | null)?.status === 404) coolDown.set(origin, Date.now() + NOT_MEMBER_TTL_MS)
    return null
  }
}

function usable (held: Held | undefined, margin = 0): held is Held {
  return !!held && held.account === currentAccount().id && held.expiresAt - margin > Date.now()
}

/** Whether a session could be had for `url` at all, with no network: its printer id is bound and someone is signed in. */
export function mayHaveSession (url: string): boolean {
  // KAN-12442: no claim, session or ticket ever goes to a plain address from an https page. Anyone on the network reads it
  // and anything there can pose as the printer. Sessions work over https (a secure name) or from the printer's own page.
  if (plainAddress(url)) return false
  const origin = originOf(url)
  return !!origin && !!endpointOf(origin) && !!storedToken()
}

/** Whether the record that binds `url` to a printer id still has to be loaded (signed in, once per account). */
export function needsBindings (url: string): boolean {
  const origin = originOf(url)
  return !plainAddress(url) && !!origin && !!loadBindings && !bindingsTried && !endpointOf(origin) && !!storedToken()
}

async function endpointFor (origin: string): Promise<string | undefined> {
  const known = endpointOf(origin)
  if (known || !loadBindings || bindingsTried) return known
  bindingsTried = true
  try {
    await Promise.race([loadBindings(), new Promise<void>(resolve => { setTimeout(resolve, MINT_WAIT_MS) })])
  } catch { /* no record: no session */ }
  return endpointOf(origin)
}

/**
 * The session to send to the printer at `url`, or null: send nothing, exactly as before. `renew` replaces a session
 * the printer has just refused, or one about to end.
 */
export async function printerSessionFor (url: string, fetcher: Fetcher, renew = false): Promise<string | null> {
  const origin = originOf(url)
  if (!origin || !storedToken() || plainAddress(url)) return null
  const held = sessions.get(origin)
  if (!renew && held && usable(held, held.margin)) return held.token
  const endpointId = await endpointFor(origin)
  if (!endpointId || !storedToken()) return null
  if (!(await hasGate(origin, fetcher))) return null
  if (!storedToken()) return null
  // A session still good is kept until its replacement arrives: a failed renewal does not downgrade the caller.
  const stillGood = (): string | null => (renew ? null : heldSessionFor(url))
  const again = Math.max(refused.get(origin) ?? 0, coolDown.get(origin) ?? 0)
  if (again > Date.now()) return stillGood()
  let pending = minting.get(origin)
  if (!pending) {
    // A mint begun under one account must not mark the next account refused, nor remove the mint that account began.
    const asked = currentAccount().id
    pending = mint(origin, endpointId, fetcher).then(token => {
      if (currentAccount().id !== asked) return token
      if (token) { refused.delete(origin); coolDown.delete(origin) } else refused.set(origin, Date.now() + FAILURE_TTL_MS)
      return token
    }).finally(() => { if (minting.get(origin) === pending) minting.delete(origin) })
    minting.set(origin, pending)
  }
  return (await pending) ?? stillGood()
}

/** The session held now and still good, with no network (for the axios hook and for polls). Null when none. */
export function heldSessionFor (url: string): string | null {
  const origin = originOf(url)
  const held = origin && !plainAddress(url) ? sessions.get(origin) : undefined
  return usable(held) && storedToken() ? held.token : null
}

/** printerSessionFor, but a caller that cannot wait gets null at once and the mint runs on; others wait a short while. */
async function sessionNow (url: string, fetcher: Fetcher, wait: boolean, signal?: AbortSignal | null): Promise<string | null> {
  const held = heldSessionFor(url)
  const origin = originOf(url)
  const heldNow = origin ? sessions.get(origin) : undefined
  if (held && heldNow && usable(heldNow, heldNow.margin)) return held
  if (!mayHaveSession(url)) return null
  const minted = printerSessionFor(url, fetcher)
  if (!wait) {
    minted.catch(() => {})
    return held
  }
  const limit = new Promise<null>(resolve => {
    setTimeout(() => resolve(null), MINT_WAIT_MS)
    signal?.addEventListener('abort', () => resolve(null), { once: true })
  })
  return (await Promise.race([minted, limit])) ?? heldSessionFor(url)
}

async function gateCode (response: Response): Promise<string | null> {
  if (response.status !== 401) return null
  try {
    const body = await response.clone().json()
    return typeof body?.error === 'string' ? body.error : null
  } catch {
    return null
  }
}

/**
 * `fetcher(url, init)` with the session on it when there is one; a refused session is replaced once. `wait: false`
 * (a discovery poll) never waits for a session to be minted: it sends what is held, and the mint runs in the background.
 */
export async function fetchWithSession (url: string, init: RequestInit, fetcher: Fetcher, opts: { wait?: boolean } = {}): Promise<Response> {
  // The session endpoint itself, and requests that cannot carry a header, go as they are.
  if (init.mode === 'no-cors' || url.includes(SESSION_PATH) || plainAddress(url)) return fetcher(url, init)
  const session = await sessionNow(url, fetcher, opts.wait !== false, init.signal)
  if (!session) return fetcher(url, init)
  const send = (token: string) => {
    const headers = new Headers(init.headers)
    headers.set(SESSION_HEADER, token)
    return fetcher(url, { ...init, headers, redirect: 'error' })
  }
  const response = await send(session)
  if (await gateCode(response) !== 'session_invalid') return response
  const origin = originOf(url)
  if (origin) { sessions.delete(origin); dropTimer(origin) }
  if (opts.wait === false) return response
  const fresh = await printerSessionFor(url, fetcher, true)
  return fresh ? send(fresh) : response
}

/**
 * The WebSocket address for the next open. The session itself never goes in a URL: Control asks the printer for a
 * one-shot ticket (`POST /muon/session/ws-ticket`, session in the header when there is one, none for an open guest) and
 * puts only that ticket on the upgrade as `muon_ticket=`. A ticket is used once, so every open, reconnects included,
 * asks for a fresh one. An old printer (no gate) or a refusal: the address unchanged.
 */
export async function socketUrlWithTicket (url: string, fetcher: Fetcher): Promise<string> {
  const origin = originOf(url)
  // A plain address from an https page gets no ticket call and no ticket (KAN-12442): the address goes unchanged.
  if (plainAddress(url)) return url
  // Only a printer Control knows as a Muon printer can have the gate. Any other address, a plain Moonraker, opens as it
  // always did, with no probe and no wait.
  if (!origin || !(await endpointFor(origin)) || !(await hasGate(origin, fetcher))) return url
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
    if (session && await gateCode(response) === 'session_invalid') {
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
