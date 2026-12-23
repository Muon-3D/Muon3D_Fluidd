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

/** An address by the machine it names, however it is written: a full address, or a bare host. */
const plain = (address: string) => {
  try {
    // A bare IPv6 address needs its brackets.
    const bare = /^[0-9a-f]*(:[0-9a-f.]*){2,}$/i.test(address) ? `[${address}]` : address
    return new URL(address.includes('://') ? address : `http://${bare}`).hostname.toLowerCase()
  } catch {
    return address.toLowerCase()
  }
}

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
const last = new Map<string, { id: string | null, turn: number }>()
/** Counts what is noted, so the newest of a machine's spellings is the one that counts. */
let turns = 0
/**
 * Addresses where a printer other than the one meant has named itself. It only ever withholds "Stopped": no stop is
 * held back for it. Gone once the right printer is seen there, or on another network.
 */
const named = new Set<string>()

export function noteSeen (id: string | null | undefined, address: string) {
  if (!id || !address) return
  const turn = ++turns
  for (const spelt of spellings(address)) {
    last.set(spelt, { id: id.toLowerCase(), turn })
    named.delete(spelt)
  }
}

export function noteAnotherThere (address: string) {
  if (!address) return
  const turn = ++turns
  for (const spelt of spellings(address)) {
    named.add(spelt)
    last.set(spelt, { id: null, turn })
  }
}

export const anotherNamedThere = (address: string): boolean => spellings(address).some(spelt => named.has(spelt))

/**
 * Who was last shown or named at an address, under any of its spellings, if anyone was: null too once another printer
 * has named itself there since. The spellings may only be known to be one machine after it was noted.
 */
export function knownThere (address: string): string | null {
  const noted = spellings(address).flatMap(spelt => last.get(spelt) ?? [])
  return noted.sort((a, b) => b.turn - a.turn)[0]?.id ?? null
}

export const seenThere = (id: string, address: string): boolean => !!id && knownThere(address) === id.toLowerCase()

export function forgetAddresses () {
  last.clear()
  named.clear()
}

// Another network: an address there may be anyone's.
if (typeof window !== 'undefined') {
  window.addEventListener('offline', forgetAddresses)
  window.addEventListener('online', forgetAddresses)
  ;(navigator as { connection?: EventTarget }).connection?.addEventListener?.('change', forgetAddresses)
}
