/**
 * What "Connect locally" does for a printer (KAN-2529).
 *
 * On a page the printer served over http, Control reaches the printer itself
 * on the LAN. On the hosted https page it cannot: mixed content and Chrome's
 * local-network check stop it fetching `http://` addresses, and LAN discovery
 * never runs there. What it can do is send the person to the printer:
 *
 * 1. its own secure address (`secure_name`, KAN-2198), once a probe shows this
 *    browser reaches it;
 * 2. else the printer's own page in THIS tab (never a new one: Jack, 17 Nov),
 *    `http://<name>.local/` when its name is known, else `http://<address>/`
 *    from the addresses the Muon3D service says the printer holds on this
 *    browser's network (a top-level navigation is allowed where a fetch is not;
 *    the name is preferred because a bare address never loaded for Sloe);
 * 3. else, an address the printer itself reported (`printerSaid`, KAN-4898) even when the service's
 *    list does not show it (that list needs the printer's relay link): marked `unconfirmed`, so the
 *    caller says where it is going before leaving the page;
 * 4. else nothing, and an honest reason.
 */
import { Globals } from '@/globals'
import { isOwnHotspot, nearbyHost, type CloudNearbyPrinter } from './discovery'

/** Said when the printer is not on this browser's network, as far as anyone knows. */
export const NOT_ON_NETWORK = 'Not found on this network'

/** Said when the page, not the network, is what stops Control reaching the printer. */
export const BLOCKED_BY_PAGE = "This browser can't reach it from this page"

export type LocalRoute =
  | { kind: 'secure', name: string }
  | { kind: 'page', host: string, unconfirmed?: true }
  | { kind: 'lan' }
  | { kind: 'none', reason: string }

export interface LocalRouteInput {
  /** The page is the hosted https one. */
  hosted: boolean;
  /** The printer's address from LAN discovery, when found. */
  host: string | null;
  /** The printer's secure name from the console, when it has one. */
  secureName: string | null;
  /** The name this page is served from. */
  pageHost: string;
  /** The printer's `.local` name: one it was seen answering at, else the one its name implies. */
  mdnsHost?: string | null;
  /**
   * An address the printer itself told Control (KAN-4898): the `.local` name from its identity (over Bluetooth,
   * a connection held earlier, or a saved printer), else a LAN address it reported. Never a guess from the display
   * name. It is offered even when the service's nearby list does not show the printer (that list needs the
   * printer's relay link, which drops), but the route is then `unconfirmed`.
   */
  printerSaid?: string | null;
  /** The service's nearby entry for this printer. */
  nearby: CloudNearbyPrinter | undefined;
  /** The service's nearby list has been read. */
  nearbyChecked: boolean;
  /** An http page the browser stops reaching LAN addresses (opened by name). */
  blockedByPage: boolean;
}

/**
 * The address to open: the first the service reports that is not the printer's
 * own hotspot, unless this page is itself on that hotspot.
 */
export function openableAddr (nearby: CloudNearbyPrinter | undefined, pageHost = ''): string | null {
  if (!nearby) return null
  const addrs = nearby.localAddrs.filter(a => isOpenableAddr(a))
  if (isOwnHotspot(pageHost)) return addrs[0] ?? null
  return nearbyHost(addrs)
}

/**
 * Whether an address from the console is safe to build `http://<addr>/` from:
 * a private IPv4 address (10/8, 172.16/12, 192.168/16), or a single-label or
 * `.local` host name. Nothing with a userinfo, port, path or public address.
 * The hotspot range is allowed here and left to the caller to skip.
 */
export function isOpenableAddr (addr: unknown): addr is string {
  if (typeof addr !== 'string') return false
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(addr)
  if (m) {
    const o = m.slice(1).map(Number)
    if (o.some(x => x > 255) || m.slice(1).some(x => x.length > 1 && x.startsWith('0'))) return false
    return o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168)
  }
  if (!/^[a-z0-9-]+(\.local)?$/i.test(addr) || /^-|-$|-\.|\.-/.test(addr)) return false
  // A name the URL parser reads as a number is an IPv4 address in disguise ('3232235777', '0x08080808'):
  // only a name that comes back from the parser unchanged is a name.
  try {
    return new URL(`http://${addr}/`).hostname === addr.toLowerCase()
  } catch {
    return false
  }
}

/** The words of a name, lower case, without separators ("Newt · ead9" gives newt, ead9). */
function nameWords (name: string): string[] {
  return name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

/** The 4-character hex suffix a printer's name ends in ("Newt EAD9", "Newt · ead9"), when there is a word before it. */
function hexSuffix (words: string[]): string | null {
  const last = words[words.length - 1]
  return words.length > 1 && last && /^[0-9a-f]{4}$/.test(last) ? last : null
}

/** Whether `part` is a run of whole words inside `whole`: "newt" is in "newt ead9", never in "newton ead9". */
function holdsWords (whole: string[], part: string[]): boolean {
  for (let i = 0; i + part.length <= whole.length; i++) {
    if (part.every((w, j) => whole[i + j] === w)) return true
  }
  return false
}

/**
 * Two names contradict only when both are real names and they disagree: by the 4-character hex suffix when both have
 * one (a rename on the printer keeps it), else when neither holds the other as whole words (the suffix left out when
 * only one has it) ("Newt" and "Newt ead9"
 * agree, "Newt ead9" and "Cutter 1a2b" do not, "Newt" and "Newton 1a2b" do not). A missing name, an app name or a
 * bare address says nothing.
 */
export function namesContradict (saved: string | undefined, nearby: string | undefined, host: string): boolean {
  const a = (saved ?? '').trim().toLowerCase()
  const b = (nearby ?? '').trim().toLowerCase()
  if (!a || !b || a === host || a === 'muon3d' || a === Globals.APP_NAME.toLowerCase() || /^[\d.:]+$/.test(a) || a.endsWith('.local')) return false
  let wa = nameWords(a)
  let wb = nameWords(b)
  const sa = hexSuffix(wa)
  const sb = hexSuffix(wb)
  if (sa && sb) return sa !== sb
  // Only one has a suffix: compare the words without it.
  if (sa) wa = wa.slice(0, -1)
  if (sb) wb = wb.slice(0, -1)
  return !(holdsWords(wa, wb) || holdsWords(wb, wa))
}

/**
 * Whether a saved printer is the one the service lists beside this browser. By EndpointId when the saved entry has
 * one (any older entry may not); else by an address it was saved at that the service lists, or by its `.local` name
 * (`muon-<name>-<suffix>.local`, saved or implied by the nearby entry's name). Never by display name alone.
 */
export function savedIsBeside (s: { apiUrl: string, endpointId?: string, mdnsHost?: string, name?: string }, beside: CloudNearbyPrinter): boolean {
  if (s.endpointId) return s.endpointId.toLowerCase() === beside.printerId.toLowerCase()
  let host = ''
  try { host = new URL(s.apiUrl).hostname.toLowerCase() } catch { return false }
  if (!host) return false
  // DHCP hands an address on to another printer: a name that contradicts the nearby printer's says it is not this one.
  if (namesContradict(s.name, beside.name, host)) return false
  if (beside.localAddrs.some(a => typeof a === 'string' && a.toLowerCase() === host)) return true
  const named = mdnsHostFromName(beside.name)
  return !!named && (host === named || s.mdnsHost?.toLowerCase() === named)
}

export function localRoute (i: LocalRouteInput): LocalRoute {
  if (i.hosted) {
    if (i.secureName && i.secureName !== i.pageHost) return { kind: 'secure', name: i.secureName }
    const addr = openableAddr(i.nearby, i.pageHost)
    // Only a printer the service puts beside this browser: leaving this page for one that is elsewhere strands the person.
    const named = i.nearby && i.mdnsHost && isOpenableAddr(i.mdnsHost) ? i.mdnsHost.toLowerCase() : null
    const host = named ?? addr
    if (host) return { kind: 'page', host }
    // The printer said where it is, but the service does not put it beside this browser: offer it, marked unconfirmed.
    const said = typeof i.printerSaid === 'string' ? i.printerSaid.toLowerCase() : null
    if (said && isOpenableAddr(said) && !(isOwnHotspot(said) && !isOwnHotspot(i.pageHost))) {
      return { kind: 'page', host: said, unconfirmed: true }
    }
    // The service's list was read and the printer is not beside this browser (or has
    // no usable address): not found. Not read yet: the page is why it cannot be told.
    return { kind: 'none', reason: i.nearbyChecked ? NOT_ON_NETWORK : BLOCKED_BY_PAGE }
  }
  if (i.host) return { kind: 'lan' }
  return { kind: 'none', reason: i.blockedByPage ? BLOCKED_BY_PAGE : NOT_ON_NETWORK }
}

/**
 * The `.local` name a printer's display name implies: its hostname is
 * `muon-<name>-<suffix>` ("Sloe b26d", "Boxwood · 367A", "muon-sloe-b26d").
 * Null for a name that is not that shape: an owner's rename ("Living Room") has no such host, and the suffix
 * is hex. A name the printer reports itself (`mdnsHost`) is always preferred over this guess.
 */
export function mdnsHostFromName (name: string | null | undefined): string | null {
  const m = /^\s*(?:muon[\s_-]+)?([a-z]+)[\s_·.-]+([0-9a-f]{4})\s*$/i.exec(name ?? '')
  return m ? `muon-${m[1].toLowerCase()}-${m[2].toLowerCase()}.local` : null
}
