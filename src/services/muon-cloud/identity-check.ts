/**
 * Which printer answered (KAN-9809). An address, a name, a saved entry or a list row says which printer the person
 * meant; only the printer itself says which one it is, at `/server/muon/identity` (its EndpointId). Two laptop
 * hotspots hand out the same 192.168.137.x, so on 10 Dec "Newt" opened Smew: the address was right and the printer
 * behind it was not.
 *
 * Every open a person starts where an address is the way in (a saved address, a secure name, a typed address) goes
 * through a check built on this file: the identity is read before anything is torn down (activate.ts), and a different
 * printer is stopped before its page is shown. Not covered yet: a page reload or socket reconnect that goes back to the
 * saved address by itself (init.ts, reconnect.ts); that is its own ticket. The Print to printers LAN route asks the same
 * question before a file goes to an address. The relay and Bluetooth need no such read: the relay dials the EndpointId's own key
 * and a Bluetooth device is chosen by that id, so no other printer can answer there. A printer that gives no id (an
 * older image), or a question nothing answers, is never called a mismatch: there is nothing to hold it to.
 */
import { lanFetch, lookingAgain } from './discovery'
import { provesItself } from './ways-in'
import { noteSeen } from '@/services/control/connection-proof'

/** The one line the person reads when the printer behind an address is not the one they picked. */
export const DIFFERENT_PRINTER_LINE = 'This address now reaches a different printer.'

export type IdentityVerdict =
  /** `refused`: something at a plain address answered 401 or 403 and would not say who it is (KAN-12442). */
  /** `cannot`: it answered that it has no identity to give (an older version, or no such route). */
  /** `foundName`: what it calls itself, where it gave no id with it. That says who it is not, and never who it is. */
  | { verdict: 'match' | 'unknown' | 'refused', cannot?: boolean, foundName?: string }
  | { verdict: 'mismatch', foundId: string, foundName: string | null }

const norm = (v: unknown): string => (typeof v === 'string' ? v.trim().toLowerCase() : '')

/** The ids worth holding a printer to: non-empty, lower-cased, no repeats. */
export function wantedIds (ids: ReadonlyArray<string | null | undefined>): string[] {
  const out: string[] = []
  for (const id of ids) {
    const n = norm(id)
    if (n && !out.includes(n)) out.push(n)
  }
  return out
}

/** What `/server/muon/identity` says against the ids expected. Pure. */
export function compareIdentity (identity: unknown, expected: ReadonlyArray<string | null | undefined>): IdentityVerdict {
  const want = wantedIds(expected)
  if (!want.length || !identity || typeof identity !== 'object') return { verdict: 'unknown' }
  const i = identity as Record<string, unknown>
  const found = norm(i.endpoint_id)
  if (want.includes(found)) return { verdict: 'match' }
  const name = [i.display, i.name].find((n): n is string => typeof n === 'string' && n.trim() !== '')?.trim()
  if (!found) return { verdict: 'unknown', ...(name ? { foundName: name } : {}) }
  return { verdict: 'mismatch', foundId: found, foundName: name ?? null }
}

const ASK_MS = 4000

export { provesItself }

/**
 * Whether a refusal (or an asked-for sign-in) from `apiUrl` is the word of the printer with id `id` (KAN-12442). The old
 * address of a printer can be any device's by now. With no id to hold it to, it is taken as it always was.
 */
export async function refusalIsIts (apiUrl: string, id: string | null | undefined): Promise<boolean> {
  if (!wantedIds([id]).length || provesItself(apiUrl)) return true
  const its = (await verifyLocalIdentity(apiUrl, [id])).verdict === 'match'
  // It has named itself there, for where its stop may go (KAN-13648).
  if (its) noteSeen(id, apiUrl)
  return its
}

/**
 * Asks the printer at `apiUrl` who it is, with no credentials and no redirects, and compares. Nothing from the Muon3D
 * account is sent. A failure to read is 'unknown', as from an older printer with no identity to give. A 401 or 403 from
 * a plain address is 'refused': any device handed the address can answer that, so it is no printer's word about anyone's
 * access (KAN-12442). Not so at a secure name, where the certificate says who answers, nor from the printer whose own
 * page this is.
 */
export async function verifyLocalIdentity (apiUrl: string, expected: ReadonlyArray<string | null | undefined>, timeout = ASK_MS, headers?: Record<string, string>, signal?: AbortSignal): Promise<IdentityVerdict> {
  if (!wantedIds(expected).length) return { verdict: 'unknown' }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  const cancel = () => controller.abort()
  signal?.addEventListener('abort', cancel)
  try {
    const response = await lanFetch(`${apiUrl.replace(/\/+$/, '')}/server/muon/identity`, {
      mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: controller.signal, ...(headers ? { headers } : {})
    })
    if (response.status === 404) return { verdict: 'unknown', cannot: true }
    if (!response.ok) return { verdict: [401, 403].includes(response.status) && !provesItself(apiUrl) ? 'refused' : 'unknown' }
    const body = await response.json()
    return compareIdentity(body?.result ?? body, expected)
  } catch {
    return { verdict: 'unknown' }
  } finally {
    signal?.removeEventListener('abort', cancel)
    clearTimeout(timer)
  }
}

/**
 * Who answers at a plain `ws://` address the socket is about to go back to (KAN-12442): a dropped socket is retried for as
 * long as the page is open, and its address can become another printer's meanwhile. An answer that names no printer is
 * not the one wanted. With no id to hold it to, nothing can be said and it goes back as before.
 */
export async function whoIsAt (socketUrl: string, id: string | null | undefined, timeout = ASK_MS): Promise<{ who: 'same' | 'silent' } | { who: 'different', identity: unknown }> {
  if (!wantedIds([id]).length) return { who: 'same' }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    const response = await lanFetch(`${new URL(socketUrl).origin.replace(/^ws/, 'http')}/server/muon/identity`, {
      mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: controller.signal
    })
    if (!response.ok) return { who: 'silent' }
    const body = await response.json()
    const identity = body?.result ?? body
    return compareIdentity(identity, [id]).verdict === 'match' ? { who: 'same' } : { who: 'different', identity }
  } catch {
    return { who: 'silent' }
  } finally {
    clearTimeout(timer)
  }
}

/** The line for the person: what happened, who answered, and that the search runs again. */
export function mismatchLine (label: string, foundName: string | null): string {
  // Two printers can carry one name (a second M1 given the same name): the id told them apart, the person cannot.
  const sameName = !!foundName && sameLabel(foundName, label)
  const who = sameName
    ? ` Another printer also called ${label} answered instead of the one you picked.`
    : foundName ? ` ${foundName} answered instead of ${label}.` : ''
  return `${DIFFERENT_PRINTER_LINE}${who}${lookingAgain(label)}`
}

const sameLabel = (a: string, b: string): boolean => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase()
