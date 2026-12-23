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

const plain = (address: string) => address.replace(/\/+$/, '').toLowerCase()

/** Other spellings of the same machine's address, as far as Control knows them: its network name and the number behind it. */
let aliasesOf: (address: string) => string[] = () => []
export function useAliases (known: (address: string) => string[]) {
  aliasesOf = known
}
const spellings = (address: string) => [...new Set([address, ...aliasesOf(address)].map(plain))]

/**
 * Who was last to show or name itself at an address since this page last changed network. Good enough to send that
 * printer's stop there when it is silent or locked; never enough to call it stopped.
 */
const last = new Map<string, string>()
/** Addresses where a printer other than the one meant has named itself, for as long as the page is open. */
const named = new Set<string>()

export function noteSeen (id: string | null | undefined, address: string) {
  if (!id || !address) return
  for (const spelt of spellings(address)) last.set(spelt, id.toLowerCase())
}

export function noteAnotherThere (address: string) {
  if (!address) return
  for (const spelt of spellings(address)) {
    named.add(spelt)
    last.delete(spelt)
  }
}

export const anotherNamedThere = (address: string): boolean => spellings(address).some(spelt => named.has(spelt))

export const seenThere = (id: string, address: string): boolean => !!id && spellings(address).some(spelt => last.get(spelt) === id.toLowerCase())

export const forgetSeen = () => last.clear()

/** Everything held about addresses: a fresh page. */
export function forgetAddresses () {
  last.clear()
  named.clear()
}

/** Connections opened after an earlier one to the same address had been open: its printer may have changed. */
const again = new WeakSet<object>()
export const markReconnected = (connection: object) => { again.add(connection) }
export const isReconnected = (connection: object): boolean => again.has(connection)

// Another network: an address there may be anyone's.
if (typeof window !== 'undefined') {
  window.addEventListener('offline', forgetSeen)
  window.addEventListener('online', forgetSeen)
  ;(navigator as { connection?: EventTarget }).connection?.addEventListener?.('change', forgetSeen)
}
