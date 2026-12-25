/**
 * Connecting to a printer by its LAN address, in place on the hosted page (KAN-6283, Recommendation A).
 *
 * Some home routers (BT Home Hub, dnsmasq `stop-dns-rebind`, probably Army networks) drop a public name that points at
 * a private address, so `https://<label>.muonlan.net` never resolves. Chromium's Local Network Access lets the
 * https page reach the printer at `http://<ip>` once the person allows it (one browser question, remembered):
 * requests that carry `targetAddressSpace: 'local'` and pass that permission are exempt from mixed-content blocking,
 * for fetch and for the websocket. No DNS is involved, so the rebinding filter never sees it.
 *
 * What it may dial: only a private or link-local address (RFC1918, 169.254/16, fc00::/7, fe80::/10) that the Muon3D
 * service lists beside this browser, that the printer itself reported or was saved at, or the printer's own `.local`
 * name. Never a host typed or sent by anything else.
 * Before the printer is shown as connected, its own `/server/muon/identity` must name the printer expected (its
 * EndpointId, else its name). Nothing from the Muon3D account is sent: a plain GET with no credentials and no
 * redirects, then the printer is opened as any local printer is (with its own Moonraker login).
 *
 * KAN-12442: it is also the only way in to a printer that holds no certificate, so has no secure name. KAN-9478 left
 * that printer with none: it moves a stale saved address to the nearby SECURE name, and turned this route off. All the
 * printer's known ways are asked at once, and the saved entry moves to the one it answered at.
 *
 * KAN-13896: Chrome on Windows can wait 6 s for a `.local` name, so where the printer's id is known a numeric address
 * that proves itself is taken over the name, and the name is what finds the printer again when that address is silent.
 */
import type { InstanceConfig } from '@/store/config/types'
import { activateLocalPrinter, noteDifferentPrinter, openUnderWay } from './activate'
import { secureBeforePlain } from './wt-open'
import { carryPlain, hostName, notePlainBy, plainKey } from './plain-choice'
import { insecureDetail, insecureLine, plainMeans } from './why-not-secure'
import { compareIdentity, wantedIds, whoIsAt } from './identity-check'
import { directAddressState, rememberByAddress } from './direct-address-state'
import { discoveryState, lanFetch, localNetworkPermission, mdnsHostFor, refreshCloudNearby } from './discovery'
import { addressesOfNetwork, forgetAddress, plainWays, rememberAddresses } from './known-addresses'
import { isPrivateAddress } from './private-address'
import { moveSavedTo } from './saved-address'
import { directHttp, firstMatch, lnaSupported, mdnsHostFromName, waysIn } from './ways-in'
import store from '@/store'
import { currentOpenGeneration } from '@/services/printer-pages/generation'
import { stopRunning } from '@/services/control/stop-running'

export { directHttp, isPrivateAddress, lnaSupported }

/** Said before Chrome asks its one-time local network question, so the question makes sense. */
export const LNA_PREPROMPT = 'Chrome will ask to allow access to devices on your local network. Allow it to connect directly.'

/** The hosts worth dialling: the printer's own `.local` name, and private addresses that are not its hotspot. */
export function directCandidates (addrs: ReadonlyArray<unknown>): string[] {
  return waysIn({ hosts: addrs })
}

/**
 * What to tell the person when no way in on this network worked (KAN-12442): what stopped it, or where the printer was
 * looked for, and what to do next. `page` is the printer's own page, when there is an address to give. Where another
 * printer answered, noteDifferentPrinter's own words name it and stand in for the line. Null when a newer open took over.
 */
export function directFailure (label: string, result: { why: string, tried?: string[], unanswered?: boolean, id?: string | null }, page: string | null): { line: string, detail?: string } | null {
  const site = typeof location === 'undefined' ? 'this page' : location.host
  const own = page ? `open its own page (${page})` : 'open its own page at the address its screen shows'
  switch (result.why) {
    case 'blocked':
      return {
        line: `Your browser is set to keep ${site} away from devices on your network, so it can't reach ${label}.`,
        detail: `Allow "Local network access" for ${site} (the icon at the left of the address bar, then Site settings), and try again. Or ${own}.`
      }
    case 'asking':
      return {
        line: `Your browser needs your permission before ${site} can reach ${label} on your network.`,
        detail: `Open ${label} again and choose Allow when the browser asks. Or ${own}.`
      }
    case 'unencrypted':
      // Chrome's question was put away: that is what happened, and the choice to go without stays.
      if (result.unanswered) return { line: `Your browser's question about devices on your network wasn't answered, so ${label} wasn't reached.`, detail: `Try again and choose Allow. You can also connect without encryption over your own network, or ${own}. ${plainMeans(label)}` }
      return { line: insecureLine(result.id, label, false), detail: insecureDetail(result.id, label) }
    case 'unsupported':
      return { line: `This browser can't reach ${label} from ${site}.`, detail: `Use Chrome or Edge on a computer, or ${own}.` }
    case 'mismatch':
      return { line: `Another printer has ${label}'s old address now.`, detail: `Check that ${label} is on and on the same network as this device, then try again. Or ${own}, or remove it here and add it again.` }
    case 'unreachable':
    case 'no-address': {
      const tried = result.tried ?? []
      const where = tried.length > 1 ? `${tried.slice(0, -1).join(', ')} and ${tried[tried.length - 1]}` : tried[0]
      return {
        line: `Couldn't find ${label} on this network.${where ? ` Tried ${where}.` : ''}`,
        detail: `Check that it's on and on the same network as this device, then try again. Or ${own}, or remove it here and add it again.`
      }
    }
    case 'failed':
      return result.tried?.length ? { line: `${label} answered at ${result.tried[0]}, but didn't open.`, detail: `Try again, or ${own}.` } : null
    default:
      return null
  }
}

/** A host as it goes in a URL. */
export function urlHost (addr: string): string {
  return addr.includes(':') ? `[${addr}]` : addr
}

export interface ExpectedPrinter {
  /** The ids the printer is known by (account id, EndpointId). */
  ids: ReadonlyArray<string | null | undefined>;
  /** Names the printer may report, used only when it reports no id. */
  names: ReadonlyArray<string | null | undefined>;
}

/**
 * Whether what a printer says of itself at `/server/muon/identity` is the printer expected: by its id when we hold one.
 * A printer saved before entries held an id is matched by its whole own name, serial suffix and all
 * (`muon-ferret-80ed`), or by the name it gives when it reports no id either. Nothing matching is a different printer.
 * This finds a printer whose address moved. It proves nothing: the id is public, and anything on the network can repeat
 * it, which is why no secret is ever sent to a plain address (printer-credentials.ts).
 */
export function identityMatches (identity: unknown, want: ExpectedPrinter): boolean {
  if (!identity || typeof identity !== 'object') return false
  const i = identity as Record<string, unknown>
  const same = (a: unknown, b: unknown) => typeof a === 'string' && typeof b === 'string' && a.trim() !== '' && a.trim().toLowerCase() === b.trim().toLowerCase()
  const id = typeof i.endpoint_id === 'string' && i.endpoint_id ? i.endpoint_id : null
  // A record that holds an id is matched by that id alone: an answer without one could be anybody's (KAN-12442).
  if (wantedIds(want.ids).length) return !!id && want.ids.some(w => same(id, w))
  if (id) {
    const own = mdnsHostFor(identity)
    return !!own && want.names.some(w => mdnsHostFromName(w) === own)
  }
  return [i.name, i.display].some(n => want.names.some(w => same(n, w)))
}

export type DirectResult =
  | { ok: true, host: string }
  /**
   * `asking`: the browser asked the person about local network access and was not told yes. `tried`: the hosts asked,
   * so the person can be told where the printer was looked for. `named`: its secure name answered while this waited, and
   * is the caller's to open.
   */
  | { ok: false, why: 'unsupported' | 'no-address' | 'blocked' | 'asking' | 'unreachable' | 'mismatch' | 'failed' | 'stale' | 'unencrypted' | 'named', tried?: string[], unanswered?: boolean, id?: string | null }

const PROBE_MS = 8000
/** While the browser's own question is open the request waits for the person. */
const ASKING_MS = 45000

/** What the printer at `addr` says it is. Rejects when nothing there does. */
async function identityAt (addr: string, timeout: number, stop: AbortSignal): Promise<unknown> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  const timer = setTimeout(abort, timeout)
  stop.addEventListener('abort', abort, { once: true })
  try {
    const response = await lanFetch(`http://${urlHost(addr)}/server/muon/identity`, {
      mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: controller.signal
    })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const body = await response.json()
    return body?.result ?? body
  } finally {
    clearTimeout(timer)
    stop.removeEventListener('abort', abort)
  }
}

export function directInstance (addr: string, label: string, endpointId?: string | null, mdnsHost?: string | null): InstanceConfig {
  const host = urlHost(addr)
  return {
    name: label,
    apiUrl: `http://${host}`,
    socketUrl: `ws://${host}/websocket`,
    active: true,
    ...(endpointId ? { endpointId } : {}),
    ...(mdnsHost ? { mdnsHost } : {})
  }
}

const wantedPrinter = (o: { label: string, printerId?: string | null, endpointId?: string | null, names?: ReadonlyArray<string | null | undefined> }): ExpectedPrinter =>
  ({ ids: [o.printerId, o.endpointId], names: [o.label, ...(o.names ?? [])] })

/** How long an answer by the `.local` name waits for a numeric address, which was asked at the same moment. */
export const NAME_HELD_MS = 300

const askAll = (hosts: string[], want: ExpectedPrinter, asking: boolean, holdMs = 0) =>
  firstMatch(hosts, (host, stop) => identityAt(host, asking ? ASKING_MS : PROBE_MS, stop), identity => identityMatches(identity, want), holdMs)

/**
 * The numeric addresses the printer at `name` reports, asked who is there. One that proves to be the printer `id` is kept
 * for the next open. It is not moved to now: "Connect anyway" was not given for an address it did not have (plain-choice.ts).
 */
async function learnAddress (name: string, id: string): Promise<void> {
  const response = await lanFetch(`http://${name}/machine/system_info`, { mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store' })
  if (!response.ok) return
  const body = await response.json()
  const hosts = directCandidates(addressesOfNetwork((body?.result ?? body)?.system_info?.network))
  const { found } = await askAll(hosts, { ids: [id], names: [] }, false)
  if (found) rememberAddresses(id, [found.host])
}

/**
 * Whether the printer answers at one of `addrs` (KAN-13413), so its page can say that it can be connected to, and so the
 * browser's local network question is raised while the page says why: until it is answered an emergency stop cannot go
 * that way either. One read of who is there, with nothing secret in it; it opens nothing and keeps the tab's lock.
 */
export async function answersPlain (o: {
  addrs: ReadonlyArray<unknown>, label: string, printerId?: string | null, endpointId?: string | null, names?: ReadonlyArray<string | null | undefined>, onAsking?: () => void
}): Promise<DirectResult> {
  if (!lnaSupported()) return { ok: false, why: 'unsupported' }
  const candidates = directCandidates(o.addrs)
  if (!candidates.length) return { ok: false, why: 'no-address' }
  const permission = await localNetworkPermission()
  if (permission === 'denied') return { ok: false, why: 'blocked', tried: candidates }
  if (permission === 'prompt') o.onAsking?.()
  const { found, others } = await askAll(candidates, wantedPrinter(o), permission !== 'granted')
  if (found) return { ok: true, host: found.host }
  const now = await localNetworkPermission()
  if (now === 'denied') return { ok: false, why: 'blocked', tried: candidates }
  return { ok: false, why: others.length ? 'mismatch' : now === 'prompt' ? 'asking' : 'unreachable', tried: candidates }
}

/**
 * Connects Control to the printer at whichever of `addrs` it answers at, in place. Call it from the person's click: the
 * browser's local-network question belongs to that gesture. `onAsking` runs once, before the first request, when the
 * browser has yet to be asked (so the person is told what the question is for). The saved entry for the printer moves to
 * the address that answered (moveSavedTo), and only for a printer that said it is the one wanted.
 */
export async function connectByAddress (o: {
  addrs: ReadonlyArray<unknown>;
  label: string;
  temporary?: boolean;
  printerId?: string | null;
  endpointId?: string | null;
  names?: ReadonlyArray<string | null | undefined>;
  onAsking?: () => void;
  /** Another open or a removal since makes this one stale: it then opens nothing. */
  isCurrent?: () => boolean;
  /** What the person's "Connect anyway" was kept under, where that is not the printer's id (plain-choice.ts). */
  key?: string;
  /**
   * The person has yet to say which printer this entry is (KAN-13412): the choice counts under `key`, its address, and is
   * never kept under the id of whoever answers there. That printer's own card still asks.
   */
  byAddress?: boolean;
  /**
   * Nobody pressed (KAN-13896): asked before anything is changed. No secure way is dialled, and the open is a quiet one
   * (activateLocalPrinter).
   */
  mayTakeOver?: () => boolean;
}): Promise<DirectResult> {
  if (!lnaSupported()) return { ok: false, why: 'unsupported' }
  let candidates = directCandidates(o.addrs)
  if (!candidates.length) return { ok: false, why: 'no-address' }
  // KAN-12770: a `ws://` socket costs the tab its lock. The secure way without the name, where offered, comes first, and
  // without the person's own choice nothing plain is opened, whichever printer it is (KAN-13413).
  const lanId = o.printerId ?? o.endpointId
  const key = lanId && !o.byAddress ? plainKey(lanId, null) : o.key ?? plainKey(null, candidates[0])
  const first = await secureBeforePlain({ key, hosts: candidates, printerId: lanId, label: o.label, endpointId: o.endpointId, temporary: o.temporary, isCurrent: o.isCurrent, quiet: !!o.mayTakeOver })
  if (first === 'opened') return { ok: true, host: candidates[0] }
  if (first === 'ask') return { ok: false, why: 'unencrypted', tried: candidates, id: lanId }
  if (first === 'unanswered') return { ok: false, why: 'unencrypted', unanswered: true, tried: candidates, id: lanId }
  if (first === 'blocked') return { ok: false, why: 'blocked', tried: candidates }
  if (first === 'stale' || first === 'named') return { ok: false, why: first }
  candidates = first.go
  const permission = await localNetworkPermission()
  if (permission === 'denied') return { ok: false, why: 'blocked' }
  const asking = permission !== 'granted'
  if (asking) {
    o.onAsking?.()
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  const want = wantedPrinter(o)
  // With no id nothing can be proven, and whichever answers first is taken, as before.
  const { found, others } = await askAll(candidates, want, asking, wantedIds(want.ids).length ? NAME_HELD_MS : 0)
  // The last look before the saved entry moves: nothing waits between here and there.
  if ((o.isCurrent && !o.isCurrent()) || (o.mayTakeOver && !o.mayTakeOver())) return { ok: false, why: 'stale' }
  if (!found) {
    // KAN-9809: a printer that names itself as another one at this address is said so, and the address is let go.
    for (const other of others) {
      const who = compareIdentity(other.identity, want.ids)
      if (who.verdict === 'mismatch') noteDifferentPrinter(o.label, wantedIds(want.ids)[0], other.host, who.foundId, who.foundName)
    }
    if (others.length) return { ok: false, why: 'mismatch', tried: candidates }
    const now = await localNetworkPermission()
    if (now === 'denied') return { ok: false, why: 'blocked' }
    return { ok: false, why: now === 'prompt' ? 'asking' : 'unreachable', tried: candidates }
  }
  const says = found.identity as { endpoint_id?: unknown }
  const id = o.printerId ?? o.endpointId ?? (typeof says.endpoint_id === 'string' && says.endpoint_id ? says.endpoint_id : null)
  // Another printer holds an address this one was known by.
  for (const other of others) forgetAddress(id, other.host)
  const instance = directInstance(found.host, o.label, o.endpointId ?? id, mdnsHostFor(found.identity))
  const there = plainKey(null, found.host)
  if (o.byAddress) carryPlain(key, there)
  else if (id) carryPlain(key, plainKey(id, null))
  if (id) for (const kept of [key, there]) notePlainBy(kept, id)
  if (o.temporary) instance.temporary = true
  // Before it opens: opening marks the saved entry at this address as the open one, and would add a second beside a stale one.
  else moveSavedTo(instance, id)
  const chosenAs = o.byAddress ? there : undefined
  const how: [mayTakeOver?: () => boolean, chosenAs?: string, unasked?: boolean] =
    o.mayTakeOver ? [o.mayTakeOver, chosenAs, true] : chosenAs ? [undefined, chosenAs] : []
  if (!(await activateLocalPrinter(instance, id, ...how))) {
    return o.isCurrent && !o.isCurrent() ? { ok: false, why: 'stale' } : { ok: false, why: 'failed', tried: [found.host] }
  }
  directAddressState.host = found.host
  rememberByAddress(id, found.host)
  // Not awaited: the printer is open.
  if (lanId && found.host.endsWith('.local')) learnAddress(found.host, lanId).catch(() => {})
  return { ok: true, host: found.host }
}

/**
 * Before the open socket goes back to a plain address by itself (KAN-12442): is it still the printer with id `id`? Another
 * one there is said so (noteDifferentPrinter, which lets the address go), and the socket stays closed.
 */
export async function stillTheSamePrinter (socketUrl: string, id: string | null | undefined, label: string): Promise<'same' | 'different' | 'silent'> {
  const at = await whoIsAt(socketUrl, id)
  if (at.who === 'different') {
    const found = compareIdentity(at.identity, [id])
    const other = found.verdict === 'mismatch' ? found : { foundId: '', foundName: null }
    noteDifferentPrinter(label, wantedIds([id])[0], new URL(socketUrl).hostname, other.foundId, other.foundName)
  }
  // Not awaited: the socket's own retries go on meanwhile.
  if (at.who !== 'same' && id) findItAgain(hostName(socketUrl), id, label).catch(() => {})
  return at.who
}

/** At most one search in this long, whatever the socket's retries do. */
const SEARCH_GAP_MS = 10_000

let finding = false
let searchedAt = 0

/**
 * The numeric address `at` no longer answers as the printer `id` after a drop (KAN-13896): it may have moved. Its name and
 * the service's list are asked, and it is opened where it proves to be, by the same rules as any open by address.
 */
async function findItAgain (at: string | null, id: string, label: string): Promise<void> {
  if (finding || !at || !isPrivateAddress(at) || !lnaSupported()) return
  const since = currentOpenGeneration()
  const is = (other: string | null | undefined) => other?.toLowerCase() === id.toLowerCase()
  // Still the page this began on, with no stop under way. Another open still at work is `openUnderWay`: what was last
  // asked for (deferred.opening) stays after an open has ended, so it cannot say that.
  const stillHere = () => since === currentOpenGeneration() && hostName(store.state.config.apiUrl) === at && !stopRunning()
  const wanted = () => stillHere() && !openUnderWay()
  const ago = Date.now() - searchedAt
  if (!wanted() || (ago >= 0 && ago < SEARCH_GAP_MS)) return
  searchedAt = Date.now()
  finding = true
  try {
    await refreshCloudNearby().catch(() => {})
    const saved = (store.state.config.instances as InstanceConfig[]).filter(i => is(i.endpointId))
    const addrs = plainWays({ id, saved, beside: discoveryState.cloud.find(p => is(p.printerId)) })
    // Asked there once more beside the name: a printer that only restarted is back at its address, and stays on it.
    const { found } = await askAll([...new Set([at, ...addrs])], { ids: [id], names: [] }, false, NAME_HELD_MS)
    if (!found || found.host === at || !wanted()) return
    await connectByAddress({ addrs, label, printerId: id, endpointId: id, temporary: !saved.length, isCurrent: wanted, mayTakeOver: stillHere })
  } finally {
    finding = false
  }
}
