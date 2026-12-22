/**
 * The LAN addresses Control has learned for a printer (KAN-6743), kept in this browser: the address it last connected
 * by, and the ones the printer reported over any session (Bluetooth, the socket: `machine.system_info` network).
 * The service's nearby list can lack a printer (a reset one, or a network whose public address differs); a known
 * address still lets the in-place direct connect start. Only private addresses are kept, and every one is still
 * checked against the printer's own identity before it is trusted (direct-address.ts).
 */
import { isOwnHotspot, isPrivateAddress } from './private-address'
import { plainUrl, waysIn } from './ways-in'

const KEY = 'muonKnownLanAddrs'
const MAX_PER_PRINTER = 4

function read (): Record<string, string[]> {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function knownAddresses (id: string | null | undefined): string[] {
  if (!id) return []
  const list = read()[id.toLowerCase()]
  return Array.isArray(list) ? list.filter(a => isPrivateAddress(a) && !isOwnHotspot(a)) : []
}

/** Newest first; the printer's own hotspot and anything not private is never kept. */
export function rememberAddresses (id: string | null | undefined, addrs: ReadonlyArray<unknown>) {
  if (!id) return
  const fresh = addrs.filter((a): a is string => isPrivateAddress(a) && !isOwnHotspot(a)).map(a => a.toLowerCase())
  if (!fresh.length) return
  try {
    const all = read()
    const key = id.toLowerCase()
    all[key] = [...fresh, ...(all[key] ?? [])].filter((a, i, l) => l.indexOf(a) === i).slice(0, MAX_PER_PRINTER)
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch { /* no storage: nothing is remembered */ }
}

/** An address that turned out to be another printer's: gone from this printer's list (KAN-9809). */
export function forgetAddress (id: string | null | undefined, addr: string | null | undefined) {
  if (!id || !addr) return
  try {
    const all = read()
    const key = id.toLowerCase()
    if (!Array.isArray(all[key])) return
    all[key] = all[key].filter(a => a !== addr.toLowerCase())
    if (!all[key].length) delete all[key]
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch { /* no storage: nothing was remembered */ }
}

/** The IPv4 addresses in a printer's reported network interfaces (`machine.system_info`). */
export function addressesOfNetwork (network: Record<string, { ip_addresses?: Array<{ family?: string, address?: string }> }> | undefined | null): string[] {
  const out: string[] = []
  for (const entry of Object.values(network ?? {})) {
    for (const a of entry?.ip_addresses ?? []) if (a.family === 'ipv4' && a.address) out.push(a.address)
  }
  return out
}

const hostnameOf = (url: string): string | null => {
  try { return new URL(url).hostname } catch { return null }
}

/**
 * Every plain way in to a printer that this browser knows (KAN-12442), best first: its own `.local` name, which follows
 * it when its address moves (kept with the saved entry, or implied by a name it goes by), then where the service lists it
 * now, and where it was saved, seen or last connected.
 */
export function plainWays (o: {
  id: string | null | undefined;
  saved?: ReadonlyArray<{ apiUrl: string, name?: string, mdnsHost?: string }>;
  /** The service's nearby entry for it. */
  beside?: { name?: string, localAddrs?: string[] } | null;
  names?: ReadonlyArray<string | null | undefined>;
  hosts?: ReadonlyArray<string | null | undefined>;
}): string[] {
  const saved = o.saved ?? []
  return waysIn({
    names: [...saved.map(s => s.mdnsHost?.replace(/\.local\.?$/i, '')), ...(o.names ?? []), o.beside?.name, ...saved.map(s => s.name)],
    hosts: [...saved.map(s => s.mdnsHost), ...(o.beside?.localAddrs ?? []), ...(o.hosts ?? []), ...saved.map(s => hostnameOf(s.apiUrl)), ...knownAddresses(o.id)]
  })
}

/**
 * The printer's own page, for the person to open themselves. Where the service lists it now, else its `.local` name;
 * after it was `lost` (asked everywhere, and silent) the name, which is the one that follows it.
 */
export function plainPage (ways: string[], beside: { localAddrs?: string[] } | null | undefined, lost: boolean): string | null {
  const listed = waysIn({ hosts: beside?.localAddrs ?? [] })[0]
  const host = lost ? ways[0] : listed ?? ways[0]
  return host ? `${plainUrl(host)}/` : null
}
