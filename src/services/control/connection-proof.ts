/**
 * Which connections have shown which printer is at their other end (KAN-13215): marked when the printer said so after
 * that connection opened. A new connection starts unmarked, and an empty id is never a match.
 */
const proven = new WeakMap<object, string>()

export function markProven (connection: object, id: string | null | undefined) {
  if (id) proven.set(connection, id.toLowerCase())
}

export function isProven (connection: object | null | undefined, id: string | null | undefined): boolean {
  return !!connection && !!id && proven.get(connection) === id.toLowerCase()
}

/**
 * Addresses where the printer itself has been seen since this page last changed network, with no other printer answering
 * there since. Good enough to send a stop there when it is silent or locked; never enough to call it stopped.
 */
const seen = new Set<string>()
const at = (id: string, address: string) => `${id.toLowerCase()}|${address.replace(/\/+$/, '').toLowerCase()}`

export function noteSeen (id: string | null | undefined, address: string) {
  if (id && address) seen.add(at(id, address))
}

export function noteAnotherThere (id: string | null | undefined, address: string) {
  if (id && address) seen.delete(at(id, address))
}

export const seenThere = (id: string, address: string): boolean => !!id && seen.has(at(id, address))

export const forgetSeen = () => seen.clear()

// Another network: an address there may be anyone's.
if (typeof window !== 'undefined') {
  window.addEventListener('offline', forgetSeen)
  window.addEventListener('online', forgetSeen)
  ;(navigator as { connection?: EventTarget }).connection?.addEventListener?.('change', forgetSeen)
}
