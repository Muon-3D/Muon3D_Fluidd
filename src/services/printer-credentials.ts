import { PRODUCT_FULL } from '@/services/suite/product-name'
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]']

/** HTTPS and browser loopback only. The printer's open HTTP page needs no credentials. */
export function allowsCredentials (location = globalThis.location): boolean {
  return !location || location.protocol === 'https:' || LOOPBACK.includes(location.hostname)
}

/**
 * Whether `url` is a printer's plain address as seen from an https page (KAN-12442). The page is encrypted, so what it
 * holds and what a person types into it look safe; what it sends there is not. Anyone on the network can read it, and
 * anything there can pose as the printer: its EndpointId is public, so the identity check finds a printer that moved,
 * and never proves who answers. So no secret goes to one, in a header, a body, a query or a socket's address.
 * False on a printer's own http page, which has its own rules (`allowsCredentials`).
 */
export function plainAddress (url: string | null | undefined, page: Pick<Location, 'protocol' | 'href'> = globalThis.location): boolean {
  if (!url || page?.protocol !== 'https:') return false
  try {
    const target = new URL(url, page.href)
    return ['http:', 'ws:'].includes(target.protocol) && !LOOPBACK.includes(target.hostname)
  } catch {
    return false
  }
}

/** Whether this page may sign in to the printer at `url`, or send it a sign-in it holds. */
export function allowsCredentialsTo (url: string | null | undefined): boolean {
  return allowsCredentials() && !plainAddress(url)
}

/** Said instead of sending a secret to a plain address. */
export const PLAIN_NO_SECRETS = `${PRODUCT_FULL} is connected to this printer without encryption, so it won't send a password or key from here. ` +
  "Do this on the printer's screen, or link the printer to your account."

export class PlainAddressRefused extends Error {
  constructor () {
    super(PLAIN_NO_SECRETS)
    this.name = 'PlainAddressRefused'
  }
}

/** What a secret is called in anything Control sends a printer: sign-ins, Wi-Fi and hotspot keys, claims, one-time codes. */
const SECRET_NAME = /pass(?:word|phrase|code|wd)|(?:^|_)psk$|secret|api_?key|credential|^claim$|(?:^|_)token$|^otp$|one_?time/i

/** Whether `value` holds a named secret, at any depth: an object, a form, a query, or JSON text of one. */
export function carriesSecret (value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || value === undefined) return false
  if (typeof value === 'string') {
    if (!/^\s*[[{]/.test(value)) return false
    try { return carriesSecret(JSON.parse(value), depth + 1) } catch { return false }
  }
  if (typeof value !== 'object') return false
  if (Array.isArray(value)) return value.some(v => carriesSecret(v, depth + 1))
  const entries: Array<[string, unknown]> = value instanceof FormData || value instanceof URLSearchParams
    ? [...(value as unknown as Iterable<[string, unknown]>)]
    : Object.entries(value)
  return entries.some(([name, v]) => (SECRET_NAME.test(name) && (typeof v === 'string' || typeof v === 'number') && v !== '') ||
    (typeof v === 'object' && carriesSecret(v, depth + 1)))
}

/** Moonraker's own sign-in endpoints that take a secret, or hand one out to be sent back. */
const SIGN_IN_PATHS = /\/access\/(?:login|refresh_jwt|api_key|oneshot_token|user\/password)\/?$/

interface OutgoingRequest {
  baseURL?: string;
  url?: string;
  params?: unknown;
  data?: unknown;
  auth?: unknown;
  withCredentials?: boolean;
  headers?: { delete?: (name: string) => unknown };
}

/**
 * The last look at a request before it leaves, for every client that talks to the open printer. To a plain address it
 * goes without any sign-in, and one that is about a secret does not go at all.
 */
export function guardPlainRequest (request: OutgoingRequest): void {
  const url = /^[a-z][a-z\d+.-]*:\/\//i.test(request.url ?? '')
    ? request.url!
    : `${(request.baseURL ?? '').replace(/\/+$/, '')}/${(request.url ?? '').replace(/^\/+/, '')}`
  if (!plainAddress(url)) return
  for (const name of ['Authorization', 'X-Api-Key', 'X-Muon-Session', 'Cookie']) request.headers?.delete?.(name)
  request.auth = undefined
  request.withCredentials = false
  const target = new URL(url, globalThis.location.href)
  if (SIGN_IN_PATHS.test(target.pathname) || carriesSecret(target.searchParams) || carriesSecret(request.params) || carriesSecret(request.data)) {
    throw new PlainAddressRefused()
  }
}

function removeMatching (store: Storage, pattern: RegExp) {
  for (let i = store.length - 1; i >= 0; i--) {
    const key = store.key(i)
    if (key && pattern.test(key)) store.removeItem(key)
  }
}

export function scrubPrinterCredentials () {
  if (allowsCredentials()) return
  // A denied storage API must not prevent cleanup of another store or offline setup.
  try { removeMatching(localStorage, /^(?:user|refresh)-token-(?:[a-f0-9]{32})?$/i) } catch { /* blocked */ }
  try {
    removeMatching(sessionStorage, /^muon3d\.foreign\.secret\.|^muon\.slice\.sign-in$|^muon3d-web-slicer:sign-in(?:-answer)?$/)
  } catch { /* blocked */ }
}
