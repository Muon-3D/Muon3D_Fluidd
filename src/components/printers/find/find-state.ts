/**
 * The "Don't see your printer?" popup (KAN-9886): what it says in each state, the seven checks in the order they
 * most often fix it, and the one rule about the address. Pure, so the copy and the rules are testable.
 */

export type FindPhase = 'searching' | 'nothing' | 'found'

export type FindExtra = 'browsers' | 'address' | 'setup' | null

export interface FindCheck {
  id: string;
  title: string;
  fix: string;
  extra: FindExtra;
}

/** In storyboard order. Printers are open by default, so there is never a pairing code here. */
export const FIND_CHECKS: ReadonlyArray<FindCheck> = [
  { id: 'on', title: 'Is it on, at its home screen?', fix: "Wake it and go back to its home screen. It can't be found from a menu or during an update.", extra: null },
  { id: 'bluetooth', title: 'Bluetooth on, in a browser that can use it', fix: "Chrome and Edge can. Safari and iPhone can't: use the Muon3D app there.", extra: 'browsers' },
  { id: 'near', title: 'Within about 10 m', fix: 'Bluetooth reaches about 10 m, less through walls and floors. Move closer, then search again.', extra: null },
  { id: 'wifi', title: 'On Wi-Fi? The same network as this device', fix: "Guest and office networks often keep devices apart. Join the printer's network.", extra: null },
  { id: 'address', title: 'Try its address', fix: "Type the IP address shown on the printer's screen, under Settings › Network.", extra: 'address' },
  { id: 'locked', title: 'Locked, or on someone else’s account?', fix: 'Printers are open by default. If its owner locked it, they unlock it or remove it from their account.', extra: null },
  { id: 'setup', title: 'New or reset? Set it up', fix: 'First-time setup starts its own Wi-Fi hotspot for you to join.', extra: 'setup' }
]

/**
 * A search is running while the page scans, or while the service's nearby list is still being read. On the hosted
 * page the scan never runs (an https page cannot reach the LAN), so the nearby list is the whole search.
 */
export function searchRunning (o: { scanning: boolean, cloudChecked: boolean }): boolean {
  return o.scanning || !o.cloudChecked
}

export interface FindInput {
  /** A network search is running. */
  searching: boolean;
  /** At least one search has run (or been given up on) since the popup opened. */
  settled: boolean;
  found: number;
}

export function findPhase (i: FindInput): FindPhase {
  if (i.found > 0) return 'found'
  if (i.searching || !i.settled) return 'searching'
  return 'nothing'
}

export interface FindStatus {
  title: string;
  detail: string;
}

export function findStatus (phase: FindPhase, o: { unfinished?: string, network?: string, found?: number, names?: string[] } = {}): FindStatus {
  if (phase === 'searching') {
    return { title: 'Searching nearby and on this network…', detail: o.network ? `Bluetooth and Wi-Fi · ${o.network}` : 'Bluetooth and Wi-Fi' }
  }
  if (phase === 'found') {
    const n = o.found ?? 0
    const names = o.names ?? []
    return n === 1
      ? { title: `Found ${names[0] ?? 'a printer'}`, detail: 'On this network' }
      : { title: `Found ${n} printers`, detail: 'On this network' }
  }
  if (o.unfinished) return { title: 'Nothing found yet', detail: `${o.unfinished} Work down the checks, or search again.` }
  return { title: 'Nothing found yet', detail: 'Searched Bluetooth and this network. Work down the checks, then search again.' }
}

export type AddressCheck = { ok: true, host: string } | { ok: false, reason: 'empty' | 'name' | 'invalid' }

/** The address check takes the IP address from the printer's screen. A name such as muon.local is never the answer here. */
export function checkAddress (raw: string): AddressCheck {
  const value = raw.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')
  if (!value) return { ok: false, reason: 'empty' }
  if (/[a-z]/i.test(value)) return { ok: false, reason: 'name' }
  const parts = value.split('.')
  const valid = parts.length === 4 && parts.every(p => /^\d{1,3}$/.test(p) && Number(p) <= 255)
  return valid ? { ok: true, host: value } : { ok: false, reason: 'invalid' }
}

export function addressProblem (reason: 'empty' | 'name' | 'invalid'): string {
  if (reason === 'name') return "Use the IP address on the printer's screen, such as 192.168.1.42."
  if (reason === 'invalid') return 'That is not an IP address. It looks like 192.168.1.42.'
  return "Type the IP address from the printer's screen."
}

/** What the Bluetooth button does: open the browser's chooser, or point at the app where there is no Web Bluetooth. */
export function bluetoothAction (supported: boolean): { kind: 'search' | 'app', label: string } {
  return supported ? { kind: 'search', label: 'Search over Bluetooth' } : { kind: 'app', label: 'Get the Muon3D app' }
}
