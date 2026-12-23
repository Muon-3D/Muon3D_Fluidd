/**
 * The printer list in the side panel: one entry per printer, in three groups.
 *
 * - **Cloud**: the printers linked to the signed-in account. The account keeps
 *   them, so they list whether or not this browser can see them now. One that
 *   is also on this network can be opened locally from its card.
 * - **Local**: printers saved in this browser that are not in the account. A
 *   saved printer that turns out to be in the account lists under Cloud only.
 * - **Discovery**: what is on this network or nearby now and in neither group.
 *
 * One printer is one entry, however many ways it is seen. The join key is the
 * Iroh EndpointId: the service names a printer by it, `/server/muon/identity`
 * publishes it (KAN-403), and the Bluetooth advertisement starts with it. An
 * address is only a fallback for software that predates the field, and a name
 * is the last resort, as in `searchRows`.
 */
import type { InstanceConfig } from '@/store/config/types'
import { Globals } from '@/globals'
import { savedIsBeside } from './local-route'
import { isPrinter, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { heardRecently } from '@/services/muon-ble/heard'
import type { CloudPrinter } from './api'
import type { PrinterStatus } from './state'
import type { ForeignPrinterRecord, ForeignStatus } from '@/services/foreign-printers/types'
import {
  lanAddresses,
  sameExactName,
  sameLanPrinter,
  type CloudNearbyPrinter,
  type LanHealth,
  type LanPrinter,
  nearbyHost
} from './discovery'
import { inAccountList, searchRows, type SearchRow } from './searchRows'
import { consolePresence } from './presence'
import { knownReachable, secureNameOf } from '@/services/secure-origin/hosted'
import { freshNearby } from './local-presence'
import { faultSummary } from '@/services/machine-faults/faults'
import { sameNameOnly } from '@/services/printer-pages/slug'

/**
 * What the status icon says:
 * - `online`: it answered, and Klipper is ready.
 * - `printing`, `paused`: as Klipper says.
 * - `connecting`: being reached now.
 * - `searching`: no answer yet, and the search is still running.
 * - `offline`: no answer.
 * - `error`: it answered, and Klipper is not ready, or the connection failed.
 * - `locked`: it answered, and wants a sign-in or refuses this browser.
 * - `available`: found, and its state was not read (Discovery rows).
 * - `nearby`: not reachable by any other way, but its Bluetooth advert was heard
 *   in the last 30 s, so it is here and Bluetooth can open it (KAN-2528).
 */
export type PrinterHealth =
  'online' | 'printing' | 'paused' | 'connecting' | 'reconnecting' | 'searching' | 'offline' | 'error' | 'locked' | 'available' | 'nearby'

export type DirectorySection = 'cloud' | 'local' | 'found' | 'foreign'

/** Who the printer is linked to, as far as this browser knows. */
export type LinkedTo = 'mine' | 'other' | 'none' | 'unknown'

/** Something a printer's menu offers: open it locally, link it, ask for access. */
export interface CardAction {
  id: string;
  label: string;
  icon: string;
  hint?: string;
  disabled?: boolean;
  danger?: boolean;
}

export interface DirectoryEntry {
  key: string;
  section: DirectorySection;
  name: string;
  endpointId: string | null;
  health: PrinterHealth;
  /** The line under the name. */
  detail: string;
  /** Its address on this network now, when it answered on one. */
  host: string | null;
  /** Which connection Fluidd is showing it through now. */
  active: 'cloud' | 'local' | null;
  linkedTo: LinkedTo;
  cloud?: CloudPrinter;
  /** Saved entries for this printer. More than one when it was saved at several addresses. */
  saved: InstanceConfig[];
  lan?: LanPrinter;
  /** Heard over Bluetooth. */
  nearby?: NearbyPrinter;
  /**
   * The service's nearby entry for the same EndpointId (never matched by name). It is the fresher address: a saved or
   * account entry keeps the row, and carries this one's secure name and local addresses (KAN-9478).
   */
  beside?: CloudNearbyPrinter;
  /**
   * A saved or account printer only: what the Wi-Fi search heard saying it is this one (KAN-12770). A claim, so it is
   * not `lan`: nothing is sent, moved or stopped there by itself, and opening it asks the person first.
   */
  searched?: LanPrinter;
  /** Where a locked printer answered on this network, for the emergency stop alone (KAN-12749): never shown. */
  stopOnly?: string;
  /**
   * A saved printer that is not on this network, while printers here go by its name with another identity (KAN-11383):
   * most likely it after a reset. Each is a claim until the person opens it: nothing is joined, opened or rewritten.
   */
  namesakes?: CloudNearbyPrinter[];
  /** A nearby printer with the name of a saved one that is not here and another identity: that saved entry, and whether this is the only such printer. */
  namesakeOf?: { saved: InstanceConfig, only: boolean };
  /** The transport Fluidd is really using for it, when that is Bluetooth (I-133). */
  route?: 'bluetooth';
  /**
   * Nothing has asked this printer for its status, because the browser has not let the page reach it (KAN-12442): the
   * state of that permission. A printer nobody asked is not one that did not answer.
   */
  unasked?: PermissionState | 'unknown';
  /** Discovery only: the row the welcome page would show, with its action. */
  row?: SearchRow;
  foreign?: { record: ForeignPrinterRecord, status: ForeignStatus | null };
}

export function canSharePrinter (entry: DirectoryEntry): boolean {
  return !entry.cloud?.shared && entry.linkedTo !== 'other'
}

/** The printer Fluidd is connected to locally, read from its own socket. */
export interface LocalLive {
  apiUrl: string;
  /** The id of the printer Fluidd is on, when known: two printers saved at one address are told apart by it. */
  endpointId?: string | null;
  health: PrinterHealth;
  detail: string;
}

export interface DirectorySources {
  account: CloudPrinter[];
  status: Record<string, PrinterStatus>;
  email: string | null;
  /** Saved local printers, without the cloud placeholder. */
  saved: InstanceConfig[];
  found: LanPrinter[];
  cloudNearby: CloudNearbyPrinter[];
  /**
   * When `cloudNearby` was read from the service, ms (`discoveryState.cloudAt`). An old reading says where a printer
   * was, not where it is, so it lapses (`freshNearby`). Omitted: its age is not known and it is used as given.
   */
  cloudNearbyAt?: number;
  /** The clock `cloudNearbyAt` is judged by (`presenceClock()`): it moves, so a reading can lapse on screen. */
  presenceNow?: number;
  nearby: NearbyPrinter[];
  activeCloudId: string | null;
  /** Whether this printer is reached over Bluetooth now: its bound transport, not the console's word. */
  viaBluetooth?: (printerId: string) => boolean;
  /** Null while a cloud printer is shown. */
  local: LocalLive | null;
  /** The search is still running, so a printer with no answer may yet answer. */
  searching: boolean;
  /** The time to judge Bluetooth sightings against; now when omitted. */
  now?: number;
  foreign?: Array<{ record: ForeignPrinterRecord, status: ForeignStatus | null }>;
  /** The https page's local network access (`discoveryState.lanAccess`). Null or omitted: not looked at, or not needed. */
  lanAccess?: PermissionState | 'unknown' | null;
}

export interface Directory {
  cloud: DirectoryEntry[];
  local: DirectoryEntry[];
  found: DirectoryEntry[];
  foreign?: DirectoryEntry[];
}

export function hasReachableRoute (printer: { endpointId?: string | null, apiUrl?: string }, source: Pick<DirectorySources, 'account' | 'status' | 'found' | 'cloudNearby' | 'cloudNearbyAt' | 'presenceNow' | 'nearby' | 'viaBluetooth' | 'now'>): boolean {
  const src = { ...source, cloudNearby: freshNearby(source) }
  const id = printer.endpointId
  const secureName = secureNameOf(src.account.find(p => p.id === id))
  return !!(src.found.some(l =>
    id && l.endpointId ? l.endpointId === id : !!printer.apiUrl && lanAddresses(l).includes(hostOf(printer.apiUrl))) ||
    (secureName && knownReachable(secureName, src.now)) ||
    (id && (src.status[id]?.reachable || src.account.some(p => p.id === id && p.online) ||
      src.cloudNearby.some(p => p.printerId === id) || src.viaBluetooth?.(id) ||
      src.nearby.some(p => isPrinter(p, id) && heardRecently(p, src.now)))))
}

/**
 * A saved printer's name: the one it was given, else its network name
 * (muon-boxwood-367a), else its address. Fluidd's own default, "fluidd", is
 * no name, as getDisplayName treats it.
 */
export function savedName (s: InstanceConfig): string {
  const name = (s.name ?? '').trim()
  if (name && name !== Globals.APP_NAME) return name
  if (s.mdnsHost) return s.mdnsHost.replace(/\.local\.?$/i, '')
  return hostOf(s.apiUrl)
}

export function hostOf (url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

function lanAt (found: LanPrinter[], host: string): LanPrinter | undefined {
  return found.find(l => lanAddresses(l).includes(host))
}

/** The 4-hex serial suffix a printer's display name ends in ("Newt ead9"), lower-cased, or ''. */
function nameSuffix (name: string | undefined): string {
  return /\s([0-9a-f]{4})$/i.exec((name ?? '').trim())?.[1].toLowerCase() ?? ''
}

/** Both names carry a serial suffix and they are not the same one: two different printers (a saved label like "Saved" says nothing). */
function suffixesDiffer (a: string | undefined, b: string | undefined): boolean {
  const x = nameSuffix(a)
  const y = nameSuffix(b)
  return !!x && !!y && x !== y
}

/** The LAN printer a saved entry is: by EndpointId, else by address. */
function lanForSaved (found: LanPrinter[], s: InstanceConfig): LanPrinter | undefined {
  // A searched printer is matched by the id it says, never by an address or a name.
  const searched = !!s.endpointId && found.find(l => l.searched && l.endpointId === s.endpointId)
  const trusted = found.filter(l => !l.searched)
  return trustedForSaved(trusted, s) ?? (searched || undefined)
}

function trustedForSaved (found: LanPrinter[], s: InstanceConfig): LanPrinter | undefined {
  if (s.endpointId) {
    const byId = found.find(l => l.endpointId === s.endpointId)
    if (byId) return byId
  }
  const byHost = lanAt(found, hostOf(s.apiUrl))
  // A saved EndpointId and a different one at that address: someone else's printer took the address.
  if (byHost && s.endpointId && byHost.endpointId && byHost.endpointId !== s.endpointId) return undefined
  // KAN-9809: an older entry (no EndpointId) whose name says it is not the printer now at its address: DHCP, or another
  // laptop's hotspot, handed the address to someone else. An address is not an identity.
  if (byHost && !s.endpointId && suffixesDiffer(s.name, byHost.name)) return undefined
  if (byHost || s.endpointId) return byHost
  // Saved before entries recorded the EndpointId, and gone from its address:
  // the display name, serial suffix and all, is the only thing left to go by.
  return found.find(l => sameExactName(l.name, s.name))
}

function fromLanHealth (h: LanHealth | undefined): PrinterHealth {
  if (!h) return 'available'
  return h.state === 'ready' ? 'online' : h.state
}

export function healthLabel (h: PrinterHealth): string {
  switch (h) {
    case 'online': return 'Online'
    case 'printing': return 'Printing'
    case 'paused': return 'Paused'
    case 'connecting': return 'Connecting…'
    case 'reconnecting': return 'Reconnecting…'
    case 'searching': return 'Looking for it…'
    case 'offline': return 'Offline'
    case 'error': return 'Error'
    case 'locked': return 'Needs access'
    case 'available': return 'On this network'
    case 'nearby': return 'Nearby · Bluetooth'
  }
}

/** A cloud printer's state, from the service's online flag and its status reads over Iroh. */
export function cloudHealth (online: boolean, s: PrinterStatus | undefined, lastSeen = 0): PrinterHealth {
  const presence = consolePresence({ online, last_seen: lastSeen })
  if (presence !== 'online') return presence
  if (!s) return 'connecting'
  if (!s.reachable && s.error === 'reconnecting') return 'reconnecting'
  if (!s.reachable) return s.error === 'offline' ? 'offline' : s.error === 'refused' ? 'locked' : 'error'
  if (s.state === 'printing') return 'printing'
  if (s.state === 'paused') return 'paused'
  if (s.state === 'error' || s.state?.startsWith('klipper')) return 'error'
  if (s.faults?.length) return 'error'
  return 'online'
}

function linkedFrom (lan: LanPrinter | undefined, src: DirectorySources): LinkedTo {
  if (!lan) return 'unknown'
  const { phase, account } = lan.link
  const { email } = src
  // KAN-12833: a printer may keep its owner's email to itself; the account's own list still says which are theirs.
  if (phase === 'linked') return inAccountList(lan, src.account, src.cloudNearby, src.found) || (account && email && account === email) ? 'mine' : 'other'
  if (phase === 'unlinked' || phase === 'code' || phase === 'failed') return 'none'
  return 'unknown'
}

/** A printer off this account that the service lists as linked is another account's. */
function cloudLinkedTo (nearby: CloudNearbyPrinter[], endpointId: string | null): LinkedTo {
  const id = endpointId?.toLowerCase()
  const c = id ? nearby.find(n => n.printerId.toLowerCase() === id) : undefined
  return c?.linked ? 'other' : 'unknown'
}

function lanDetail (lan: LanPrinter): string {
  const h = lan.health
  const state = h ? (h.message ?? healthLabel(fromLanHealth(h))) : 'On this network'
  return `${state} · ${lan.host}`
}

export function foreignEntries (list: Array<{ record: ForeignPrinterRecord, status: ForeignStatus | null }>): DirectoryEntry[] {
  return list.map(({ record, status }): DirectoryEntry => ({
    key: `foreign:${record.id}`,
    section: 'foreign',
    name: record.name,
    endpointId: null,
    health: status?.state === 'printing'
      ? 'printing'
      : status?.state === 'paused'
        ? 'paused'
        : status?.state === 'idle'
          ? 'online'
          : status?.state ?? 'connecting',
    detail: status?.message ?? (status?.state === 'idle' ? 'Ready' : status?.state ?? 'Connecting'),
    host: record.host,
    active: null,
    linkedTo: 'none',
    saved: [],
    foreign: { record, status }
  }))
}

/**
 * The name a saved entry was given, when it is a printer's name and not just an address: the thing left to tell a saved
 * printer that never recorded its EndpointId from the others (KAN-5989). Empty when there is none.
 */
function namedOnly (s: InstanceConfig): string {
  const name = savedName(s)
  return name && name !== hostOf(s.apiUrl) && !/^muon3d$/i.test(name) ? name : ''
}

/**
 * KAN-5975: "Connecting" is the state of a printer nothing has answered for yet. A printer this page already
 * recognises on this network has an answer: its probe's own reading (found here), or at least that it is there
 * (the service finds it beside this browser). Without this a printer whose socket never opened (it wants a sign-in,
 * or the open stalled) or whose status read never came stayed grey "Connecting" beside a green probe.
 */
function settled (health: PrinterHealth, detail: string, lan: LanPrinter | undefined, beside: boolean): { health: PrinterHealth, detail: string } {
  if (health !== 'connecting') return { health, detail }
  if (lan) return { health: fromLanHealth(lan.health), detail: lanDetail(lan) }
  if (beside) return { health: 'available', detail: 'On this network' }
  return { health, detail }
}

/**
 * The printers the service lists beside this browser that go by a saved printer's name but have another identity:
 * a printer that was reset, or another one. Never one that is saved or in the account under its own id, and never one
 * whose serial suffix differs. A name is no identity, so these are only offered to the person (KAN-11383).
 */
export function namesakesOf (s: InstanceConfig, cloudNearby: CloudNearbyPrinter[], taken: ReadonlySet<string>): CloudNearbyPrinter[] {
  const id = s.endpointId?.toLowerCase()
  if (!id) return []
  return cloudNearby.filter(c => {
    const other = c.printerId.toLowerCase()
    return other !== id && !taken.has(other) && sameNameOnly(savedName(s), c.name)
  })
}

/** What an entry says when it is out of every other reach and its advert was heard. */
const NEARBY_DETAIL = 'Nearby · Bluetooth'

export function printerDirectory (input: DirectorySources): Directory {
  // The service's same-network list counts while it is recent (KAN-12455): a printer it no longer shows is not here.
  const src: DirectorySources = { ...input, cloudNearby: freshNearby(input) }
  const now = src.now ?? Date.now()
  const heard = (n: NearbyPrinter | undefined) => heardRecently(n, now)
  const claimedLan = new Set<LanPrinter>()
  const claimedSaved = new Set<InstanceConfig>()
  const claimedNearby = new Set<NearbyPrinter>()
  const activeLocal = src.local?.apiUrl ?? null
  // KAN-9809: two printers saved at one address (two laptop hotspots) share an apiUrl: the live one is told apart by id.
  const liveId = src.local?.endpointId?.toLowerCase() ?? null
  const isLive = (s: InstanceConfig, id?: string | null) => {
    const mine = (s.endpointId ?? id)?.toLowerCase()
    return !!activeLocal && s.apiUrl === activeLocal && !(liveId && mine && mine !== liveId)
  }

  // The service says who shares this browser's network. On a page that cannot probe addresses it is the only
  // proof there is, and it holds before any session is open (KAN-2487).
  const besideBrowser = (endpointId: string | null) => {
    const name = secureNameOf(src.account.find(p => p.id === endpointId))
    return !!endpointId && (src.cloudNearby.some(c => c.printerId.toLowerCase() === endpointId.toLowerCase()) || (!!name && knownReachable(name, now)))
  }

  const besideFor = (endpointId: string | null | undefined) => {
    const want = endpointId?.toLowerCase()
    return want ? src.cloudNearby.find(c => c.printerId.toLowerCase() === want) : undefined
  }

  const nearbyFor = (endpointId: string | null) => {
    if (!endpointId) return undefined
    const p = src.nearby.find(n => !claimedNearby.has(n) && isPrinter(n, endpointId))
    if (p) claimedNearby.add(p)
    return p
  }

  // What was heard some other way comes before what the Wi-Fi search only heard claimed.
  const heardOrder = [...src.found].sort((a, b) => Number(!!a.searched) - Number(!!b.searched))

  const cloud: DirectoryEntry[] = src.account.map(c => {
    const match = heardOrder.find(l => !claimedLan.has(l) && sameLanPrinter(l, c.id, c.name))
    if (match) claimedLan.add(match)
    const lan = match?.searched ? undefined : match
    const searched = match?.searched ? match : undefined
    const saved = src.saved.filter(s =>
      s.endpointId === c.id || (!!lan && lanForSaved([lan], s) === lan) ||
      (!s.endpointId && !!namedOnly(s) && sameExactName(namedOnly(s), c.name)))
    saved.forEach(s => claimedSaved.add(s))
    const localActive = !!activeLocal && saved.some(s => isLive(s, c.id))
    const active = src.activeCloudId === c.id ? 'cloud' : localActive ? 'local' : null
    const status = src.status[c.id]
    // I-133: a printer answering over Bluetooth is not offline because the
    // console cannot see it (its Wi-Fi may be off): the route is what is true.
    const route = status?.reachable && src.viaBluetooth?.(c.id) ? 'bluetooth' as const : undefined
    let health = cloudHealth(c.online || !!route, status, c.last_seen)
    let detail = route ? `${cloudDetail(true, status, c.last_seen)} · via Bluetooth` : cloudDetail(c.online, status, c.last_seen)
    if (active === 'local' && src.local) {
      health = src.local.health
      detail = `${src.local.detail} · connected locally`
    } else if (lan && health === 'offline') {
      // The service lost it, and it is right here.
      health = fromLanHealth(lan.health)
      detail = `${lanDetail(lan)} · on this network`
    } else if (lan || searched || besideBrowser(c.id)) {
      detail = `${detail} · on this network`
    }
    if (active !== 'cloud') ({ health, detail } = settled(health, detail, lan, besideBrowser(c.id)))
    const nearby = nearbyFor(c.id)
    // KAN-2528: heard over Bluetooth now, so it is not offline: Bluetooth opens it.
    if (health === 'offline' && heard(nearby)) {
      health = 'nearby'
      detail = NEARBY_DETAIL
    }
    return {
      key: `cloud:${c.id}`,
      section: 'cloud',
      name: c.name,
      endpointId: c.id,
      health,
      detail,
      host: lan?.host ?? null,
      active,
      linkedTo: 'mine',
      cloud: c,
      saved,
      lan,
      searched,
      route,
      nearby,
      beside: besideFor(c.id)
    }
  })

  // Identities that already have a card of their own: a name shared with one of them is not a reset.
  const takenIds = new Set([...src.account.map(c => c.id), ...src.saved.map(s => s.endpointId)].filter((id): id is string => !!id).map(id => id.toLowerCase()))
  const local: DirectoryEntry[] = []
  for (const s of src.saved) {
    if (claimedSaved.has(s)) continue
    const match = lanForSaved(src.found, s)
    const lan = match?.searched ? undefined : match
    const searched = match?.searched ? match : undefined
    // A saved printer that never recorded its id (an Open printer added by address) is still one printer: the service
    // that sees it beside this browser names it, and its name says which (KAN-5989).
    const named = namedOnly(s)
    // Older entries (an address, or a .local name, with no EndpointId) are matched by that address or .local name
    // (savedIsBeside), or, as before, by the exact name they were given (KAN-9478).
    const heardAs = !s.endpointId && !lan?.endpointId
      ? src.cloudNearby.find(c => savedIsBeside(s, c)) ??
        (named ? src.cloudNearby.find(c => sameExactName(c.name, named)) : undefined)
      : undefined
    const endpointId = s.endpointId ?? lan?.endpointId ?? heardAs?.printerId ?? null
    // Saved twice (an address and a name, or two addresses): one entry.
    const same = local.find(e =>
      (!!endpointId && e.endpointId?.toLowerCase() === endpointId.toLowerCase()) || (!!lan && e.lan === lan) ||
      ((!endpointId || !e.endpointId) && !!named && e.saved.some(o => !!namedOnly(o) && sameExactName(namedOnly(o), named))) ||
      (e.saved.some(o => hostOf(o.apiUrl) === hostOf(s.apiUrl)) && !(!!endpointId && !!e.endpointId && endpointId.toLowerCase() !== e.endpointId.toLowerCase())))
    if (same) {
      same.saved.push(s)
      if (!same.endpointId && endpointId) same.endpointId = endpointId
      same.beside ??= besideFor(same.endpointId)
      if (isLive(s, endpointId)) same.active = 'local'
      continue
    }
    if (match) claimedLan.add(match)
    const active = endpointId && src.activeCloudId === endpointId ? 'cloud' : isLive(s, endpointId) ? 'local' : null
    const nearby = nearbyFor(endpointId)
    let health: PrinterHealth
    let detail: string
    let namesakes: CloudNearbyPrinter[] = []
    if (active && src.local) {
      health = src.local.health
      detail = src.local.detail
    } else if (lan) {
      health = fromLanHealth(lan.health)
      detail = lanDetail(lan)
    } else if (searched || besideBrowser(endpointId)) {
      // The service finds it beside this browser, though this page cannot probe it: it is on this network, not lost.
      health = 'available'
      detail = 'On this network'
    } else if (heard(nearby)) {
      // Not on this network, but its advert was heard (KAN-2528).
      health = 'nearby'
      detail = NEARBY_DETAIL
    } else {
      health = src.searching ? 'searching' : 'offline'
      detail = src.searching ? 'Looking for it on this network…' : 'Not found on this network'
      namesakes = namesakesOf(s, src.cloudNearby, takenIds)
      if (namesakes.length && !src.searching) {
        detail = namesakes.length === 1
          ? 'Not on this network. A printer with the same name and a new identity is.'
          : 'Not on this network. More than one printer here has the same name.'
      }
    }
    if (active !== 'cloud') ({ health, detail } = settled(health, detail, lan, besideBrowser(endpointId)))
    local.push({
      key: local.some(e => e.key === `local:${s.apiUrl}`) ? `local:${s.apiUrl}#${(endpointId ?? '').toLowerCase()}` : `local:${s.apiUrl}`,
      section: 'local',
      name: lan?.name ?? savedName(s),
      endpointId,
      health,
      detail,
      host: lan?.host ?? null,
      active,
      // No LAN probe on the hosted page: the service's nearby list still says whether someone has linked it.
      linkedTo: lan ? linkedFrom(lan, src) : cloudLinkedTo(src.cloudNearby, endpointId),
      saved: [s],
      lan,
      searched,
      nearby,
      beside: besideFor(endpointId),
      ...(namesakes.length ? { namesakes } : {}),
      ...(!lan && !active && src.lanAccess && src.lanAccess !== 'granted' ? { unasked: src.lanAccess } : {})
    })
  }
  // An entry whose active saved address was not the first one.
  for (const e of local) {
    if (e.active && src.local && e.health !== src.local.health) {
      const live = settled(src.local.health, src.local.detail, e.lan, besideBrowser(e.endpointId))
      e.health = live.health
      e.detail = live.detail
    }
  }

  const listedIds = new Set([...cloud, ...local].map(e => e.endpointId?.toLowerCase()).filter((id): id is string => !!id))
  const rows = searchRows({
    found: src.found.filter(l => !claimedLan.has(l) && !(l.endpointId && listedIds.has(l.endpointId.toLowerCase()))),
    cloud: src.cloudNearby.filter(c =>
      !listedIds.has(c.printerId.toLowerCase()) &&
      ![...claimedLan].some(l => sameLanPrinter(l, c.printerId, c.name))),
    nearby: src.nearby.filter(n => !claimedNearby.has(n) && ![...listedIds].some(id => isPrinter(n, id))),
    // Account printers are listed already; Discovery shows only what is not.
    account: [],
    owners: src.account,
    listed: src.cloudNearby,
    answering: src.found,
    email: src.email
  })
  const found: DirectoryEntry[] = rows.map(row => {
    const beside = besideFor(row.cloudId)
    if (beside?.access === 'locked') {
      // Only the public name and request target belong on this card, even if a LAN advert matched.
      return {
        key: `found:${row.key}`,
        section: 'found',
        name: beside.name,
        endpointId: beside.printerId,
        health: 'locked',
        detail: 'Locked by its owner',
        host: null,
        active: null,
        linkedTo: 'other',
        saved: [],
        stopOnly: row.lan?.apiUrl ?? row.host ?? undefined,
        beside
      }
    }
    const linkedTo: LinkedTo = row.linked
      ? (row.lan ? linkedFrom(row.lan, src) : 'other')
      : row.lan || row.cloudId ? 'none' : 'unknown'
    const rowId = (row.lan?.endpointId ?? row.cloudId ?? row.nearby?.endpointId)?.toLowerCase()
    const owner = rowId ? local.find(e => e.namesakes?.some(n => n.printerId.toLowerCase() === rowId)) : undefined
    return {
      key: `found:${row.key}`,
      section: 'found',
      name: row.name,
      endpointId: row.lan?.endpointId ?? row.cloudId ?? row.nearby?.endpointId ?? null,
      health: row.lan ? fromLanHealth(row.lan.health) : !row.host && heard(row.nearby) ? 'nearby' : 'available',
      detail: owner ? `${row.meta} · new identity` : row.meta,
      // Where the service lists it comes before where the Wi-Fi search only heard its id (KAN-12770).
      host: (row.lan?.searched && beside && nearbyHost(beside.localAddrs)) || row.host,
      active: null,
      linkedTo,
      saved: [],
      ...(owner ? { namesakeOf: { saved: owner.saved[0], only: owner.namesakes!.length === 1 } } : {}),
      lan: row.lan,
      nearby: row.nearby,
      beside,
      row
    }
  })

  for (const e of [...cloud, ...local, ...found]) {
    const id = e.cloud?.id ?? e.endpointId
    const carrying = !!id && !!src.viaBluetooth?.(id)
    if (carrying) e.route = 'bluetooth'
    if (e.health !== 'offline' && !(carrying && e.health === 'searching')) continue
    if (!hasReachableRoute({ endpointId: id, apiUrl: e.saved[0]?.apiUrl ?? e.lan?.apiUrl }, src)) continue
    const status = id ? src.status[id] : undefined
    if (carrying || status?.reachable) {
      e.health = status?.reachable ? cloudHealth(true, status) : 'online'
      e.detail = `${status?.reachable ? cloudDetail(true, status) : 'Connected'}${carrying ? ' · via Bluetooth' : ''}`
    } else if (heard(e.nearby)) {
      e.health = 'nearby'
      e.detail = NEARBY_DETAIL
    } else {
      e.health = 'available'
      e.detail = e.lan || e.searched || besideBrowser(id) ? 'On this network' : 'Available over the cloud'
    }
  }

  const foreign = foreignEntries(src.foreign ?? [])
  return { cloud, local, found, foreign }
}

/** The line under a cloud printer's name. */
export function cloudDetail (online: boolean, s: PrinterStatus | undefined, lastSeen = 0): string {
  const presence = consolePresence({ online, last_seen: lastSeen })
  if (presence !== 'online') return healthLabel(presence)
  if (!s) return 'Connecting over the cloud…'
  if (!s.reachable && s.error === 'reconnecting') return 'Reconnecting…'
  if (!s.reachable) return s.error === 'offline' ? 'Offline' : s.error === 'refused' ? 'Needs access' : `Unreachable: ${s.error}`
  const state = (s.state ?? 'unknown').replace(/^\w/, c => c.toUpperCase())
  if (s.state === 'printing' || s.state === 'paused') {
    const percent = Math.round((s.progress ?? 0) * 100)
    return `${state} · ${percent}%${s.filename ? ` · ${s.filename}` : ''}`
  }
  const fault = faultSummary(s.faults)
  return fault ? `${fault} � ${state}` : state
}

/**
 * Saved entries to bring up to date from what the search found: record the
 * EndpointId a saved printer published, and follow a printer saved at an IP
 * address to its new one. A printer saved by name keeps its name: mDNS follows
 * it already. The entry Fluidd is connected through is left alone.
 */
/**
 * What to change about saved printers, given what the search found: the
 * EndpointId they lacked, their `.local` name, and the address they answer at
 * now. `blocked` says this page may not reach IPv4 addresses, so a printer
 * saved by IP moves to the `.local` name it answered at.
 */
export function savedUpdates (saved: InstanceConfig[], found: LanPrinter[], blocked = false): Array<{ apiUrl: string, changes: Partial<InstanceConfig>, sameAs: string }> {
  const updates: Array<{ apiUrl: string, changes: Partial<InstanceConfig>, sameAs: string }> = []
  for (const s of saved) {
    if (s.active) continue
    // A searched printer moves a saved entry only on the person's OK (saved-address.ts).
    const lan = lanForSaved(found.filter(l => !l.searched), s)
    if (!lan?.endpointId) continue
    // KAN-11383: what answers somewhere else is only a claim to be this printer. A saved entry follows its printer to a
    // new address or name only once the printer proved its id over the secure way (saved-address.ts), never from this.
    if (!lanAddresses(lan).includes(hostOf(s.apiUrl))) continue
    const changes: Partial<InstanceConfig> = {}
    if (!s.endpointId) changes.endpointId = lan.endpointId
    if (lan.mdnsHost && s.mdnsHost !== lan.mdnsHost) changes.mdnsHost = lan.mdnsHost
    const host = hostOf(s.apiUrl)
    const savedByIp = /^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(host)
    const ipNow = lanAddresses(lan).find(a => /^\d{1,3}(\.\d{1,3}){3}$/.test(a))
    const nameNow = lanAddresses(lan).find(a => a.endsWith('.local'))
    if (savedByIp && ipNow && !lanAddresses(lan).includes(host)) {
      changes.apiUrl = `http://${ipNow}`
      changes.socketUrl = `ws://${ipNow}/websocket`
    } else if (savedByIp && blocked && nameNow) {
      changes.apiUrl = `http://${nameNow}`
      changes.socketUrl = `ws://${nameNow}/websocket`
    }
    if (Object.keys(changes).length) updates.push({ apiUrl: s.apiUrl, changes, sameAs: s.endpointId ?? '' })
  }
  return updates
}
