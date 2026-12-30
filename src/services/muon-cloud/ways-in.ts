/**
 * The ways this page may reach a printer over plain http on its own network (KAN-12442), and which one is it.
 *
 * An address is where a printer was. A printer with no certificate has no secure name, so when its address moves the
 * service has nothing fresher to give than its new address, and the printer's own `.local` name is the one thing that
 * follows it. All the ways known are asked at once, and only the printer that names itself as the one wanted counts:
 * another printer that was handed the old address is never taken for it (KAN-9809).
 *
 * Its own module, with nothing from discovery.ts, which uses it.
 */
import { isOwnHotspot, isPrivateAddress } from './private-address'
import i18n from '@/plugins/i18n'
import { isPrinterSecureOrigin } from '@/services/secure-origin'

/**
 * Whether the https page may ask a printer at its plain `http://` address. On since KAN-12442, for a printer that has
 * no secure name to use. Measured in Chrome 156 and 159, 22 Dec 2026, from an https page with local network access
 * granted: `fetch` and XHR to a private address or a `.local` name are answered and the tab KEEPS its lock; a `ws://`
 * socket opens and the tab LOSES it, even when refused or failing (Chromium 156, Chrome 159). So a read may run by itself
 * once access is granted, and a socket is opened only for the person's own click, or for a printer they already opened
 * this way (I-133, KAN-9478).
 */
export const directHttp = { fromHttps: true }

/** The first Chromium with Local Network Access's permission and `targetAddressSpace` (Chrome and Edge 142). */
const LNA_MIN_MAJOR = 142

/**
 * Whether this browser can reach a private address from an https page at all: it has `targetAddressSpace` on a
 * request, or is Chrome/Edge new enough to have Local Network Access. Safari, older Firefox and iOS browsers have
 * neither, and are not tried.
 */
export function lnaSupported (): boolean {
  if (typeof location === 'undefined' || location.protocol !== 'https:') return false
  if (!directHttp.fromHttps) return false
  try {
    if (typeof Request !== 'undefined' && 'targetAddressSpace' in Request.prototype) return true
  } catch { /* fall through to the version check */ }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  if (/CriOS|EdgiOS|FxiOS|Firefox/.test(ua)) return false
  const m = /\b(?:Chrome|Edg)\/(\d+)/.exec(ua)
  return !!m && Number(m[1]) >= LNA_MIN_MAJOR
}

/**
 * The `.local` name a printer's display name implies: its hostname is
 * `muon-<name>-<suffix>` ("Sloe b26d", "Boxwood · 367A", "muon-sloe-b26d"), the rule MuonOS sets it by
 * (muon-name-derive.sh, `Muon-<word>-<4 hex>`).
 * Null for a name that is not that shape: an owner's rename ("Living Room") has no such host, and the suffix
 * is hex. A name the printer reports itself (`mdnsHost`) is always preferred over this guess.
 */
export function mdnsHostFromName (name: string | null | undefined): string | null {
  const m = /^\s*(?:muon[\s_-]+)?(?:m\d+-)?([a-z]+)[\s_·.-]+([0-9a-f]{4})\s*$/i.exec(name ?? '')
  return m ? `muon-${m[1].toLowerCase()}-${m[2].toLowerCase()}.local` : null
}

/** One printer's own `.local` name. Never `muon3d.local`, the name every printer answers to. */
function isMdnsHost (host: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.local$/.test(host) && host !== 'muon3d.local'
}

/** `http://` and the host: an IPv6 address in brackets. */
export function plainUrl (host: string): string {
  return `http://${/^[0-9a-f:]+$/i.test(host) && host.split(':').length > 2 ? `[${host}]` : host}`
}

/** Whether an answer from `apiUrl` is that printer's without asking: a certificate, or the origin that served this page. */
export function provesItself (apiUrl: string): boolean {
  try {
    const url = new URL(apiUrl, globalThis.location.href)
    return url.protocol === 'https:' || url.origin === globalThis.location.origin
  } catch {
    return false
  }
}

/** At most this many are asked at once. */
const MAX_WAYS = 8

/**
 * The hosts worth asking for one printer, no repeats: its `.local` name (given, or implied by a name it goes by), and
 * the private addresses it was seen at. Never a public address or name, nor a printer's own hotspot address.
 */
export function waysIn (known: { hosts: ReadonlyArray<unknown>, names?: ReadonlyArray<string | null | undefined> }): string[] {
  const out: string[] = []
  for (const way of [...(known.names ?? []).map(mdnsHostFromName), ...known.hosts]) {
    if (typeof way !== 'string') continue
    const host = way.toLowerCase().replace(/^\[(.*)\]$/, '$1').replace(/\.$/, '')
    if ((isMdnsHost(host) || (isPrivateAddress(host) && !isOwnHotspot(host))) && !out.includes(host)) out.push(host)
  }
  return out.slice(0, MAX_WAYS)
}

export interface Answer { host: string, identity: unknown }

export interface FirstMatch {
  /** The first host where the printer wanted answered, or null. */
  found: Answer | null;
  /** Hosts where another printer answered. */
  others: Answer[];
}

/**
 * Asks every host at once who it is and settles on the first that `isIt`, without waiting for the rest: a stale address
 * takes its whole time limit to fail. The others are abandoned. Null once all have answered or failed.
 *
 * `holdMs`: a `.local` name that matches is held that long for a numeric address to match instead. Chrome on Windows can
 * wait 6 s to look a `.local` name up, for every request to it (KAN-13896).
 */
export function firstMatch (hosts: string[], ask: (host: string, signal: AbortSignal) => Promise<unknown>, isIt: (identity: unknown) => boolean, holdMs = 0): Promise<FirstMatch> {
  const controller = new AbortController()
  const others: Answer[] = []
  return new Promise(resolve => {
    let left = hosts.length
    let byName: Answer | null = null
    let held: ReturnType<typeof setTimeout> | undefined
    const settle = (found: Answer | null) => {
      clearTimeout(held)
      resolve({ found, others: [...others] })
      controller.abort()
    }
    if (!left) return settle(null)
    for (const host of hosts) {
      ask(host, controller.signal).then(identity => {
        if (!isIt(identity)) others.push({ host, identity })
        else if (!holdMs || !host.toLowerCase().endsWith('.local')) settle({ host, identity })
        else if (!byName) {
          byName = { host, identity }
          held = setTimeout(settle, holdMs, byName)
        }
      }).catch(() => { /* nothing there, or nothing a printer says */ }).then(() => {
        if (--left === 0) settle(byName)
      })
    }
  })
}

/**
 * The one line for a browser whose only way in on this network is the secure name (no Local Network Access: Safari,
 * Firefox), for a printer Muon3D cannot carry, when that name does not answer (KAN-9748).
 */
export function noWayHereLine (label: string): string {
  return i18n.t('app.connect.no_way_here', { name: label }).toString()
}

/**
 * What else reaches a printer, said wherever this browser has no way left to it: never the printer's own address.
 * `linked`: the account holds it already, so linking it is not advice; null for a printer with no Muon3D identity (added
 * by its address), which neither the account nor the app can take. In Chrome or Edge on a computer, and in a page the
 * printer serves itself, the likelier reason is said instead of being sent to Chrome.
 */
export function otherWaysLine (linked: boolean | null): string {
  if (linked === null) return i18n.t('app.connect.other_ways_unknown').toString()
  const key = `app.connect.other_ways${desktopChromium() || servedByPrinter() ? '_computer' : ''}${linked ? '_linked' : ''}`
  return i18n.t(key).toString()
}

/** Control served by a printer itself: over plain http, or at its secure name. */
function servedByPrinter (): boolean {
  return typeof location !== 'undefined' && (location.protocol !== 'https:' || isPrinterSecureOrigin(location))
}

/** Nothing this browser has reached the printer. */
export function cantReachLine (label: string): string {
  return i18n.t('app.connect.cant_reach', { name: label }).toString()
}

/** Safari or Firefox (and every browser on an iPhone or iPad): no way to a printer on this network but its secure name. */
export function secureNameOnlyBrowser (): boolean {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  return /Safari|Firefox|FxiOS|CriOS|EdgiOS/.test(ua) && !/Chrome\/|Chromium\/|Edg\//.test(ua) && !lnaSupported()
}

/**
 * A name or address that fails in less than this did not resolve (or was refused): a printer on a weak link fails late
 * or runs into the time limit. A browser gives the same error for both; only the time tells them apart (KAN-9748).
 */
export const FAILS_AT_ONCE_MS = 1000

/** The line for a printer on this network whose answer did not come in time. Never the router's doing. */
export function weakLine (label: string): string {
  return i18n.t('app.connect.weak', { name: label }).toString()
}

/** Said from the end of the name's head start while nothing has opened the printer yet (KAN-9748). */
export function stillTryingLine (label: string): string {
  return `Still trying to reach ${label} by its secure name. Check that the printer is on and both devices are on the same network.`
}

/** Chrome or Edge on a computer: the only browsers with a Secure DNS setting worth naming. */
export function desktopChromium (): boolean {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  return /Chrome\/|Edg\//.test(ua) && !/Android|Mobile|iPhone|iPad|CriOS|EdgiOS/.test(ua)
}
