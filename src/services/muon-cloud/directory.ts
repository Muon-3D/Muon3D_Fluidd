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
import { compareNames } from './printer-names'
import { idText, idTexts } from './ids'
import { foldOlder, keyOf, type NewKeyAnswer, type NewKeyQuestion } from './new-key'
import { apart, byNetworkName, mayBe, ownNameOf, savedNames, stopIdOf, whichPrinter, type KeyedPrinter, type SamePrinterQuestion } from './same-printer'
import { isPrinter, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { heardRecently } from '@/services/muon-ble/heard'
import type { CloudPrinter } from './api'
import type { PrinterStatus } from './state'
import type { ForeignPrinterRecord, ForeignStatus } from '@/services/foreign-printers/types'
import {
  lanAddresses,
  sameLanPrinter,
  type CloudNearbyPrinter,
  type LanHealth,
  type LanPrinter
} from './discovery'
import { inAccountList, searchRows, type SearchRow } from './searchRows'
import { consolePresence } from './presence'
import { knownReachable, secureNameOf } from '@/services/secure-origin/hosted'
import { freshNearby } from './local-presence'
import { faultSummary } from '@/services/machine-faults/faults'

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
  /** Where a locked printer answered on this network, for the emergency stop alone (KAN-12749): never shown. */
  stopOnly?: string;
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
  /** With no EndpointId: the key its emergency stop goes by as well, while the person has yet to say which printer it is (KAN-13412). */
  stopId?: string;
  /** Its `stopId` is a guess: that printer was never met at this entry's address (`InstanceConfig.stopGuess`). */
  stopGuess?: true;
  /** Its `stopId` was saved by the entry's own network name (`InstanceConfig.stopOwn`). */
  stopOwn?: true;
  /** The EndpointId is that of the printer at the saved address. Whether that is the one that was saved, the person has yet to say. */
  unsure?: true;
  /** With no EndpointId: the printers the person said it is not. One may have its address. */
  notSame?: string[];
  /** Entries of this printer's own network name whose key answers nowhere: drawn in this card, never joined to it (new-key.ts). */
  older?: DirectoryEntry[];
  /** Whether it is the printer of the first of them that nobody has been asked about, set up again: the person says. */
  newKey?: NewKeyQuestion;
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
  /** What the person said of printers with a new key (new-key.ts). */
  newKeys?: NewKeyAnswer[];
  /** Old keys that answered when they were asked, though no list says so (`newKeys.heard`). */
  heardKeys?: string[];
  /** This network has been searched to its end, and the account's list is known: only then does a key answer nowhere. */
  looked?: boolean;
}

export interface Directory {
  /** Saved entries without a key, and the printer each turned out to be: its key is to be kept with it (KAN-13412). */
  joined?: Array<{ saved: InstanceConfig, id: string }>;
  /** Saved entries without a key that may be a printer known here: the person says. */
  questions?: SamePrinterQuestion[];
  /** Entries without a key whose stop is to be kept to another printer's key than now, or to none (null). */
  stopIds?: Array<{ saved: InstanceConfig, id: string | null, guess?: true, own?: true }>;
  /** Printers said to be one with a new key, whose old key has answered: that holds no longer. */
  newKeysOver?: NewKeyQuestion[];
  /** The keys of printers with one network name that all answer: they are two. */
  apart?: string[];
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
  // The name the person gave it, once it is settled which printer it is, or is not (KAN-13412).
  const name = (((s.endpointId || s.notSame?.length) && s.ownName) || s.name || '').trim()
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

/**
 * The LAN printer a saved entry is: by EndpointId, else by address. An entry without a key is never followed to another
 * address by its name: two printers can carry one name (KAN-13412, same-printer.ts).
 */
function lanForSaved (found: LanPrinter[], s: InstanceConfig): LanPrinter | undefined {
  if (s.endpointId) {
    const byId = found.find(l => l.endpointId === s.endpointId)
    if (byId) return byId
  }
  const byHost = lanAt(found, hostOf(s.apiUrl))
  // A saved EndpointId and a different one at that address: someone else's printer took the address.
  if (byHost && s.endpointId && byHost.endpointId && byHost.endpointId !== s.endpointId) return undefined
  // KAN-9809: an older entry (no EndpointId) whose name says it is not the printer now at its address: DHCP, or another
  // laptop's hotspot, handed the address to someone else. An address is not an identity.
  if (byHost && !s.endpointId) {
    if (byHost.endpointId && idTexts(s.notSame).includes(idText(byHost.endpointId))) return undefined
    if (apart(compareNames(savedNames(s), [byHost.name, byHost.mdnsHost]))) return undefined
  }
  return byHost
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
    const mine = idText(s.endpointId ?? id)
    // The person said this entry is not the printer that is open: its card's stop is not that printer's (KAN-13412).
    if (!s.endpointId && liveId && idTexts(s.notSame).includes(liveId)) return false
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

  const { idFor, joined, questions, stops, stopIds, unsure, guessed, named } = keysOfSaved(src, isLive, now)

  const cloud: DirectoryEntry[] = src.account.map(c => {
    const lan = src.found.find(l => !claimedLan.has(l) && sameLanPrinter(l, c.id, c.name))
    if (lan) claimedLan.add(lan)
    // A printer without a key of its own (software that predates it) is known by its address alone.
    const saved = ownFirst(src.saved.filter(s =>
      idFor(s) === c.id.toLowerCase() || (!idFor(s) && !!lan && !lan.endpointId && lanForSaved([lan], s) === lan)))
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
    } else if (lan || besideBrowser(c.id)) {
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
      name: ownNameOf(saved) ?? c.name,
      endpointId: c.id,
      health,
      detail,
      host: lan?.host ?? null,
      active,
      linkedTo: 'mine',
      cloud: c,
      saved,
      lan,
      route,
      nearby,
      beside: besideFor(c.id)
    }
  })

  /** How far the key its stop goes by is the entry's own. Also for a row shown as a printer the person has yet to confirm. */
  const stopFlags = (s: InstanceConfig) => ({ ...(guessed.has(s) ? { stopGuess: true as const } : {}), ...(named.has(s) ? { stopOwn: true as const } : {}) })

  /** Where else the stop of a row without a key goes, and which printers the person said it is not. */
  const stopFacts = ([s]: InstanceConfig[], row: Pick<DirectoryEntry, 'stopId' | 'notSame'> = {}) => {
    const stopId = row.stopId ?? stops.get(s)
    const notSame = [...new Set([...idTexts(row.notSame), ...idTexts(s.notSame)])]
    return { ...(stopId ? { stopId } : {}), ...(stopId ? stopFlags(s) : {}), ...(notSame.length ? { notSame } : {}) }
  }

  const local: DirectoryEntry[] = []
  for (const s of src.saved) {
    if (claimedSaved.has(s)) continue
    // An older entry (an address, or a .local name, with no key) is the printer same-printer.ts says it is, or its own.
    const endpointId = typeof s.endpointId === 'string' ? s.endpointId : idFor(s)
    const byKey = endpointId ? src.found.find(l => l.endpointId?.toLowerCase() === endpointId.toLowerCase()) : undefined
    const atHost = lanForSaved(src.found, s)
    const lan = byKey ?? (atHost && (!atHost.endpointId || atHost.endpointId.toLowerCase() === endpointId?.toLowerCase()) ? atHost : undefined)
    // Saved twice (an address and a name, or two addresses): one entry. With no key on either side, by one address, or by
    // the same name and serial (KAN-5989); never by the name alone.
    const same = local.find(e => endpointId || e.endpointId
      ? !!endpointId && e.endpointId?.toLowerCase() === endpointId.toLowerCase()
      : (!!lan && e.lan === lan) || e.saved.some(o => hostOf(o.apiUrl) === hostOf(s.apiUrl) || compareNames(savedNames(o), savedNames(s)) === 'same'))
    if (same) {
      // Saved with its key as well: the row is that printer's.
      if (!unsure.has(s)) delete same.unsure
      // The name a person gave it is kept, whichever entry holds it.
      if (!same.lan && !same.saved.some(o => namedOnly(o)) && namedOnly(s)) same.name = savedName(s)
      same.saved = ownFirst([...same.saved, s])
      same.name = ownNameOf(same.saved) ?? same.name
      if (isLive(s, endpointId)) same.active = 'local'
      if (!same.endpointId) Object.assign(same, stopFacts([s], same))
      else if (same.unsure) {
        // Of several entries the least certain counts.
        if (guessed.has(s)) same.stopGuess = true
        if (!named.has(s)) delete same.stopOwn
      }
      continue
    }
    if (lan) claimedLan.add(lan)
    const active = endpointId && src.activeCloudId === endpointId ? 'cloud' : isLive(s, endpointId) ? 'local' : null
    const nearby = nearbyFor(endpointId)
    let health: PrinterHealth
    let detail: string
    if (active && src.local) {
      health = src.local.health
      detail = src.local.detail
    } else if (lan) {
      health = fromLanHealth(lan.health)
      detail = lanDetail(lan)
    } else if (besideBrowser(endpointId)) {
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
    }
    if (active !== 'cloud') ({ health, detail } = settled(health, detail, lan, besideBrowser(endpointId)))
    local.push({
      key: local.some(e => e.key === `local:${s.apiUrl}`) ? `local:${s.apiUrl}#${(endpointId ?? '').toLowerCase()}` : `local:${s.apiUrl}`,
      section: 'local',
      name: ownNameOf([s]) ?? lan?.name ?? savedName(s),
      endpointId,
      health,
      detail,
      host: lan?.host ?? null,
      active,
      // No LAN probe on the hosted page: the service's nearby list still says whether someone has linked it.
      linkedTo: lan ? linkedFrom(lan, src) : cloudLinkedTo(src.cloudNearby, endpointId),
      saved: [s],
      lan,
      nearby,
      beside: besideFor(endpointId),
      ...(!lan && !active && src.lanAccess && src.lanAccess !== 'granted' ? { unasked: src.lanAccess } : {}),
      ...(unsure.has(s) ? { unsure: true as const, ...stopFlags(s) } : {}),
      ...(endpointId ? {} : stopFacts([s]))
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
    return {
      key: `found:${row.key}`,
      section: 'found',
      name: row.name,
      endpointId: row.lan?.endpointId ?? row.cloudId ?? row.nearby?.endpointId ?? null,
      health: row.lan ? fromLanHealth(row.lan.health) : !row.host && heard(row.nearby) ? 'nearby' : 'available',
      detail: row.meta,
      host: row.host,
      active: null,
      linkedTo,
      saved: [],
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
    // Without a key and with no printer at its address that it can be: what answers there is another one (KAN-13412).
    if (!id && !e.lan) continue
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
      e.detail = e.lan || besideBrowser(id) ? 'On this network' : 'Available over the cloud'
    }
  }

  // By its key, whatever its card says of it: the locked, the ones only heard over Bluetooth, and the open one too.
  const answers = (e: DirectoryEntry) => !!src.heardKeys?.includes(keyOf(e)) || !!(e.active || e.lan || e.beside || e.route || e.stopOnly || heard(e.nearby)) ||
    (!!e.cloud && (e.cloud.online || !!src.status[e.cloud.id]?.reachable)) || !['offline', 'searching'].includes(e.health)
  const older = src.looked ? foldOlder([...cloud, ...local, ...found], answers, src.newKeys ?? []) : { gone: new Set<DirectoryEntry>(), over: [], apart: [] }
  const shown = (list: DirectoryEntry[]) => older.gone.size ? list.filter(e => !older.gone.has(e)) : list

  const foreign = foreignEntries(src.foreign ?? [])
  return { cloud: shown(cloud), local: shown(local), found, foreign, joined, questions, stopIds, newKeysOver: older.over, apart: older.apart }
}

/** An address saved with the printer's own key comes before one that only joined it. */
function ownFirst (saved: InstanceConfig[]): InstanceConfig[] {
  return [...saved.filter(s => s.endpointId), ...saved.filter(s => !s.endpointId)]
}

/** Every printer whose key is known here, with what each list says of it (same-printer.ts). */
function keyedPrinters (src: DirectorySources, now: number): KeyedPrinter[] {
  const all = new Map<string, KeyedPrinter>()
  const of = (key: string, shown: string): KeyedPrinter => {
    const id = idText(key)
    const known = all.get(id)
    if (known) return known
    const added: KeyedPrinter = { id, shown, names: [], heard: [], hostsNow: [], hostsSaved: [], secureNames: [], proven: false, present: false }
    all.set(id, added)
    return added
  }
  const secure = (p: KeyedPrinter, name: string | null) => {
    if (!name) return
    p.secureNames.push(name)
    if (knownReachable(name, now)) p.proven = true
  }
  for (const c of src.account) {
    const p = of(c.id, c.name)
    p.names.push(c.name)
    secure(p, secureNameOf(c))
    // Read over its own key: through Muon3D or Bluetooth.
    if (src.status[c.id]?.reachable) p.proven = true
    if (c.online) p.present = true
  }
  for (const c of src.cloudNearby) {
    // Locked by its owner: not this person's saved printer to ask about.
    if (c.access === 'locked') continue
    const p = of(c.printerId, c.name)
    p.names.push(c.name)
    p.hostsNow.push(...c.localAddrs.filter(a => typeof a === 'string').map(a => a.toLowerCase()))
    secure(p, secureNameOf({ secure_name: c.secureName }))
    // Muon3D lists it here because the printer holds its link with its own key now.
    p.proven = true
  }
  for (const s of src.saved) {
    if (!s.endpointId) continue
    const p = of(s.endpointId, savedName(s))
    p.names.push(...savedNames(s))
    if (/^https:/i.test(s.apiUrl)) secure(p, hostOf(s.apiUrl))
    else p.hostsSaved.push(hostOf(s.apiUrl))
  }
  for (const l of src.found) {
    if (!l.endpointId) continue
    const p = of(l.endpointId, l.name)
    const names = [l.name, l.mdnsHost].filter((n): n is string => !!n)
    // Plain HTTP proves nothing: anything there can say it is this printer.
    if (/^https:/i.test(l.apiUrl)) p.proven = true
    p.heard.push(...names)
    p.hostsNow.push(...lanAddresses(l))
    p.present = true
  }
  for (const n of src.nearby) {
    if (!n.endpointId || !heardRecently(n, now)) continue
    const p = of(n.endpointId, n.display || n.localName)
    p.heard.push(n.display, n.localName)
    p.present = true
  }
  for (const p of all.values()) {
    if (src.viaBluetooth?.(p.id)) p.proven = true
    if (p.proven) p.present = true
  }
  return [...all.values()]
}

/** The key each saved entry holds, or turned out to have. */
function keysOfSaved (src: DirectorySources, isLive: (s: InstanceConfig) => boolean, now: number) {
  const ids = new Map<InstanceConfig, string>()
  const joined: Array<{ saved: InstanceConfig, id: string }> = []
  const questions: SamePrinterQuestion[] = []
  const stops = new Map<InstanceConfig, string>()
  const stopIds: NonNullable<Directory['stopIds']> = []
  const guessed = new Set<InstanceConfig>()
  const named = new Set<InstanceConfig>()
  const unsure = new Set<InstanceConfig>()
  const old = src.saved.filter(s => !s.endpointId)
  const printers = old.length ? keyedPrinters(src, now) : []
  for (const s of old) {
    const at = lanAt(src.found, hostOf(s.apiUrl))
    const { id, sure, question, stopId, guess } = whichPrinter(s, printers, { live: isLive(s), answered: !!at && !at.endpointId, at: at?.endpointId })
    if (question) questions.push(question)
    // Kept from before, unless its printer turned out to have another serial or somebody else is at the entry's address
    // on this network; else whom it is taken for now.
    const before = stopIdOf(s)
    const known = printers.find(p => p.id === before)
    const host = hostOf(s.apiUrl)
    const listed = printers.some(p => p.hostsNow.includes(host)) && !known?.hostsNow.includes(host)
    const gone = listed || (!!at && at.endpointId?.toLowerCase() !== before)
    const kept = gone || (known && !mayBe(s, known.id, [...known.names, ...known.heard])) ? null : before
    const stop = kept ?? stopId
    if (stop) stops.set(s, stop)
    // Kept with the entry only where the printer is at its address: before, its key was saved there and then.
    const keep = kept ?? (sure ? null : id)
    // A guess until that printer is met at this entry's address.
    const aGuess = kept ? !!s.stopGuess && !known?.hostsNow.includes(host) : !!stop && !!guess
    if (aGuess) guessed.add(s)
    const guessing = !!keep && aGuess
    // Only one that is kept with the entry: a printer elsewhere that merely goes by that name is not.
    const keeps = printers.find(p => p.id === keep)
    const own = !!keep && (kept ? !!s.stopOwn : !!keeps && byNetworkName(s, [...keeps.names, ...keeps.heard]))
    if (own) named.add(s)
    if ((keep !== (s.stopId ?? null) || guessing !== !!s.stopGuess || own !== !!s.stopOwn) && !s.temporary && !s.discovered) {
      stopIds.push({ saved: s, id: keep, ...(guessing ? { guess: true as const } : {}), ...(own ? { own: true as const } : {}) })
    }
    if (!id) continue
    ids.set(s, id)
    if (!sure) unsure.add(s)
    // The one Control is connected to learns its key from the printer itself (learnActiveIdentity).
    if (sure && !isLive(s) && !s.temporary && !s.discovered) joined.push({ saved: s, id })
  }
  return { idFor: (s: InstanceConfig): string | null => typeof s.endpointId === 'string' ? s.endpointId.toLowerCase() : ids.get(s) ?? null, joined, questions, stops, stopIds, unsure, guessed, named }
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
 * What to change about saved printers, given what the search found: their
 * `.local` name, and the address they answer at now. A printer saved by name
 * keeps its name: mDNS follows it already. The entry Fluidd is connected
 * through is left alone, and so is one without a key: which printer that is
 * is decided first (`Directory.joined`). `blocked` says this page may not reach IPv4 addresses, so a printer
 * saved by IP moves to the `.local` name it answered at.
 */
export function savedUpdates (saved: InstanceConfig[], found: LanPrinter[], blocked = false): Array<{ apiUrl: string, changes: Partial<InstanceConfig>, sameAs: string }> {
  const updates: Array<{ apiUrl: string, changes: Partial<InstanceConfig>, sameAs: string }> = []
  for (const s of saved) {
    if (s.active || !s.endpointId) continue
    const lan = lanForSaved(found, s)
    if (!lan?.endpointId) continue
    const changes: Partial<InstanceConfig> = {}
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
    if (Object.keys(changes).length) updates.push({ apiUrl: s.apiUrl, changes, sameAs: s.endpointId })
  }
  return updates
}
