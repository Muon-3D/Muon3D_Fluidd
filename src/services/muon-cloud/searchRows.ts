/**
 * Welcome's one printer list (ADR 0032; KAN-434): what the LAN sweep found,
 * what the Muon3D service sees on this network, and what this page heard over
 * Bluetooth, one row per printer.
 *
 * Before its Wi-Fi is set, an M1 is on nobody's network: this page finds it
 * over Bluetooth or not at all. So a printer heard nearby lists with the rest,
 * and the line under its name says where it was found. A printer both on this
 * network and nearby lists once.
 *
 * Joins: the service's printer id is the printer's EndpointId, which `INFO`
 * names, the advertisement starts and `/server/muon/identity` publishes
 * (KAN-403). A printer whose software predates that has only a name, and the
 * printer advertises the same name its screen shows (`walnut-8987` is
 * "Walnut · 8987", ADR 0032 D6).
 */
import { stillLinked } from './just-unlinked'
import type { CloudPrinter } from './api'
import { lanLinkAvailability, nearbyHost, sameLanPrinter, sameNamedPrinter, type CloudNearbyPrinter, type LanPrinter } from './discovery'
import { isPrinter, nearbyState, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { heardRecently } from '@/services/muon-ble/heard'
import { bluetoothLinkUp, wantsBluetoothFor } from '@/services/muon-ble/link'

/**
 * What a row's main button does:
 * - `open`: this network, at `host`.
 * - `open-cloud`: a printer on the account, through the service's relay.
 * - `open-bluetooth`: a printer on the account with no Wi-Fi, over Bluetooth.
 * - `set-up`: a new printer heard nearby.
 * - `nearby-info`: a set-up printer heard nearby that this page cannot open.
 */
export type RowAction = 'open' | 'open-cloud' | 'open-bluetooth' | 'set-up' | 'nearby-info'

export interface SearchRow {
  /** A nearby printer with no advertisement: ask the printer whether it is set up before offering setup. */
  checkFirst?: boolean;
  key: string;
  name: string;
  /** Its address on this network, when known. */
  host: string | null;
  meta: string;
  /** Why it can or cannot be linked, in words. */
  status: string;
  linked: boolean;
  canLink: boolean;
  /** Set when the service sees it: the code is then asked for through the service. */
  cloudId?: string;
  lan?: LanPrinter;
  /** Set when this page heard it over Bluetooth. */
  nearby?: NearbyPrinter;
  action: RowAction;
}

export interface SearchSources {
  found: LanPrinter[];
  cloud: CloudNearbyPrinter[];
  nearby: NearbyPrinter[];
  /** The signed-in account's printers. */
  account: CloudPrinter[];
  /** The account's printers, where `account` is left empty because they are already listed. */
  owners?: CloudPrinter[];
  /** The service's whole nearby list and everything found here, where `cloud` and `found` are cut to what is not yet shown. */
  listed?: CloudNearbyPrinter[];
  answering?: LanPrinter[];
  email: string | null;
}

function cloudRow (key: string, name: string, host: string | null, linked: boolean, mine: boolean, cloudId: string, lan?: LanPrinter): SearchRow {
  const status = !linked
    ? 'not linked to an account'
    : mine ? 'in your account' : 'linked to another account'
  return {
    key,
    name,
    host,
    meta: `${host ?? 'address unknown'} · ${status}`,
    status,
    linked,
    canLink: !linked,
    cloudId,
    lan,
    action: 'open'
  }
}

function heardAs (p: NearbyPrinter): string {
  return p.display || p.localName
}

/** The radio has room for the model, three letters and the four characters: `muon-m1-mal8a7f` is "Mallow · 8A7F". */
function sameCutName (advertised: string, name: string): boolean {
  const cut = /^muon-m\d+-([a-z-]{0,3})([0-9a-f]{4})$/.exec(advertised.trim().toLowerCase())
  const whole = /^(?:muon[- ])?([a-z]+)[^a-z0-9]+([0-9a-f]{4})$/.exec(name.trim().toLowerCase())
  return !!cut && !!whole && cut[2] === whole[2] && whole[1].startsWith(cut[1].replace(/-+$/, ''))
}

/** "Set up · nearby", with the busy flag when another device holds the printer's one slot. */
function nearbyNote (p: NearbyPrinter, what: string | null): string {
  const busy = p.advert?.busy ? ' · busy with another device' : ''
  return `${what ? `${what} · ` : ''}nearby${busy}`
}

/**
 * KAN-12833: whether a printer found on this network is one of the account's: by the id it reports. For one that
 * reports none, only where the service lists one of the account's printers at its address now, lists no other there, and
 * nothing else there answers with an id. Otherwise nothing is claimed.
 */
export function inAccountList (
  lan: { endpointId?: string | null, host: string },
  account: ReadonlyArray<{ id: string }>,
  listed: ReadonlyArray<{ printerId: string, localAddrs: ReadonlyArray<string> }> = [],
  answering: ReadonlyArray<{ endpointId?: string | null, host: string }> = []
): boolean {
  const owns = (id: string) => account.some(p => p.id.toLowerCase() === id.toLowerCase())
  if (lan.endpointId) return owns(lan.endpointId)
  const host = lan.host.toLowerCase()
  const there = listed.filter(c => c.localAddrs.includes(host))
  return there.length > 0 && there.every(c => owns(c.printerId)) &&
    !answering.some(l => !!l.endpointId && l.host.toLowerCase() === host && !owns(l.endpointId))
}

/** Printing, paused and error come before set-up: a printer that reports one of them is opened. */
function atWork (lan: LanPrinter | undefined): boolean {
  const state = lan?.health?.state
  return state === 'printing' || state === 'paused' || state === 'error'
}

export function searchRows (sources: SearchSources): SearchRow[] {
  const { found, cloud, nearby, account } = sources
  const isMine = (id: string) => account.some(p => p.id === id)
  const rows: SearchRow[] = []

  for (const l of found) {
    const c = cloud.find(x => sameLanPrinter(l, x.printerId, x.name))
    if (c) {
      rows.push(cloudRow(c.printerId, l.name, l.host, stillLinked(c.printerId, c.linked), isMine(c.printerId), c.printerId, l))
      continue
    }
    const linked = stillLinked(l.endpointId, l.link.phase === 'linked')
    // KAN-12833: by the printer's id in the account's own list. Its owner's email is hidden from the network.
    const mine = linked && inAccountList(l, sources.owners ?? account, sources.listed ?? cloud, sources.answering ?? found)
    const { canShow, note } = lanLinkAvailability(l.link, l.endpointId, sources.email ?? undefined)
    rows.push({
      key: l.host,
      name: l.name,
      host: l.host,
      meta: `${l.host} · ${linked ? (mine ? 'in your account' : 'linked to an account') : note}`,
      status: note,
      linked,
      canLink: canShow,
      lan: l,
      action: 'open'
    })
  }
  for (const c of cloud) {
    if (found.some(l => sameLanPrinter(l, c.printerId, c.name))) continue
    rows.push(cloudRow(c.printerId, c.name, nearbyHost(c.localAddrs), stillLinked(c.printerId, c.linked), isMine(c.printerId), c.printerId))
  }

  // KAN-14760: "unlinked" alone says nothing about setup. A name-only join is not an identity.
  for (const row of rows) {
    const id = row.lan?.endpointId ?? row.cloudId
    if (!id || row.linked || isMine(id) || row.lan?.link.phase === 'linked' || atWork(row.lan)) continue
    const listed = cloud.find(c => c.printerId === id)
    if (listed?.access === 'locked' || (row.cloudId && row.cloudId !== id)) continue
    const setup = row.lan?.endpointId ? row.lan.setup ?? listed?.setup : listed?.setup
    if (setup === 'new' || setup === 'in_progress') {
      row.action = 'set-up'
      row.canLink = false
      row.meta = row.status = 'not set up yet'
    }
  }

  for (const p of nearby) {
    // Already listed from this network: say it is nearby too.
    const same = rows.find(r =>
      (r.cloudId && isPrinter(p, r.cloudId)) ||
      (!!r.lan?.endpointId && isPrinter(p, r.lan.endpointId)) ||
      (!r.cloudId && !!r.lan && !r.lan.endpointId && !!p.localName && (sameNamedPrinter(p.localName, r.lan.name) || sameCutName(p.localName, r.lan.name))))
    if (same) {
      if (!same.nearby) {
        same.nearby = p
        same.meta = `${same.meta} · nearby`
        // A reset printer may already be back on Wi-Fi. Offer setup only
        // with an unclaimed advert matched by identity, never by name alone.
        const id = same.cloudId ?? same.lan?.endpointId
        if (id && !same.linked && !isMine(id) && !atWork(same.lan) && p.advert?.unclaimed && isPrinter(p, id)) {
          same.action = 'set-up'
          same.status = 'not set up yet'
        }
        // The service sees it but this page has no address for it: the radio is the way in.
        if (!same.host && same.cloudId && isMine(same.cloudId)) same.action = 'open-bluetooth'
      }
      continue
    }
    const owned = account.find(a => isPrinter(p, a.id))
    if (owned) {
      rows.push({
        key: owned.id,
        name: owned.name,
        host: null,
        meta: nearbyNote(p, 'In your account'),
        status: 'in your account',
        linked: true,
        canLink: false,
        cloudId: owned.id,
        nearby: p,
        // Online: the relay, which leaves the printer's one Bluetooth slot free.
        action: owned.online ? 'open-cloud' : 'open-bluetooth'
      })
      continue
    }
    const setUp = p.advert ? !p.advert.unclaimed : null
    // KAN-5974: this page is connected to it over Bluetooth right now (it stopped advertising while linked): it is
    // reachable, and a click reconnects with no chooser, not a printer to set up or a stranger to refuse. "Connected"
    // only while the route reports the link up; held, or chosen and heard lately, but not up (hung up) is Nearby.
    const eid = p.endpointId
    if (eid && (p.held || (wantsBluetoothFor(eid) && heardRecently(p, nearbyState.now || Date.now())))) {
      const up = bluetoothLinkUp(eid)
      rows.push({
        key: `ble:${p.deviceId}`,
        name: heardAs(p),
        host: null,
        meta: up ? 'Connected · Bluetooth' : 'Nearby · Bluetooth',
        status: up ? 'connected over Bluetooth' : 'nearby over Bluetooth',
        linked: false,
        canLink: false,
        nearby: p,
        action: 'open-bluetooth'
      })
      continue
    }
    rows.push({
      key: `ble:${p.deviceId}`,
      name: heardAs(p),
      host: null,
      meta: nearbyNote(p, setUp === null ? null : setUp ? 'Set up' : 'New'),
      status: setUp ? 'set up, and not on this network' : setUp === null ? 'nearby' : 'not set up yet',
      linked: false,
      canLink: false,
      nearby: p,
      // Unknown (no advertisement) is tried as new: the printer refuses a
      // stranger once it is set up, and the setup flow says so.
      action: setUp ? 'nearby-info' : 'set-up',
      // No advertisement (a chooser pick): not known to be new, so Connect over Bluetooth first (KAN-4828).
      ...(setUp === null ? { checkFirst: true } : {})
    })
  }
  return rows
}
