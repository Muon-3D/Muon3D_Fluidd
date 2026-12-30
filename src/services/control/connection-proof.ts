/** Which printer was last shown or named at each address (KAN-13215), for where a stop may still go. */

import { idText } from '@/services/muon-cloud/ids'
import { forgetFailed } from '@/services/muon-cloud/secure-tries'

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
export const spellings = (address: string) => [...new Set([address, ...aliasesOf(address)].map(plain))]

/**
 * Who was last to show or name itself at an address since this page last changed network. Good enough to send that
 * printer's stop there when it is silent or locked; never enough to call it stopped.
 */
const last = new Map<string, { id: string | null, named: string | null, turn: number }>()
/** Counts what is noted, so the newest of a machine's spellings is the one that counts. */
let turns = 0

export function noteSeen (id: string | null | undefined, address: string) {
  if (!id || !address) return
  // Anything that answers by its id puts an earlier failure to reach it in doubt.
  // For words only: it is called from inside the stop's ways, and may never cost them.
  try { forgetFailed(id) } catch (error) { console.error('Emergency stop: an earlier failure could not be forgotten', error) }
  const turn = ++turns
  for (const spelt of spellings(address)) {
    last.set(spelt, { id: idText(id), named: idText(id), turn })
  }
}

/** `id`: the one it named itself as. An answer with none leaves standing who named itself there last. */
export function noteAnotherThere (address: string, id?: string | null) {
  if (!address) return
  const named = idText(id).trim() || namedLast(address)
  const turn = ++turns
  for (const spelt of spellings(address)) last.set(spelt, { id: null, named, turn })
}

const newest = (address: string) => spellings(address).flatMap(spelt => last.get(spelt) ?? []).sort((a, b) => b.turn - a.turn)[0]

type Hears = (address: string, id: string | null, name?: string | null) => void
/** The stops under way: who names itself at an address counts for them, whoever on this page heard it (KAN-14331). */
const hearing = new Set<Hears>()
/** `hears` is told of every name from now on. Returns what ends that. */
export function hearNames (hears: Hears): () => void {
  hearing.add(hears)
  return () => { hearing.delete(hears) }
}
/** The printer `id`, or one with a name and no id, has said so at `address`: over the page's own connection, or when the page asked there. */
export function noteNamed (address: string, id: string | null, name?: string | null) {
  for (const hears of [...hearing]) {
    try { hears(address, id, name) } catch (error) { console.error('Emergency stop: who named itself at the address could not be noted', error) }
  }
}

/** Who was heard at a connection's address right after it opened, for a page that kept it (after-open.ts). */
const kept = new WeakMap<object, string>()
export const noteKept = (connection: object, id: string) => { kept.set(connection, idText(id)) }
export const keptFor = (connection: object): string | undefined => kept.get(connection)

/** The id of the last printer that named itself at an address, whichever it was. */
export const namedLast = (address: string): string | null => newest(address)?.named ?? null

/**
 * Who was last shown or named at an address, under any of its spellings, if anyone was: null too once another printer
 * has named itself there since. The spellings may only be known to be one machine after it was noted.
 */
export function knownThere (address: string): string | null {
  return newest(address)?.id ?? null
}

/** Whether anything was heard at an address since this page last changed network: a name, or only that another was there. */
export const heardThere = (address: string): boolean => !!newest(address)

export const seenThere = (id: string, address: string): boolean => !!id && knownThere(address) === idText(id)

/** Counts the networks this page has been on: what was learned on one says nothing on the next. */
let network = 0
export const networkNow = () => network

export function forgetAddresses () {
  last.clear()
  network += 1
}

// Another network: an address there may be anyone's.
if (typeof window !== 'undefined') {
  window.addEventListener('offline', forgetAddresses)
  window.addEventListener('online', forgetAddresses)
  ;(navigator as { connection?: EventTarget }).connection?.addEventListener?.('change', forgetAddresses)
}
