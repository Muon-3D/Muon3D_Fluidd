/**
 * The person's "Connect anyway" (KAN-13413): the one thing that lets this https page open a printer without encryption.
 *
 * It is kept as short as it can be: for one printer, at the addresses it had when the button was pressed, in this tab,
 * for at most an hour. It ends sooner when the network changes under the page, and when the printer opens securely. A
 * printer that is open that way stays open: the choice is asked for again only where something would be opened anew.
 *
 * Imports nothing, so the emergency stop's modules can hold it. The stop never asks here.
 */

/** How long one "Connect anyway" counts, for a reload or a way back to the printer. */
export const PLAIN_FOR_MS = 60 * 60_000
/** How long the printer that is open without encryption may be opened again after its connection was let go of. */
const RESUME_MS = 60_000

const KEY = 'muon.plainChoice'

interface Choice {
  at: number;
  /** Null until the first open that used it. */
  hosts: string[] | null;
  /** The printer that answered there, once one has said who it is: the choice is over with that one, whatever it is kept under. */
  by?: string;
  /** The service saw the printer on this device's network then. */
  listed?: boolean;
}

/** This tab's copy: sessionStorage may be shut. */
const kept = new Map<string, Choice>()
/** Presses no open has used yet. */
const pressed = new Set<string>()

try {
  // An older key that nothing reads.
  localStorage.removeItem('muon.plainChosen')
} catch { /* no storage: nothing was kept */ }

const norm = (key: string) => key.toLowerCase()

/** What a choice is kept under: the printer's id, or its address where no id is known. */
export const plainKey = (id: string | null | undefined, host: string | null | undefined): string => norm(id || `host ${host ?? ''}`)

/** The host of an address as the choice keeps it: no port, no brackets. Null for what is no address. */
export function hostName (apiUrl: string): string | null {
  try { return new URL(apiUrl).hostname.replace(/^\[(.*)\]$/, '$1').toLowerCase() || null } catch { return null }
}

function stored (): Record<string, Choice> {
  try {
    const all = JSON.parse(sessionStorage.getItem(KEY) ?? '{}')
    return all && typeof all === 'object' ? all : {}
  } catch { return {} }
}

function write (key: string, choice: Choice | null) {
  if (choice) kept.set(key, choice)
  else kept.delete(key)
  try {
    const all = stored()
    if (choice) all[key] = choice
    else delete all[key]
    sessionStorage.setItem(KEY, JSON.stringify(all))
  } catch { /* no storage: a reload asks again */ }
}

function choiceFor (key: string, now = Date.now()): Choice | null {
  const choice = kept.get(norm(key)) ?? stored()[norm(key)]
  if (!choice || typeof choice.at !== 'number') return null
  // A clock set back ends it too.
  if (now - choice.at >= PLAIN_FOR_MS || now < choice.at) return null
  return Array.isArray(choice.hosts) || choice.hosts === null ? choice : null
}

/** The button was pressed. Only a press on a button that said so ever calls this, never an address remembered. */
export function allowPlain (key: string) {
  pressed.add(norm(key))
  write(norm(key), { at: Date.now(), hosts: null })
}

/** Whether this open is the one the button was just pressed for. True once. */
export const takePress = (key: string): boolean => pressed.delete(norm(key))

/** Whether the person's choice holds for this printer now, and at `host` when one is given. */
export function plainChosen (key: string, host?: string | null): boolean {
  const choice = choiceFor(key)
  return !!choice && (!host || !choice.hosts || choice.hosts.includes(host.toLowerCase()))
}

/**
 * Those of `hosts` the choice holds for. The first open that uses it ties it to where the printer is now. `listed`:
 * whether the service sees the printer on this device's network, null when it was not asked. A printer it saw then and
 * does not see now is on another network than this device, so the choice is over.
 */
export function plainHosts (key: string, hosts: ReadonlyArray<string>, listed: boolean | null = null): string[] {
  const choice = choiceFor(key)
  if (!choice) return []
  if (choice.listed && listed === false) {
    forgetPlain(key)
    return []
  }
  const here = hosts.map(h => h.toLowerCase())
  if (!choice.hosts) write(norm(key), { ...choice, hosts: here, listed: !!listed })
  return choice.hosts ? here.filter(h => choice.hosts!.includes(h)) : here
}

/** The same choice under the printer's id, once the printer at that address has said which one it is. */
export function carryPlain (from: string, to: string) {
  const choice = choiceFor(from)
  if (choice && norm(from) !== norm(to)) write(norm(to), choice)
}

/** The printer `id` is the one the choice under `key` opened. */
export function notePlainBy (key: string, id: string) {
  const choice = choiceFor(key)
  if (choice) write(norm(key), { ...choice, by: norm(id) })
}

/** Every choice that opened the printer `id` is over, those kept under an address too. */
export function forgetPlainOf (id: string) {
  for (const [key, choice] of [...Object.entries(stored()), ...kept]) if (choice?.by === norm(id)) forgetPlain(key)
}

/** The printer was open at `host` without encryption and its connection is made again: a minute more, there only. */
export function resumePlain (key: string, host: string) {
  if (plainChosen(key, host)) return
  kept.set(norm(key), { at: Date.now() - PLAIN_FOR_MS + RESUME_MS, hosts: [host.toLowerCase()] })
}

/** It opened securely, or is no longer where it was chosen for: the choice is over. */
export function forgetPlain (key: string | null | undefined) {
  if (!key) return
  pressed.delete(norm(key))
  write(norm(key), null)
}

/** The network under the page changed: a choice was for the one before. */
export function forgetEveryPlain () {
  pressed.clear()
  kept.clear()
  try {
    sessionStorage.removeItem(KEY)
  } catch { /* nothing kept */ }
}

if (typeof window !== 'undefined') {
  window.addEventListener('offline', forgetEveryPlain)
  window.addEventListener('online', forgetEveryPlain)
}

/** For tests: forgets what this tab learned, as a new page would. */
export function forgetPlainMemory () {
  pressed.clear()
  kept.clear()
}
