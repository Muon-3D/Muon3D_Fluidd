import { isNewPrinter, noteFoundNew, openSetup, setupPage } from '@/services/muon-setup/waiting'
import Vue from 'vue'
import i18n from '@/plugins/i18n'
import { deferred } from '@/services/muon-cloud/deferred-open'
import { spokenName } from '@/services/control/real-name'
import { namesAnotherAccount, stillLinked, wasJustUnlinked } from '@/services/muon-cloud/just-unlinked'
import { Component, Mixins, Watch } from 'vue-property-decorator'
import consola from 'consola'
import type { InstanceConfig } from '@/store/config/types'
import StateMixin from './state'
import { cloudState, dropCloudConnection, rememberBluetoothOnly } from '@/services/muon-cloud/state'
import { addressesOfNetwork, plainWays, rememberAddresses } from '@/services/muon-cloud/known-addresses'
import { localSession } from '@/services/muon-cloud/local-session'
import { formatScanNetwork } from '@/services/muon-cloud/scan-network'
import { deletionState } from '@/services/muon-cloud/deletion'
import { foundOpenFor } from '@/services/muon-cloud/found-open'
import {
  activateCloudPrinter,
  activateLocalPrinter,
  activationState,
  cancelActivation,
  SwitchSuperseded,
  MANAGED_API_URL
} from '@/services/muon-cloud/activate'
import { tryLocalUpgrade } from '@/services/muon-cloud/auto-local'
import { switchBusy } from '@/services/muon-cloud/switch-busy'
import { isWebTransportApiUrl, WT_API_URL } from '@/services/muon-cloud/origin'
import {
  discoverPrinters,
  discoveryState,
  instanceFor,
  instanceForHost,
  isOwnHotspot,
  lanAddresses,
  pageIsSecure,
  askedOnlyListed,
  refreshKnownPrinters,
  searchedThrough,
  unfinishedSearch,
  localNetworkPermission
} from '@/services/muon-cloud/discovery'
import {
  hostOf,
  printerDirectory,
  savedUpdates,
  type CardAction,
  type Directory,
  type DirectoryEntry,
  type LocalLive,
  type PrinterHealth
} from '@/services/muon-cloud/directory'
import { sameAs, stopBy } from '@/services/muon-cloud/same-printer'
import { keepAnswer, keyOf, networkNameOf, newKeys, type NewKeyQuestion } from '@/services/muon-cloud/new-key'
import { oldKeyAnswers } from '@/services/muon-cloud/ask-old-key'
import { forgetKey } from '@/services/muon-cloud/forget-key'
import { hasSession } from '@/services/muon-cloud/api'
import { freshNearby, presenceClock } from '@/services/muon-cloud/local-presence'
import { activeSlug, cancelNearbyRetry, forgetPagePicks, forgetPageTarget, isActiveSlug, noteOpenStarted, openPrinterAt, pageOf, printerPath, slugForInstance } from '@/services/printer-pages'
import { currentOpenGeneration, sinceAllPrinters } from '@/services/printer-pages/generation'
import { stopRunning } from '@/services/control/stop-running'
import { forgetCardStop } from '@/services/control/card-stop'
import { STOP_STILL_SENT, letGoAfterStops, stopsOver } from '@/services/control/after-stops'
import { scopedPath } from '@/router/printerPagePaths'
import { bluetoothWhy as whyNoBluetooth, type BluetoothWhy } from '@/services/muon-ble/unavailable'
import { isPrinter, lookNearby, nearbyState, permittedPrinterFor, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { startPairing } from '@/services/muon-ble/pairing'
import { bleRetryState, retryBluetooth } from '@/services/muon-ble/retry'
import { bluetoothCarrying, remoteRouteKind, reconnectBluetooth, leaveBluetoothRoute, releaseBluetoothLink, stopUsingBluetoothFor, useBluetoothFor, wantsBluetoothFor } from '@/services/muon-ble/link'
import { beginOpen, chooseRouteMode, endOpen, retryAuto, routeMode, type AutoMove, type Route, type RouteMode } from '@/services/muon-cloud/route-choice'
import { bluetoothReason, routeMenuItems, type RouteMenuFacts } from '@/services/muon-cloud/route-menu'
import type { BleDevice } from '@/services/muon-ble/webBluetooth'
import { besideAddrs, connectInPlace, localFailure, noWayHere, probeSecureApi, QUICK_MS, LOCAL_ACCESS_BLOCKED, NOT_ON_YOUR_NETWORK, REBINDING_FIX, REBINDING_LINE, type InPlaceResult, type LocalFailure, type SecureReach } from '@/services/muon-cloud/connect-in-place'
import { chooseRelay, clearRelayChoice, mayTrySecureName, relayChosen, secureNameOf } from '@/services/secure-origin/hosted'
import { wtTargetById } from '@/services/muon-cloud/wt-route'
import { allowPlain, hostName, plainKey } from '@/services/muon-cloud/plain-choice'
import { insecureDetail, insecureLine, whyNotSecure } from '@/services/muon-cloud/why-not-secure'
import { connectByAddress, directFailure, LNA_PREPROMPT, type DirectResult } from '@/services/muon-cloud/direct-address'
import { savedSecureName } from '@/services/muon-cloud/saved-address'
import { stopAsking } from '@/services/muon-cloud/secure-head-start'
import { cantReachLine, lnaSupported, noWayHereLine, otherWaysLine, stillTryingLine, weakLine } from '@/services/muon-cloud/ways-in'
import { bluetoothSupport } from '@/services/muon-ble/webBluetooth'
import { isPrivateAddress } from '@/services/muon-cloud/private-address'
import { isOpenableAddr, localRoute, mdnsHostFromName, NOT_ON_NETWORK, type LocalRoute } from '@/services/muon-cloud/local-route'
import { lanPrinterAccess, type AccessAsk, type AccessClient } from '@/services/muon-access/api'
import type { RouteProblem } from '@/components/muon-cloud/PrinterRouteProblem.vue'
import { noPermissionProblem, permissionRefused, PrinterAccessRefused, requestRefused } from '@/services/managed-transport/refusal'
import { printerName } from '@/services/secure-origin'
import { PRODUCT_FULL } from '@/services/suite/product-name'

/**
 * The longest a row stays busy with one open. The slowest open is bounded
 * below this (`REMOTE_OPEN_TIMEOUT_MS`, `LOCAL_OPEN_TIMEOUT_MS`); this is the
 * backstop for a step that has no bound of its own.
 */
export const RUN_TIMEOUT_MS = 60_000

class RunTimeout extends Error {}

/** The service's nearby entry for a printer id. The directory matches ids without case, so does this. */
function nearbyOf (id: string) {
  const want = id.toLowerCase()
  const list = freshNearby({ cloudNearby: discoveryState.cloud, cloudNearbyAt: discoveryState.cloudAt, presenceNow: presenceClock() })
  return list.find(c => c.printerId.toLowerCase() === want)
}

/**
 * An address the printer itself told this browser (KAN-4898): its `.local` name from identity (live over Bluetooth
 * or LAN, or kept with a saved printer), else a LAN address it was saved or seen at. Never the guess from its display name.
 */
function printerSaidAddr (e: DirectoryEntry): string | null {
  const said = [
    e.lan?.mdnsHost,
    ...(e.saved ?? []).map(s => s.mdnsHost),
    e.host,
    ...(e.saved ?? []).map(s => hostOf(s.apiUrl))
  ]
  return said.find(a => isOpenableAddr(a) && !isOwnHotspot(a)) ?? null
}

/** How Connect locally would reach this printer from this page (KAN-2529). */
export function localRouteOf (e: DirectoryEntry): LocalRoute {
  const id = e.cloud?.id ?? e.endpointId
  const nearby = (id ? nearbyOf(id) : undefined) ?? e.beside
  return localRoute({
    hosted: mayTrySecureName(),
    host: e.host,
    // The account's own name for the printer, else the one the service gives a printer beside this browser (KAN-5459):
    // an Open printer is for anyone, signed in or not. Else the one it was saved at: the list lacks a printer that is
    // off the internet, or reaches it from another address than this browser.
    secureName: secureNameOf(e.cloud) ?? secureNameOf({ secure_name: nearby?.secureName }) ?? savedSecureName(e.saved),
    pageHost: window.location.hostname,
    mdnsHost: e.lan?.mdnsHost ?? e.saved?.find(s => s.mdnsHost)?.mdnsHost ?? mdnsHostFromName(e.cloud?.name ?? e.name),
    printerSaid: printerSaidAddr(e),
    nearby,
    nearbyChecked: discoveryState.cloudChecked,
    blockedByPage: !!discoveryState.blockedByPage
  })
}

/**
 * Where Link to my account can reach the printer (I-880): the same resolution as Connect locally. The LAN probe's
 * host, else the service's nearby entry, else the address of the local connection open now, else any route Connect
 * locally can use. Null only when all of those fail.
 */
export function linkTargetOf (e: DirectoryEntry): { printerId: string, host: string } | null {
  const id = idOf(e)
  let printerId = e.row?.cloudId || (id ? nearbyOf(id)?.printerId : undefined) || e.cloud?.id || ''
  // The address of the open local connection; an https one is kept whole so the dialog does not drop its scheme.
  const live = e.active === 'local'
    ? (e.saved ?? []).map(s => /^https:\/\//i.test(s.apiUrl) ? s.apiUrl.replace(/\/+$/, '') : hostOf(s.apiUrl)).find(Boolean) ?? ''
    : ''
  const host = e.host || live
  // Just unlinked: the service's entry is the stale one, so a printer with an address here is asked there.
  if (host && wasJustUnlinked(id)) printerId = ''
  if (printerId || host) return { printerId, host: host ?? '' }
  // The route Connect locally would take names where the printer is: its secure name, or the address the page can open.
  const route = localRouteOf(e)
  if (route.kind === 'secure') return { printerId: '', host: route.name }
  if (route.kind === 'page') return { printerId: '', host: route.host }
  return route.kind === 'none' ? null : { printerId: '', host: '' }
}

/** The service's nearby entry for this printer. */
function besideOf (e: DirectoryEntry) {
  const id = idOf(e)
  return (id ? nearbyOf(id) : undefined) ?? e.beside
}

/** Every name this printer goes by here: its display name, its account's, and the ones it was saved under. */
function namesOf (e: DirectoryEntry): string[] {
  return [e.name, e.cloud?.name, besideOf(e)?.name, ...(e.saved ?? []).flatMap(s => [s.mdnsHost?.replace(/\.local\.?$/i, ''), s.name])]
    .filter((n): n is string => !!n)
}

/** Every plain way in to this printer that is known here (KAN-12442), best first. */
function plainWaysOf (e: DirectoryEntry): string[] {
  return plainWays({ id: idOf(e), saved: e.saved, beside: besideOf(e), names: [e.name, e.cloud?.name], hosts: [e.lan?.mdnsHost, e.host] })
}

/** The line under Connect locally: where it goes, or why it cannot. */
function localHint (route: LocalRoute, e: DirectoryEntry, ble: RouteMenuFacts['ble']): string {
  // KAN-9628: the way without a name needs no permission this browser may lack.
  if (route.kind === 'page' && wtTargetById(idOf(e))) return 'Connects on your network, in this tab'
  switch (route.kind) {
    case 'secure': return 'Connects on your network, in this tab'
    case 'page':
      if (lnaSupported()) return 'Connects on your network, in this tab'
      // The entry is greyed out: its line names what does work from here, and nothing else (KAN-13772).
      if (e.cloud?.online) return `Needs its secure address. Use the cloud${bluetoothReason(ble) ? '' : ' or Bluetooth'}`
      if (!bluetoothReason(ble)) return 'Needs its secure address. Use Bluetooth'
      return i18n.t(idOf(e) && printerLinkState(e) === 'link' ? 'app.connect.other_ways' : 'app.connect.other_ways_linked').toString()
    case 'lan': return e.host ?? ''
    case 'none': return route.reason
  }
}

/** The id a printer is reached by over any route: the account's, else the one it publishes. */
function idOf (e: DirectoryEntry): string | null {
  return e.cloud?.id ?? e.endpointId
}

export type PrinterLinkState = 'link' | 'linked' | 'linked_elsewhere'

/** Local access, including an open LAN route, doesn't confer account ownership. */
export function printerLinkState (entry: DirectoryEntry): PrinterLinkState {
  // Just unlinked here: the probe, row or service list may still say linked until the printer hears of it. That is
  // only stale when it names this account (a probe that says "mine"), or when nothing on the network says otherwise.
  const unlinkedNow = !entry.cloud && wasJustUnlinked(entry.endpointId ?? entry.lan?.endpointId)
  if (entry.cloud?.shared || entry.beside?.access === 'locked') return 'linked_elsewhere'
  if (namesAnotherAccount(entry)) return 'linked_elsewhere'
  if (entry.cloud || (entry.linkedTo === 'mine' && !unlinkedNow)) return 'linked'
  // Only a probe naming another account (above) still counts: the row and service list are what the unlink just made stale.
  if (unlinkedNow) return 'link'
  if (entry.row?.linked || entry.beside?.linked || entry.lan?.link?.phase === 'linked') return 'linked_elsewhere'
  return 'link'
}

/** The route the open session for this printer is on now, or null when it is not open. */
export function liveRouteOf (e: DirectoryEntry): Route | null {
  if (e.active === 'local') return 'lan'
  if (e.active !== 'cloud') return null
  const id = idOf(e)
  return remoteRouteKind(id)
}

/** The routes this printer offers: the ones it is not on, or all three when it is not open (KAN-2487). */
function routeActionsOf (e: DirectoryEntry): CardAction[] {
  return routeMenuItems(routeFactsOf(e)).map(({ id, label, icon, hint, disabled }) => ({ id, label, icon, hint, disabled }))
}

/**
 * The small route buttons on the Wi-Fi and network page (KAN-5973): one per route that is there now. A route
 * the printer is on counts as there; one that cannot be used is left out, not greyed.
 */
export function routeButtonsOf (e: DirectoryEntry): Array<{ route: Route, id: string, label: string, icon: string, active: boolean }> {
  const live = liveRouteOf(e)
  const names: Record<Route, string> = { lan: 'Connect locally', cloud: 'Connect over the cloud', ble: 'Connect over Bluetooth' }
  return routeMenuItems({ ...routeFactsOf(e), mode: 'auto', live: null })
    .filter(i => !i.disabled || i.route === live)
    .map(i => ({ route: i.route, id: i.id, label: names[i.route], icon: i.icon, active: i.route === live }))
}

/** What the route menu needs to know about this printer, from the live state. */
function routeFactsOf (e: DirectoryEntry): RouteMenuFacts {
  const route = localRouteOf(e)
  const ble = { support: nearbyState.support, heard: !!e.nearby, identified: !!idOf(e), why: whyNoBluetooth()?.text ?? null }
  return {
    mode: routeMode(idOf(e)),
    live: liveRouteOf(e),
    local: { usable: route.kind === 'secure' || route.kind === 'lan' || (route.kind === 'page' && (lnaSupported() || !!wtTargetById(idOf(e)))), hint: localHint(route, e, ble) },
    cloud: { listed: !!e.cloud, online: !!e.cloud?.online },
    ble
  }
}

/**
 * Whether the person has yet to say which printer this card is, or whether it is an older one with a new key: "Connect anyway"
 * then counts for its address alone (KAN-13412).
 */
const byAddressOnly = (e: DirectoryEntry): boolean => !!e.unsure || !!e.newKey

/** What "Connect anyway" is kept under for it: its id, or its address where it has none, or the person has yet to confirm one. */
const choiceKeyOf = (e: DirectoryEntry): string => byAddressOnly(e)
  ? plainKey(null, (e.saved[0] && hostName(e.saved[0].apiUrl)) || plainWaysOf(e)[0])
  : plainKey(idOf(e), plainWaysOf(e)[0])

/** What a failed route says of its own. `asks`: it is the question itself, the one place for "Connect anyway". */
/** `auto`: nobody picked a route, so "Try again" opens the printer as the click did and keeps no choice. */
interface RouteWords { detail?: string, asks?: boolean, nothingLeft?: boolean, auto?: boolean, once?: boolean }

/** Nothing this browser has reached it: said, with what else does (KAN-14059). */
function failNothing (vm: { notice: string | null, askMuonLocal: boolean, failRoute: (e: DirectoryEntry, picked: 'local', line: string, why: LocalFailure, own?: RouteWords) => void }, e: DirectoryEntry, line = cantReachLine(e.name), why: LocalFailure = 'other') {
  vm.notice = null
  // muon3d.local, the page for every printer on this network, is asked about last (Jack, 23 Nov).
  vm.askMuonLocal = true
  vm.failRoute(e, 'local', line, why, { nothingLeft: true, auto: true, detail: otherWaysLine(e.cloud ? true : idOf(e) ? false : null) })
}

const BLUETOOTH_FAILED = "Couldn't connect over Bluetooth."

/** Printers whose "opened through Muon3D" notice has been shown on this page load. */
const toldRelay = new Set<string>()

/**
 * The printer refused an open on its own network. That request carries no Muon3D session (KAN-12490), so while the
 * account holds the printer online it is not this person's answer: the open goes on to Muon3D, as `openOnNetwork` does.
 * With no account route, or when the person picked this one, the refusal stands.
 */
function refusedHere (e: DirectoryEntry, error: unknown, picked = false): { ok: false, why: 'failed' } {
  if (picked || !e.cloud?.online || !permissionRefused(error)) throw error
  return { ok: false, why: 'failed' }
}

/** Counts runs, so one taken over by a chosen route does not clear the row of the one that took over. */
let runCounter = 0

/**
 * Awaited before a printer's connections are taken down for new ones, wherever that is from: a stop may be going out over
 * them (KAN-13413). `mine` is the open this is for: another one since then, and it is given up.
 */
async function afterStops (mine: number): Promise<void> {
  if (!stopRunning() || await stopsOver(() => mine === currentOpenGeneration())) return
  if (mine !== currentOpenGeneration()) throw new SwitchSuperseded()
  activationState.error = STOP_STILL_SENT
  throw new Error(STOP_STILL_SENT)
}

/**
 * Lets go of a connection an open left behind, once no stop runs: never one that a newer open has taken since. Not
 * awaited: the open is done, and the person is not held up by a stop.
 */
function letGoAfterOpen (letGo: () => unknown): void {
  const at = currentOpenGeneration()
  letGoAfterStops(letGo, () => at === currentOpenGeneration())
    .catch(error => { consola.warn('A connection could not be let go of', error) })
}

// A Bluetooth fallback can require rebinding the shared endpoint. Never do
// this over the cloud socket if it came back while preparing the radio.
function managedSocketOpen (id: string) {
  return cloudState.activePrinterId === id && Vue.$socket?.connection?.readyState === 1
}

/**
 * Opens `e` the way `route` says. `auto` is auto mode's own move (the banner's
 * failover, or Connect locally's fall back to Muon3D): it opens the route but
 * records no choice, so nothing becomes held and later plain Connects behave as
 * before (#370).
 */
async function openManagedRoute (e: DirectoryEntry, route?: 'relay' | BleDevice, auto = false, hold = !auto, move?: AutoMove): Promise<boolean> {
  // A printer off the account has no Muon3D route, but Bluetooth reaches it as anyone's (KAN-2487).
  const id = idOf(e)
  if (!id || (!e.cloud && (!route || route === 'relay'))) return false
  const mine = currentOpenGeneration()
  const account = cloudState.account?.id
  const mode = routeMode(id)
  const toRadio = move && route && route !== 'relay' && !wantsBluetoothFor(id)
  // KAN-14567: the page can recover and send work while any of the grants is pending.
  const wanted = () => {
    if (move && ((toRadio && managedSocketOpen(id)) || switchBusy() || mine !== currentOpenGeneration() || account !== cloudState.account?.id || mode !== routeMode(id))) move.abort()
    return !move?.signal.aborted && (!auto || routeMode(id) === 'auto')
  }
  if (!wanted()) return false
  if (stopRunning()) await afterStops(mine)
  if (!wanted()) return false
  const fromRadio = move && route === 'relay' && wantsBluetoothFor(id)
  if (fromRadio) {
    await activateCloudPrinter(id, { move, mayTakeOver: wanted, fromRadio })
    return true
  }
  if (!route || route === 'relay') {
    if (route === 'relay' && hold) chooseRelay(id)
    leaveBluetoothRoute(id)
  } else {
    useBluetoothFor(id, route)
    // Another try gets a fresh link: the old one can look open while it
    // carries nothing (KAN-2080), and reusing it dead-ended "Try again".
    await releaseBluetoothLink(id)
    // Pressed while the link was being hung up.
    if (!wanted()) return false
    if (stopRunning()) await afterStops(mine)
    if (!wanted()) return false
    reconnectBluetooth(id)
  }
  dropCloudConnection(id)
  try {
    if (move) await activateCloudPrinter(id, { move, mayTakeOver: wanted, answerFirst: true })
    else await activateCloudPrinter(id)
  } catch (error) {
    if (move || route || error instanceof SwitchSuperseded || requestRefused(error)) throw error
    const nearby = e.nearby ?? await permittedPrinterFor(id)
    if (!nearby) throw error
    if (stopRunning()) await afterStops(mine)
    if (routeMode(id) !== 'auto') throw new SwitchSuperseded()
    useBluetoothFor(id, nearby.device)
    dropCloudConnection(id)
    await activateCloudPrinter(id)
  }
  return true
}

/**
 * Every printer this browser knows of, and what can be done with each:
 * open it here or through Muon3D, link it, ask for access, set it up,
 * forget it. The header's switcher and the Printers page both list
 * printers this way, so a printer behaves the same in either. Each keeps
 * the dialogs these open in its own template.
 */
/** What follows a Bluetooth pick: open the account's printer, set up a new one, or say where it is listed. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function afterBluetoothPick (vm: any, heard: NearbyPrinter | null) {
  // A dismissed chooser is the person's answer: silent. A failed read already
  // shows its own message (nearbyState.error).
  if (!heard) return
  if (!heard.endpointId) {
    vm.notice = `Couldn't tell which printer ${heard.display || heard.localName || 'that device'} is. ` +
      'Move closer to it and try again.'
    return
  }
  const entry = vm.directory.cloud.find((c: DirectoryEntry) => c.cloud && isPrinter(heard, c.cloud.id))
  if (entry) {
    await vm.connectOverBluetooth(entry, heard)
    return
  }
  // Not on this account. If the account's printers have not loaded, it may be one of them.
  if (!cloudState.ready) {
    vm.notice = 'Your printers are still loading. Try Connect over Bluetooth again in a moment.'
    return
  }
  // The out-of-box path: a printer nobody has set up goes to its set-up (or its link), as from Look nearby.
  const nearbyEntry = vm.directory.found.find((f: DirectoryEntry) => f.nearby?.deviceId === heard.deviceId)
  const known = vm.directory.local.find((l: DirectoryEntry) => l.nearby?.deviceId === heard.deviceId) ??
    // Any but one nobody has set up. One this browser had tried once ('open-bluetooth') was missing here: the person chose
    // Maple in the browser's list a second time, and nothing happened at all (KAN-13413, 24 Dec 2026).
    (nearbyEntry?.row && nearbyEntry.row.action !== 'set-up' ? nearbyEntry : undefined)
  if (known) {
    await vm.pairNearbyPrinter(heard, known.key, true)
    return
  }
  if (nearbyEntry) {
    await vm.openFoundEntry(nearbyEntry, true)
    return
  }
  vm.notice = `${heard.display || heard.localName || 'That printer'} was found over Bluetooth. It is listed with the printers found nearby.`
}

/** Whether the address Control is connected to is a printer's secure name (not the cloud or relay route, not an IP). */
function onSecureName (apiUrl: unknown): boolean {
  try { return printerName(new URL(String(apiUrl ?? '')).hostname) !== null } catch { return false }
}

// For what is drawn inside a card, however deep: the answer to its question, and what an older entry in it offers (NewKeyNote).
@Component({ provide (this: PrinterEntriesMixin) { return { printerEntries: this } } })
export default class PrinterEntriesMixin extends Mixins(StateMixin) {
  get deletionPending (): boolean {
    return deletionState.deleteAfter !== null
  }

  instanceDialogOpen = false
  accountDialog = false
  linkDialog = false
  linkPrinterId = ''
  linkHost = ''
  linkExpectedId = ''
  /** A printer picked for linking before sign-in. */
  pendingLink: DirectoryEntry | null = null
  /** A found tile on an https page, waiting for sign-in to open through the account. */
  pendingOpen: DirectoryEntry | null = null
  busyKey: string | null = null
  private busyRun = 0
  private busyMove: AutoMove | null = null
  openingRoute: Route | null = null
  pairingCardKey: string | null = null
  /**
   * The row a local connect is on from the click to its end. The secure-name probe, the by-address try and the
   * routes after them are separate runs, and the row dropped its spinner between them (KAN-6743).
   */
  holdKey: string | null = null
  /** For an open that goes through several ways: whether the person has gone to All printers since its click. */
  chainWanted: (() => boolean) | null = null
  notice: string | null = null
  /** A route the person picked failed: what happened and the other routes as buttons (nothing switches by itself). */
  routeProblem: RouteProblem | null = null
  /** Auto found no way in: ask whether to open muon3d.local. */
  askMuonLocal = false
  routeProblemEntry: DirectoryEntry | null = null
  /** The row whose last open the printer refused (KAN-12380): it answered, so it is not "can't reach". */
  refusedKey: string | null = null
  /** An address to show as a link under the notice, when a new tab was blocked. */
  noticeLink: string | null = null
  setupDialog = false
  setupForConnect = false
  setupPrinter: NearbyPrinter | null = null
  /** "Ask for access" to a printer on this network (ACC-17). */
  accessDialog = false
  accessClient: AccessClient | null = null
  accessAsk: AccessAsk | null = null
  accessName = ''

  get account () {
    return cloudState.account
  }

  get nearby () {
    return nearbyState
  }

  get bluetoothBusy () {
    return nearbyState.choosing || this.openingRoute === 'ble'
  }

  get bluetoothSearch () {
    return nearbyState.support === 'supported'
  }

  /** Why Bluetooth cannot be used here, said plainly, or null when it can (KAN-4802). */
  get bluetoothWhy (): BluetoothWhy | null {
    return whyNoBluetooth(undefined, this.bluetoothOff)
  }

  get bluetoothOff () {
    return this.bluetoothSearch && nearbyState.radio === 'off'
  }

  get activationError () {
    // The way on is on the printer's own page, not on a list of them (KAN-13413).
    if (activationState.choose) return null
    // Said once: with its buttons, where it has some.
    const { error, quietError } = activationState
    return this.routeProblem?.access || this.routeProblem?.line === error || error === quietError ? null : error
  }

  /** The printer that refused this browser over Bluetooth: Control can pair with it (KAN-1253). */
  get pairingOffer () {
    return activationState.pairing
  }

  pairThisBrowser () {
    if (activationState.pairing) startPairing(activationState.pairing).catch(() => {})
  }

  get searching () {
    return discoveryState.scanning
  }

  get blockedByPage () {
    return discoveryState.blockedByPage
  }

  /** Whole networks are being gone through: minutes, not seconds. */
  get slowSearch () {
    return discoveryState.scanning && !!discoveryState.toAsk
  }

  /** What the search left undone, beside the press that does it: whole networks, or a printer that could not be asked. */
  get searchLeft (): string {
    return !this.searching && (askedOnlyListed() || discoveryState.missed) ? unfinishedSearch() : ''
  }

  /** Said instead of "nothing found" while that would claim more than was asked. */
  get unfinishedSearch () {
    return unfinishedSearch()
  }

  /** Pressing Search goes through whole networks: only on a page a printer serves. */
  get searchesWhole () {
    return !pageIsSecure()
  }

  /** Where it is looking, and how far it is: a network where nobody answers takes many minutes (KAN-14142). */
  get scanNetwork () {
    const { network, asked, toAsk } = discoveryState
    return formatScanNetwork(network, asked, toAsk)
  }

  /** The row to show as connecting: the one a run is on, else the one a local connect holds. */
  get openingKey (): string | null {
    return this.busyKey ?? this.holdKey
  }

  get savedInstances (): InstanceConfig[] {
    const all: InstanceConfig[] = this.$store.getters['config/getInstances'] ?? []
    const saved = all.filter(i => i.apiUrl !== MANAGED_API_URL && i.apiUrl !== WT_API_URL)
    // KAN-6743: a printer opened in place (secure name or address) is not always in the saved list (a browser that
    // already held other printers never adds it). It is the live session all the same: without it the tile took the
    // account's status read, which has none, and sat on a grey Connecting beside a connected printer.
    const live = localSession.instance
    if (live && !live.temporary && live.apiUrl === this.$store.state.config.apiUrl && !saved.some(i => i.apiUrl === live.apiUrl)) {
      return [...saved, live]
    }
    return saved
  }

  /** The printer Fluidd is on locally, from its own socket. */
  get localLive (): LocalLive | null {
    if (cloudState.activePrinterId) return null
    const apiUrl: string = this.$store.state.config.apiUrl
    if (!apiUrl || apiUrl === MANAGED_API_URL) return null
    let health: PrinterHealth
    // KAN-5975: a printer that answered but wants its login never opens the socket; that is "Needs access", not "Connecting".
    if (!this.socketConnected) health = this.apiConnected && !this.authenticated && !this.socketConnecting ? 'locked' : 'connecting'
    else if (!this.authenticated) health = 'locked'
    else if (!this.klippyReady) health = 'error'
    else if (this.printerPrinting) health = 'printing'
    else if (this.printerPaused) health = 'paused'
    else health = 'online'
    return { apiUrl, endpointId: localSession.instance?.endpointId ?? this.$store.getters['config/getCurrentInstance']?.endpointId ?? null, health, detail: this.localDetail(health) }
  }

  localDetail (health: PrinterHealth): string {
    if (health === 'connecting') return 'Connecting…'
    if (health === 'locked') return 'Waiting for sign-in'
    const state = this.$filters.prettyCase(this.printerState || 'unknown')
    if (this.printerPrinting || this.printerPaused) {
      const progress = Math.floor((this.$store.getters['printer/getPrintProgress'] ?? 0) * 100)
      return `${state} · ${progress}%`
    }
    return state
  }

  get directory (): Directory {
    return printerDirectory({
      account: this.account && !this.deletionPending ? cloudState.printers : [],
      status: cloudState.status,
      email: this.account?.email ?? null,
      saved: this.savedInstances,
      found: discoveryState.found,
      cloudNearby: discoveryState.cloud,
      cloudNearbyAt: discoveryState.cloudAt,
      presenceNow: presenceClock(),
      nearby: nearbyState.printers,
      now: nearbyState.now,
      activeCloudId: cloudState.activePrinterId,
      viaBluetooth: bluetoothCarrying,
      elsewhere: id => whyNotSecure(id) === 'elsewhere',
      local: this.localLive,
      searching: !searchedThrough(),
      askedOnlyListed: askedOnlyListed(),
      newKeys: newKeys.answers,
      heardKeys: newKeys.heard,
      // Once a search of this network was through. A later one, that runs or waits or is ended early, takes nothing back: it would
      // take apart what is put together, and draw those printers anew (KAN-14142). Another network begins again (`finishedAt` is
      // 0 until its search was through). On an https page the service's list is all there is to look in.
      looked: !this.deletionPending && (!!discoveryState.finishedAt || location.protocol === 'https:') && (!!discoveryState.cloudAt || discoveryState.cloudChecked) &&
        (cloudState.printersAsOf > 0 || (!!cloudState.ready && !hasSession())),
      // Safari's engine answers 'prompt' too, for a way it doesn't have: there is no question to wait for (KAN-13772).
      lanAccess: discoveryState.lanAccess === 'prompt' && !lnaSupported() ? 'unknown' : discoveryState.lanAccess,
      unread: discoveryState.unread
    })
  }

  /** What `keepSavedCurrent` goes by: it runs when this changes. */
  savedNews (): string {
    return [
      ...discoveryState.found.map(l => `${l.endpointId}@${lanAddresses(l).join(',')}`),
      ...(this.directory.joined ?? []).map(j => `${j.saved.apiUrl}=${j.id}`),
      ...(this.directory.stopIds ?? []).map(j => `${j.saved.apiUrl}!${j.id}${j.guess ? '?' : ''}${j.own ? '=' : ''}`),
      ...(this.directory.newKeysOver ?? []).map(o => `${o.from}>${o.to}`),
      ...(this.directory.apart ?? [])
    ].join(';')
  }

  /**
   * A saved printer said who it is, or moved: keep the saved entry up to date. Its key first (KAN-13412): an entry
   * without one is a second printer as soon as the first is on another network.
   */
  keepSavedCurrent () {
    for (const { from, to } of this.directory.newKeysOver ?? []) keepAnswer(from, to, null)
    for (const key of this.directory.apart ?? []) forgetPagePicks(key)
    for (const { saved, id } of this.directory.joined ?? []) this.$store.dispatch('config/relocateInstance', sameAs(saved, id))
    for (const { saved, id, guess, own } of this.directory.stopIds ?? []) this.$store.dispatch('config/relocateInstance', stopBy(saved, id, guess, own))
    for (const update of savedUpdates(this.savedInstances, discoveryState.found, !!discoveryState.blockedByPage)) {
      this.$store.dispatch('config/relocateInstance', update)
    }
  }

  /** The card that still asks this question, and its older entry. The old key may have answered since the card was drawn. */
  stillAsked ({ from, to }: NewKeyQuestion): { now: DirectoryEntry, older: DirectoryEntry } | null {
    const { cloud, local, found } = this.directory
    const now = [...cloud, ...local, ...found].find(n => n.newKey?.from === from && n.newKey.to === to)
    const older = now?.older?.find(o => keyOf(o) === from)
    return now && older ? { now, older } : null
  }

  /** The person's answer to a card's question about its new key (new-key.ts). Only while the question still stands. */
  async answerNewKey (e: DirectoryEntry, yes: boolean): Promise<void> {
    const asked = e.newKey
    if (!asked || !this.stillAsked(asked)) return
    if (!yes) {
      keepAnswer(asked.from, asked.to, false)
      return forgetPagePicks(asked.from)
    }
    for (;;) {
      const saved = this.stillAsked(asked)?.older
      if (!saved) return
      // Before anything is written, the old key itself is asked: a list that does not name it proves little.
      if (await oldKeyAnswers(saved)) {
        if (!newKeys.heard.includes(asked.from)) newKeys.heard.push(asked.from)
        forgetPagePicks(asked.from)
        this.notice = `Your saved ${saved.name} just answered. These are two printers.`
        return
      }
      if (!stopRunning()) break
      // What the old key is reached by goes with it: not while a stop, perhaps to that very key, is going out (KAN-13413).
      // Its silence is old by the end of that, so it is asked again.
      if (!await stopsOver()) {
        this.notice = STOP_STILL_SENT
        return
      }
    }
    const still = this.stillAsked(asked)
    if (!still) return
    const { now, older } = still
    const instance = this.instanceWithNewKey(now)
    const held = older.saved.filter(s => s.endpointId?.toLowerCase() === asked.from)
    if (held.length) this.$store.commit('config/setNewKey', { from: held[0], instance })
    // Only in the account, which keeps its entry: this browser saves the printer under the new key.
    else if (!now.saved.length) this.$store.commit('config/setSaveInstance', { ...instance, name: older.name })
    this.$store.commit('config/setForgetKey', asked)
    if (older.cloud) keepAnswer(asked.from, asked.to, true)
    forgetKey(asked.from, held)
    forgetPageTarget(asked.from, asked.to)
  }

  /** How the printer of this card is saved with its own key: as it is saved already, or where it is now. */
  instanceWithNewKey (e: DirectoryEntry): InstanceConfig {
    const endpointId = keyOf(e)
    const mdnsHost = e.lan?.mdnsHost ?? `muon-${networkNameOf(e)}.local`
    const saved = e.saved.find(s => s.active) ?? e.saved[0]
    if (saved) return { ...saved, endpointId, mdnsHost: saved.mdnsHost ?? mdnsHost }
    const secure = secureNameOf(e.cloud) ?? secureNameOf({ secure_name: e.beside?.secureName })
    const host = e.lan?.host ?? e.host ?? e.beside?.localAddrs[0] ?? mdnsHost
    const plain = instanceForHost(host, e.name, endpointId, mdnsHost)
    return !e.lan && secure && mayTrySecureName() ? { ...plain, apiUrl: `https://${secure}`, socketUrl: `wss://${secure}/websocket` } : plain
  }

  /** Something on the page asks for a new look, not the person: the known and listed printers, and the service's list. */
  lookAgain () {
    discoveryState.cloudChecked = false
    discoverPrinters(true).catch(() => {})
  }

  /** The person's own press on Search. */
  rescan () {
    this.notice = null
    discoveryState.cloudChecked = false
    discoverPrinters(true, { byHand: true }).catch(() => {})
  }

  async onLookNearby () {
    this.notice = null
    await lookNearby()
  }

  /**
   * The big Connect over Bluetooth button (KAN-2470): the chooser lists only
   * Muon printers. A printer already on the account is opened over Bluetooth;
   * a new one is now in the Bluetooth list (Look nearby's own result), ready
   * to be set up or paired. A dismissed chooser does nothing.
   */
  async onConnectOverBluetooth () {
    this.notice = null
    if (this.bluetoothBusy) return
    const heard = await lookNearby()
    if (!heard && nearbyState.error) nearbyState.retryConnect = true
    await afterBluetoothPick(this, heard)
  }

  // -- what each printer offers ----------------------------------------------

  /** How Connect locally would reach this printer from this page (KAN-2529). */
  localRouteFor (e: DirectoryEntry): LocalRoute {
    return localRouteOf(e)
  }

  cloudActions (e: DirectoryEntry): CardAction[] {
    const actions: CardAction[] = routeActionsOf(e)
    if (e.cloud && bleRetryState.stopped[e.cloud.id]) {
      actions.push({ id: 'retry-bluetooth', label: 'Retry Bluetooth', icon: '$bluetooth', hint: bleRetryState.stopped[e.cloud.id] })
    }
    actions.push({
      id: 'access',
      label: 'Access and protection',
      icon: '$printerAccess',
      hint: e.active ? undefined : 'Opens the printer first'
    })
    return actions
  }

  /** Someone else's printer, or one that refused this browser: ask its panel to let this browser in. */
  askAction (e: DirectoryEntry): CardAction | null {
    // An Open printer (D-166) lets anyone in: there is nothing to ask for.
    if (e.lan?.entry === 'open') return null
    if (e.linkedTo !== 'other' && e.health !== 'locked') return null
    return {
      id: 'ask',
      label: 'Ask for access',
      icon: '$printerAsk',
      hint: namesAnotherAccount(e) ? 'Linked to another account' : 'It wants access',
      disabled: !e.host
    }
  }

  localActions (e: DirectoryEntry): CardAction[] {
    const actions: CardAction[] = []
    const ask = this.askAction(e)
    if (ask) {
      actions.push(ask)
    } else if (printerLinkState(e) === 'link') {
      const target = linkTargetOf(e)
      actions.push({ id: 'link', label: 'Link to my account', icon: '$linkPrinter', disabled: !target, hint: target ? undefined : NOT_ON_NETWORK })
    }
    // Any route anyone can reach the printer by (KAN-2487): the account only decides the Muon3D one.
    actions.push(...routeActionsOf(e))
    if (e.active) {
      actions.push({ id: 'access', label: 'Access and protection', icon: '$printerAccess' })
    }
    actions.push({
      id: 'remove',
      label: 'Remove',
      icon: '$printerRemove',
      danger: true
    })
    return actions
  }

  foundActions (e: DirectoryEntry): CardAction[] {
    if (e.beside?.access === 'locked') return []
    const actions: CardAction[] = []
    if (e.row?.action === 'open') actions.push({ id: 'connect', label: 'Connect', icon: '$lan', disabled: !e.host })
    if (e.row?.action === 'open' && e.host) actions.push({ id: 'save', label: 'Save', icon: '$download' })
    if (e.row?.canLink) actions.push({ id: 'link', label: 'Link to my account', icon: '$linkPrinter' })
    const ask = this.askAction(e)
    if (ask) actions.push(ask)
    for (const action of routeActionsOf(e)) {
      if (action.id === 'connect-local' && !action.disabled) actions.push(action)
      if (action.id === 'connect-bluetooth' && (e.nearby || e.endpointId)) actions.push(action)
    }
    return actions
  }

  actionsFor (e: DirectoryEntry): CardAction[] {
    if (e.section === 'cloud') return this.cloudActions(e)
    if (e.section === 'local') return this.localActions(e)
    return this.foundActions(e)
  }

  async onAction (e: DirectoryEntry, id: string) {
    this.notice = null
    this.noticeLink = null
    this.routeProblem = null
    this.askMuonLocal = false
    switch (id) {
      case 'connect-auto': {
        const printerId = idOf(e)
        if (printerId) {
          retryAuto(printerId)
          chooseRouteMode(printerId, 'auto')
          clearRelayChoice(printerId)
        }
        // An already open printer is now managed by the Auto controller.
        if (!e.active && !e.cloud && e.host) return this.connectLocal(e, true)
        return this.openEntry(e)
      }
      case 'connect-local': return this.connectLocal(e)
      case 'connect-cloud': return this.connectCloud(e, 'relay')
      case 'retry-bluetooth':
        if (!idOf(e)) return
        return this.connectOverBluetooth(e)
      case 'connect-bluetooth':
        return this.connectOverBluetooth(e)
      case 'connect-lan-once': return this.connectLocal(e, false, true, false)
      case 'connect-cloud-once': return this.connectCloud(e, 'relay', false, false)
      case 'connect-ble-once': return this.connectOverBluetooth(e, undefined, false, false)
      case 'pair-ble-once': {
        if (this.pairingCardKey) return
        this.pairingCardKey = e.key
        // The chooser updates the nearby record in place. Compare the selection with the original identity.
        const expected = e.nearby && { ...e.nearby }
        let device: NearbyPrinter | null
        try {
          device = await lookNearby()
        } finally {
          this.pairingCardKey = null
        }
        if (!device) return
        const id = idOf(e)
        if (!(id ? isPrinter(device, id) : expected && device.endpointId && isPrinter(expected, device.endpointId))) {
          this.notice = `That device isn't ${e.name}. Choose ${e.name} in the Bluetooth list.`
          return
        }
        return this.connectOverBluetooth(e, device, false, false)
      }
      case 'save': {
        if (e.section !== 'found' || e.row?.action !== 'open' || !e.host || e.beside?.access === 'locked') return
        const instance = this.localInstance(e)
        if (instance) this.$store.commit('config/setSaveInstance', instance)
        return
      }
      case 'connect': return this.openFoundEntry(e)
      case 'pair-bluetooth': return this.pairNearby(e, true)
      case 'link': return this.link(e)
      case 'remove':
        if (await this.$confirm(`${PRODUCT_FULL} forgets ${e.name} in this browser.`, {
          title: `Remove ${e.name}?`, buttonTrueText: 'Remove', danger: true
        })) return this.remove(e)
        return
      case 'access': return this.openAccess(e)
      case 'ask': return this.askForAccess(e)
    }
  }

  preferCardRoute (e: DirectoryEntry, mode: RouteMode) {
    const id = idOf(e)
    if (!id) return
    chooseRouteMode(id, mode)
    if (mode === 'auto') {
      retryAuto(id)
      clearRelayChoice(id)
      return
    }
    // A card can still point at the reconnecting route. Only a live socket satisfies the press.
    if (liveRouteOf(e) === mode && this.$store.state.socket?.open) return
    if (mode === 'lan') return this.connectLocal(e)
    if (mode === 'cloud') return this.connectCloud(e, 'relay')
    return this.connectOverBluetooth(e)
  }

  // -- opening ---------------------------------------------------------------

  /** After a printer opened from here. The switcher closes; the Printers page goes to the printer. */
  afterOpen () {
    this.$emit('click')
  }

  /**
   * `supersede` is a chosen way in (I-133): Connect over Bluetooth, or back to
   * Muon3D. It takes over from an open already in flight (activateCloudPrinter
   * supersedes the earlier dial) instead of hitting the busy guard.
   */
  async run (key: string, work: () => Promise<boolean>, supersede = false, route: Route | null = null, printerId: string | null = null, move?: AutoMove) {
    if (this.busyKey && !supersede) {
      // KAN-1279: this used to return without a word, so a row whose earlier
      // open never settled looked dead: no spinner change, nothing logged.
      consola.warn(`Ignored a click on ${key}: still opening ${this.busyKey}`)
      this.notice = 'Still opening a printer. Give it a moment, or reload the page if it stays stuck.'
      return
    }
    const mine = ++runCounter
    this.busyRun = mine
    const wanted = this.chainWanted ?? sinceAllPrinters()
    // A background check for the same printer leaves what it said about its address intact.
    if (!move) noteOpenStarted()
    this.busyMove = move ?? null
    this.refusedKey = null
    if (this.routeProblem?.access) this.routeProblem = null
    this.busyKey = key
    this.openingRoute = route
    if (!move) beginOpen()
    let timer: ReturnType<typeof setTimeout> | undefined
    // KAN-14567: the row belongs to this move only until cancellation, even if a dial cannot be interrupted.
    const free = () => {
      clearTimeout(timer)
      if (mine === this.busyRun) {
        this.busyKey = null
        this.busyMove = null
        this.openingRoute = null
      }
    }
    move?.signal.addEventListener('abort', free)
    try {
      const outcome = await Promise.race([
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new RunTimeout()), RUN_TIMEOUT_MS)
        }),
        work()
      ])
      // The connection may finish after the person has gone to All printers: the page stays where they went.
      if (outcome && wanted()) this.afterOpen()
      return outcome
    } catch (error) {
      if (error instanceof RunTimeout) {
        move?.abort()
        // Whatever the open was waiting on never answered: free the row.
        consola.warn(`Opening ${key} took longer than ${RUN_TIMEOUT_MS / 1000} seconds; gave up`)
        activationState.error = "The printer didn't open in time. Check that it's on and online, then try again."
      }
      // Every route, including a direct address or a nearby device, ends here.
      // A superseded attempt must not replace the new printer's result.
      if (mine !== runCounter || move?.signal.aborted) return
      if (permissionRefused(error) && !(printerId && activationState.pairing === printerId)) {
        this.refusedKey = key
        this.askMuonLocal = false
        this.notice = null
        this.routeProblemEntry = null
        this.routeProblem = noPermissionProblem(printerId)
      }
      // Otherwise activationState holds the reason.
      return error instanceof SwitchSuperseded ? undefined : false
    } finally {
      if (!move) endOpen()
      move?.signal.removeEventListener('abort', free)
      free()
    }
  }

  /** Cancel on a Bluetooth connect in flight: the open is replaced, the link dropped, the row freed. */
  cancelOpen (e: DirectoryEntry) {
    const id = idOf(e)
    cancelActivation()
    ++runCounter
    noteOpenStarted()
    this.busyKey = null
    this.openingRoute = null
    // The choice goes at once; the link itself closes once no stop runs (link.ts).
    if (id) stopUsingBluetoothFor(id)
  }

  /** Opens any printer the way its group does: the account's, a saved one, or one found here. */
  openEntry (e: DirectoryEntry) {
    // A saved printer that said just now that it is new: opening it opens its set-up.
    if (!['printing', 'paused', 'error'].includes(e.health) && (e.saved ?? []).some(s => isNewPrinter(s.apiUrl, s.endpointId)) && setupPage()) return openSetup()
    if (e.section === 'cloud') return this.openCloudEntry(e)
    if (e.section === 'local') return this.openLocalEntry(e)
    return this.openFoundEntry(e)
  }

  /**
   * The whole Bluetooth way in from one menu item (I-131): the device already
   * heard, else one this browser may already use, else the chooser; then the
   * link and the connect. A printer that refuses this browser as a stranger
   * goes straight into pairing, and the connect continues once paired.
   */
  async connectOverBluetooth (e: DirectoryEntry, chosen?: NearbyPrinter, auto = false, hold?: boolean): Promise<boolean | undefined> {
    const id = idOf(e)
    if (!id) {
      if (auto || !e.nearby) return
      const expected = { ...e.nearby }
      const picked = chosen ?? await lookNearby()
      if (!picked?.endpointId) return
      if (!isPrinter(expected, picked.endpointId)) {
        this.notice = `That device isn't ${e.name}. Choose ${e.name} in the Bluetooth list.`
        return
      }
      return this.connectOverBluetooth({ ...e, endpointId: picked.endpointId }, picked, auto, hold)
    }
    let heard = chosen ?? e.nearby ?? await permittedPrinterFor(id).catch(() => null)
    if (!heard) {
      // KAN-3589: the same chooser as the top-right Bluetooth button (every Muon printer). The filter built
      // from this printer's EndpointId (or remembered name) matched nothing in Chrome: "No compatible
      // devices found". The pick is checked against this printer below.
      heard = await lookNearby()
      if (!heard) return
      // A device that names no printer (no EndpointId, no advertisement) is not this one either.
      if (!isPrinter(heard, id)) {
        this.notice = `That device isn't ${e.name}. Choose ${e.name} in the Bluetooth list.`
        return
      }
    }
    if (!cloudState.printers.some(p => p.id === id.toLowerCase())) rememberBluetoothOnly(id, heard.display || heard.localName || e.name)
    retryBluetooth(id)
    const opened = await (hold === undefined
      ? this.connectCloud(e, heard.device, auto)
      : this.connectCloud(e, heard.device, auto, hold))
    if (activationState.pairing === id) {
      // The printer would not hold this browser for Accept or Reject: the code is the way in, so the wait's outcome goes.
      activationState.approval = null
      await startPairing(id)
    }
    return opened
  }

  /**
   * A printer heard over Bluetooth that is set up and not on this account (or
   * with nobody signed in): open it over Bluetooth, which needs no account. One
   * this browser was paired with opens; one that does not know this browser yet
   * goes straight into pairing (the code on its screen), as from a menu.
   */
  async pairNearby (e: DirectoryEntry, hold = false) {
    await this.pairNearbyPrinter(e.row?.nearby ?? e.nearby ?? null, e.key, hold)
  }

  /**
   * `hold` is true only from the explicit Pair over Bluetooth button, which
   * keeps the Bluetooth route. An automatic open (a click on the tile) records
   * no held route.
   */
  async pairNearbyPrinter (heard: NearbyPrinter | null, key = `ble:${heard?.deviceId}`, hold = false) {
    const id = heard?.endpointId
    if (!heard || !id) return
    this.notice = null
    chooseRouteMode(id, hold ? 'ble' : 'auto')
    // The account may not hold it (nobody signed in): it still needs a name for its page.
    if (!cloudState.printers.some(p => p.id === id)) rememberBluetoothOnly(id, heard.display || heard.localName || id.slice(0, 8))
    const opened = await this.run(key, async () => {
      const mine = currentOpenGeneration()
      if (stopRunning()) await afterStops(mine)
      useBluetoothFor(id, heard.device)
      await releaseBluetoothLink(id)
      if (stopRunning()) await afterStops(mine)
      reconnectBluetooth(id)
      dropCloudConnection(id)
      await activateCloudPrinter(id)
      return true
    }, true, 'ble', id)
    if (activationState.pairing === id) return await startPairing(id)
    // Never back at the list without a word (KAN-13413).
    if (opened === false && this.refusedKey !== key) {
      const line = activationState.error ?? BLUETOOTH_FAILED
      // It never opened, so nothing "dropped" and nothing tries it again behind the person's back: a try of its own that
      // came through left them at the list, connected, while their own press was still under way.
      stopUsingBluetoothFor(id)
      this.routeProblemEntry = null
      this.routeProblem = { line, choices: [{ id: 'bluetooth-list', label: 'Try again' }] }
    }
  }

  /** From the click to the end, the row says it is connecting, whichever route is tried (KAN-6743). */
  async openCloudEntry (e: DirectoryEntry) {
    this.holdKey = e.key
    this.chainWanted = sinceAllPrinters()
    try {
      // KAN-1279: `active` only says this printer was chosen. With its socket not
      // open and ready the page is empty, and going to it again did nothing.
      const socket = this.$store.state.socket
      if (e.active && socket.open && socket.ready) {
        this.afterOpen()
        return
      }
      if (e.cloud) chooseRouteMode(e.cloud.id, 'auto')
      // Heard over Bluetooth and out of every other reach: the cloud says it is offline, so Bluetooth is the way in.
      // An automatic move, not a choice: it records no held route.
      if ((e.radioFirst || e.health === 'nearby') && e.nearby && e.cloud) return this.connectOverBluetooth(e, e.nearby, true)
      // On the hosted page, the printer's own secure address is the way in on this network.
      const name = secureNameOf(e.cloud) ?? secureNameOf({ secure_name: (e.beside ?? (e.cloud ? nearbyOf(e.cloud.id) : undefined))?.secureName })
      // The secure name's probe, where it had not answered by the end of its head start (KAN-9748).
      let slow: Promise<SecureReach> | null = null
      // KAN-9628: a printer with no name, or whose name is hidden, is still opened securely on this network.
      if (e.cloud && (name || wtTargetById(e.cloud.id)) && mayTrySecureName() && !relayChosen(e.cloud.id) &&
        !wantsBluetoothFor(e.cloud.id) && name !== window.location.hostname) {
        const id = e.cloud.id
        let result: InPlaceResult = { ok: false, why: 'unreachable' }
        let wentStale = false
        // In place, from the click: no address change (KAN-5459).
        await this.run(e.key, async () => {
          const generation = currentOpenGeneration()
          result = await connectInPlace({ name, label: e.name, endpointId: e.endpointId, printerId: id, headStart: true, isCurrent: () => generation === currentOpenGeneration() })
            .catch((error: unknown): InPlaceResult => refusedHere(e, error))
          if (!result.ok && result.why === 'stale') wentStale = true
          return result.ok
        }, false, 'lan', id)
        // Another open or a Remove came during the probe: nothing more from this one.
        if (wentStale || this.refusedKey === e.key) return false
        if (routeMode(id) !== 'auto') return false
        const answer = result as InPlaceResult
        if (answer.ok) return true
        if (answer.why === 'slow') slow = answer.probe
        const why = localFailure(id, answer.why)
        // Nothing to say yet of a name that is only slow.
        if (answer.why !== 'slow' && name && !toldRelay.has(e.cloud.id)) {
          toldRelay.add(e.cloud.id)
          this.notice = why === 'blocked'
            ? LOCAL_ACCESS_BLOCKED
            : why === 'rebinding'
              ? `Opened ${e.name} over the cloud. ${REBINDING_LINE} ${REBINDING_FIX}`
              : `Opened ${e.name} over the cloud. This browser can't reach its secure address on this network.`
        }
      }
      // The service lost it, or it answers on this network: the local way in is the one that works.
      // Auto's order: this network, Muon3D, Bluetooth (openManagedRoute moves on to it), then the question.
      if (!mayTrySecureName()) {
        const opened = e.lan || (!e.cloud?.online && e.host) ? await this.connectLocal(e, true) : await this.connectCloud(e)
        if (opened === false && this.refusedKey !== e.key) failNothing(this, e)
        return opened
      }
      let opened: boolean | undefined = false
      if (e.cloud?.online) opened = await this.connectCloud(e)
      else if (e.nearby) opened = await this.connectOverBluetooth(e, e.nearby, true)
      if (opened !== false || this.refusedKey === e.key) return opened
      // Last of all, its plain address (KAN-6283, KAN-12442): the secure name does not answer and nothing carries it.
      let asked = false
      if (routeMode(idOf(e)) === 'auto' && plainWaysOf(e).length) {
        const direct = await this.connectByAddressFor(e, idOf(e))
        if (direct.ok) {
          this.notice = null
          return true
        }
        if (direct.why === 'stale' || this.refusedKey === e.key) return false
        asked = direct.why === 'unencrypted'
      }
      // Muon3D's list can be behind: it was called offline, so it is asked only now.
      if (!e.cloud?.online) opened = await this.connectCloud(e)
      if (opened !== false || this.refusedKey === e.key) return opened
      // Nothing else carried it: the name gets the rest of its time (KAN-9748).
      if (slow && name) {
        this.notice = stillTryingLine(e.name)
        const last = await this.connectSlowName(e, name, idOf(e), slow)
        if (last.ok) return true
        if (!asked && localFailure(idOf(e), last.why === 'slow' ? 'late' : last.why) === 'weak') {
          this.failRoute(e, 'local', weakLine(e.name), 'weak', { auto: true })
          return opened
        }
      }
      // The unencrypted way is the person's to choose (KAN-12770). Asked here only for the printer that is open by another
      // way, and in the print picker; any other printer's page asks (`goToItsPage`).
      if (asked) this.failRoute(e, 'local', insecureLine(idOf(e), e.name, false), 'other', { detail: insecureDetail(idOf(e), e.name), asks: true, auto: true })
      else failNothing(this, e)
      return opened
    } finally {
      this.holdKey = null
      this.chainWanted = null
    }
  }

  /**
   * A route the person picked failed. It stays the held route, nothing else is tried, and the other routes are
   * offered as buttons the person chooses.
   */
  failRoute (e: DirectoryEntry, picked: 'local' | 'cloud' | 'bluetooth', line: string, why: LocalFailure = 'other', own?: RouteWords) {
    // Another printer answered in place of this one (below): that is said, and nothing is asked.
    const other = activationState.mismatch
    const asks = !!own?.asks && !(other && other.wanted.toLowerCase() === idOf(e)?.toLowerCase())
    // The question has its own reason and its own words.
    if (asks) why = 'other'
    // Safari or Firefox, and Muon3D cannot carry it: what to do, not the router (KAN-9748).
    const stuck = why === 'rebinding' && noWayHere(idOf(e))
    if (stuck) line = noWayHereLine(e.name)
    // KAN-9809: the printer that answered was not the one picked. That is the whole story; no other reason is true.
    if (!asks && activationState.mismatch && activationState.error) line = activationState.error
    const choices: Array<{ id: string, label: string }> = []
    if (why === 'weak') {
      line = weakLine(e.name)
      choices.push({ id: 'retry', label: 'Try again' })
    }
    const onNetwork = why === 'rebinding' || (why === 'blocked' && !!besideAddrs(idOf(e)).length)
    if (asks && lnaSupported() && plainWaysOf(e).length) choices.push({ id: 'plain', label: 'Connect anyway' })
    const bluetooth = why === 'elsewhere' ? !!e.nearby : !!(e.nearby || idOf(e))
    // Never a button the browser can't do: Safari and Firefox have no Web Bluetooth (KAN-14831).
    const webBluetooth = bluetoothSupport().supported
    if (picked === 'bluetooth' && idOf(e)) {
      choices.push({ id: 'search-bluetooth', label: 'Try again' })
    }
    // This network was tried: another try is always there, and never the printer's own address (KAN-14059).
    if (picked === 'local' && why !== 'weak') choices.push({ id: 'retry', label: 'Try again' })
    if (picked !== 'bluetooth' && bluetooth && webBluetooth) {
      choices.push({ id: 'bluetooth', label: onNetwork ? 'Connect over Bluetooth' : 'Over Bluetooth' })
    }
    if (picked !== 'cloud' && e.cloud?.online) choices.push({ id: 'cloud', label: 'Over the cloud' })
    if (!onNetwork) {
      if (picked !== 'local' && localRouteOf(e).kind === 'secure') choices.push({ id: 'local', label: 'On this network' })
      // A printer on another network has no muon3d.local to open from here. Where nothing is left, it is asked below.
      if (why !== 'elsewhere' && !own?.nothingLeft) choices.push({ id: 'muon-local', label: 'muon3d.local' })
    }
    // Linked, it works from anywhere: offered where the account does not hold it yet.
    const linkId = e.cloud ? null : idOf(e)
    if (linkId) choices.push({ id: 'link', label: 'Link to your account' })
    // As on the printer's page: the secure way that needs no network first, the one without encryption last (KAN-13413).
    const rank = (id: string) => id === 'bluetooth' ? 0 : id === 'plain' ? 2 : 1
    choices.sort((a, b) => rank(a.id) - rank(b.id))
    // A name that only answers late may be a network that keeps devices apart: the other ways are said too.
    const detail = stuck ? undefined : why === 'rebinding' ? REBINDING_FIX : why === 'weak' ? otherWaysLine(!!e.cloud) : own?.detail
    this.routeProblem = { line, ...(detail ? { detail } : {}), ...(linkId ? { linkId } : {}), ...(own?.auto ? { auto: true } : {}), ...(own?.once ? { once: true } : {}), choices }
    this.routeProblemEntry = e
  }

  /** A button under "Couldn't connect": the person's choice of the next route. */
  onProblemChoice (id: string) {
    const e = this.routeProblemEntry
    const auto = !!this.routeProblem?.auto
    const once = !!this.routeProblem?.once
    this.routeProblem = null
    if (id === 'muon-local') {
      this.askMuonLocal = true
      return
    }
    // The browser's own list of printers, straight from this press.
    if (id === 'bluetooth-list') return this.onConnectOverBluetooth()
    if (!e) return
    if (id === 'plain') {
      allowPlain(choiceKeyOf(e))
      return this.connectByAddressFor(e, idOf(e))
    }
    // After Auto, again as Auto: "Connect locally" would be kept as a choice the person never made (KAN-14059).
    // Picked "just this once": the same again, and still not remembered.
    if (id === 'retry') {
      retryAuto(idOf(e))
      return auto ? this.openEntry(e) : once ? this.connectLocal(e, false, true, false) : this.connectLocal(e)
    }
    if (id === 'cloud') return this.connectCloud(e, 'relay')
    // A remembered device can still be permitted after leaving range. Ask again
    // on this click, checking the chosen printer against the original identity.
    if (id === 'search-bluetooth') return this.onAction(e, 'pair-ble-once')
    if (id === 'bluetooth') return this.connectOverBluetooth(e)
    if (id === 'local') return this.connectLocal(e)
  }

  cancelMuonLocal () {
    this.askMuonLocal = false
  }

  /**
   * `route` is the person's choice of way in (KAN-1253): the device to open it
   * over Bluetooth, or `'relay'` to undo an earlier Bluetooth choice. The
   * choice and the drop of any open connection happen inside `run`, so a click
   * ignored while another open is busy changes nothing. The handoff behind a
   * Bluetooth choice no longer waits on the service for this printer, and a
   * connection already open is dropped so this dial uses the chosen route.
   */
  connectCloud (e: DirectoryEntry, route?: 'relay' | BleDevice, auto = false, hold = !auto, move?: AutoMove) {
    const id = idOf(e)
    if (!id || (!e.cloud && (!route || route === 'relay'))) return
    if (route && hold) chooseRouteMode(id, route === 'relay' ? 'cloud' : 'ble')
    const radio = route && route !== 'relay'
    const open = async () => {
      if (!move || !radio || wantsBluetoothFor(id)) return openManagedRoute(e, route, auto, hold, move)
      // KAN-14567: a cancelled trial must not leave the next cloud dial pinned to the radio.
      const undo = () => {
        if (move.taken || routeMode(id) === 'ble') return
        letGoAfterOpen(() => {
          stopUsingBluetoothFor(id)
          if (!managedSocketOpen(id)) dropCloudConnection(id)
        })
      }
      move.signal.addEventListener('abort', undo)
      try {
        return await openManagedRoute(e, route, auto, hold, move)
      } finally {
        move.signal.removeEventListener('abort', undo)
        if (!move.signal.aborted) undo()
      }
    }
    const way = radio ? 'ble' : 'cloud'
    const opening = move ? this.run(e.key, open, !!route, way, id, move) : this.run(e.key, open, !!route, way, id)
    return Promise.resolve(opening).then(opened => {
      // A picked route is held: no other is tried, and the person is told and offered the rest.
      if (opened === false && route && !auto && this.refusedKey !== e.key) {
        this.failRoute(e, route === 'relay' ? 'cloud' : 'bluetooth',
          route === 'relay' ? "Couldn't connect over the cloud." : activationState.error ?? BLUETOOTH_FAILED)
      }
      return opened
    })
  }

  /** The saved address it answers on, else its address on this network. */
  localInstance (e: DirectoryEntry): InstanceConfig | null {
    if (e.lan) {
      const answering = lanAddresses(e.lan)
      const saved = e.saved.find(s => answering.includes(hostOf(s.apiUrl)))
      return saved ?? instanceFor(e.lan)
    }
    // Its own `.local` name is kept with it: the address is only where it is today (KAN-12442).
    if (e.host) return instanceForHost(e.host, e.name, e.endpointId, mdnsHostFromName(e.name))
    return e.saved[0] ?? null
  }

  /**
   * KAN-6283 (A): the printer's LAN address, in place, where the secure name did not resolve, or it has none. Only an
   * address the service lists beside this browser or the printer reported, or its own `.local` name, only a private one
   * (direct-address.ts), and only a printer that answers as this one. The browser's own question is explained first.
   */
  async connectByAddressFor (e: DirectoryEntry, id: string | null | undefined, auto = false): Promise<DirectResult> {
    let direct = { ok: false, why: 'unsupported' } as DirectResult
    // The printer's secure name is up (the apiUrl host is `<label>.muonlan.net`): by-address dialling stops, the two
    // routes never mix on one page. The cloud or relay route is https too, and does not stop it: Connect locally
    // must still try the address.
    if (e.active && this.$store.state.socket?.open && onSecureName(this.$store.state.config?.apiUrl)) return { ok: false, why: 'failed' }
    // The service's list may lack the printer (a reset one): what it reported over a session now open, every address
    // saved for it, and the one this browser last connected by are tried after the listed ones.
    if (id && this.$store.state.server?.system_info?.network && (e.active || bluetoothCarrying(id))) {
      rememberAddresses(id, addressesOfNetwork(this.$store.state.server.system_info.network))
    }
    const wanted = this.chainWanted ?? sinceAllPrinters()
    await this.run(e.key, async () => {
      const generation = currentOpenGeneration()
      direct = await connectByAddress({
        temporary: e.section === 'found',
        addrs: plainWaysOf(e),
        label: e.name,
        printerId: id,
        endpointId: e.endpointId,
        key: choiceKeyOf(e),
        ...(byAddressOnly(e) ? { byAddress: true } : {}),
        names: namesOf(e),
        onAsking: () => { this.notice = LNA_PREPROMPT },
        isCurrent: () => generation === currentOpenGeneration()
      }).catch((error: unknown): DirectResult => refusedHere(e, error))
      if (direct.ok && id) {
        rememberAddresses(id, [direct.host])
        clearRelayChoice(id)
        letGoAfterOpen(() => leaveBluetoothRoute(id))
      }
      return direct.ok
    }, false, 'lan', id)
    if (this.notice === LNA_PREPROMPT) this.notice = null
    // An automatic move takes nobody anywhere: it only does not happen.
    if (!direct.ok && direct.why === 'unencrypted' && !auto && wanted() && this.goToItsPage(e)) return { ok: false, why: 'stale' }
    return direct
  }

  /** Whether a printer that has no secure way in may take the person to its page. */
  leavesForPage (): boolean {
    return true
  }

  /**
   * Its own page says why there is no secure connection, and asks (KAN-13413). There the emergency stop is this
   * printer's; on this page it would still be the open one's. False for the printer that is open: it stays as it is.
   */
  goToItsPage (e: DirectoryEntry): boolean {
    if (!this.$router || !this.leavesForPage()) return false
    const instance = this.localInstance(e)
    const page = pageOf({ id: idOf(e), name: e.name, instance: instance && { ...instance, ...(e.section === 'found' ? { temporary: true } : {}) } })
    const { slug } = page
    if (isActiveSlug(slug)) return false
    page.take()
    this.notice = null
    this.routeProblem = null
    this.$emit('click')
    if (this.$route?.params?.printer === slug) openPrinterAt(slug).catch(() => {})
    else this.$router.push(printerPath(slug)).catch(page.missed)
    return true
  }

  /**
   * Connect locally from the hosted page (KAN-5459): in place, over the printer's secure name, so the tab stays on
   * control.muon3d.com and the printer shows as connected locally. Never to a printer's own address.
   *
   * `picked` is the person's own choice of route (Connect locally in the route menu): 'lan' is held, and if it fails
   * it stays held, says so and offers the other routes as buttons. Not picked (a plain click on a found printer) it is
   * Auto: this network, then Muon3D, then Bluetooth, then the question about muon3d.local.
   */
  async connectLocalFromHostedPage (e: DirectoryEntry, route: LocalRoute, picked = true, hold = picked): Promise<boolean | undefined> {
    this.holdKey = e.key
    const wanted = this.chainWanted = sinceAllPrinters()
    try {
      const id = e.cloud?.id ?? e.endpointId
      let result: InPlaceResult = { ok: false, why: 'unreachable' }
      let wentStale = false
      // Busy: run says "Still opening" itself, and that stays the answer.
      // KAN-14567: a hosted press can own the same row as the background proof.
      if (picked) this.busyMove?.abort()
      const busy = !!this.busyKey
      if (hold && id && !busy) chooseRouteMode(id, 'lan')
      // The secure name's probe, where it had not answered by the end of its head start (KAN-9748).
      let slow: Promise<SecureReach> | null = null
      // Whether the name was still unanswered when the next route started: nothing is said of the router then.
      let pending = false
      const secureName = route.kind === 'secure' ? route.name : null
      if (secureName || wtTargetById(id)) {
        await this.run(e.key, async () => {
          const generation = currentOpenGeneration()
          // KAN-12812: Chrome's question is explained before the dial raises it.
          if ((await localNetworkPermission()) === 'prompt') {
            this.notice = LNA_PREPROMPT
            await new Promise(resolve => setTimeout(resolve, 0))
          }
          result = await connectInPlace({ name: secureName, temporary: e.section === 'found', label: e.name, endpointId: e.endpointId, printerId: id, headStart: true, isCurrent: () => generation === currentOpenGeneration() })
            .catch((error: unknown): InPlaceResult => refusedHere(e, error, picked))
          if (!result.ok && result.why === 'stale') wentStale = true
          if (result.ok && id) {
            clearRelayChoice(id)
            letGoAfterOpen(() => leaveBluetoothRoute(id))
          }
          return result.ok
        }, false, 'lan', id)
        if (this.notice === LNA_PREPROMPT) this.notice = null
        if (wentStale) return
        if (this.refusedKey === e.key) return false
        const answer = result as InPlaceResult
        if (answer.ok) return true
        if (answer.why === 'slow') {
          slow = answer.probe
          pending = true
        }
      }
      if (busy) return
      const answer = result as InPlaceResult
      let why = answer.ok ? 'other' : localFailure(id, answer.why === 'slow' || answer.why === 'bad-name' ? 'unreachable' : answer.why, route.kind === 'secure')
      // Its plain address (KAN-6283, KAN-6743, KAN-12442): a private address the service or the printer gave, or its own
      // `.local` name, and only the printer that answers as this one. At once when it has no secure name, for then it has
      // nothing better, or when the person picked this network. Otherwise last (Jack, 23 Nov: the secure name, Muon3D,
      // Bluetooth, and only then the plain way): whoever can block the secure name must not choose the plain one.
      const better = !picked && (!!e.cloud?.online || (route.kind === 'secure' && !!e.nearby))
      let own = null as (RouteWords & { line: string }) | null
      // The question's words, read again when more is known.
      let ask = null as (() => { line: string, detail?: string } | null) | null
      let unsupported = false
      const plain = async (): Promise<boolean | undefined> => {
        const direct = await this.connectByAddressFor(e, id)
        if (this.refusedKey === e.key) return false
        if (direct.ok) {
          this.notice = null
          return true
        }
        if (this.notice === LNA_PREPROMPT) this.notice = null
        if (direct.why === 'stale') return
        // Only where there was an address on a network to ask. With none, the service's word stands: another network.
        unsupported = direct.why === 'unsupported' && plainWaysOf(e).some(a => isPrivateAddress(a))
        if (direct.why === 'blocked') why = 'blocked'
        // The secure name has its own words for the router blocking it; without one, this was the whole attempt.
        // "Connect anyway" is asked with its own reason, whatever became of the name (KAN-13413).
        const asks = direct.why === 'unencrypted'
        if (asks || (why !== 'rebinding' && why !== 'weak' && (route.kind !== 'secure' || direct.tried))) {
          const words = () => directFailure(e.name, direct, e.cloud ? true : id ? false : null)
          const said = words()
          if (said) own = { ...said, asks }
          if (asks) ask = words
        }
        return false
      }
      const known = why === 'rebinding' || why === 'weak' || route.kind !== 'secure' || plainWaysOf(e).length > 0
      if (known && !better) {
        const opened = await plain()
        if (opened !== false || this.refusedKey === e.key) return opened
      }
      // Nothing else carried it: the name gets the rest of its time (KAN-9748).
      const late = async () => {
        if (!slow || route.kind !== 'secure') return false
        this.notice = stillTryingLine(e.name)
        const last = await this.connectSlowName(e, route.name, id, slow, e.section === 'found')
        pending = false
        if (!last.ok && why !== 'blocked') why = localFailure(id, last.why === 'slow' ? 'late' : last.why)
        if (!last.ok && own && ask) own = { ...own, ...ask() }
        return last.ok
      }
      const lineNow = () => {
        if (own) return own.line
        if (why === 'blocked') return LOCAL_ACCESS_BLOCKED
        if (why === 'rebinding') return REBINDING_LINE
        if (why === 'weak') return weakLine(e.name)
        // Not asked is not away: a browser without this way can't know where the printer is.
        return why === 'elsewhere' && !unsupported ? NOT_ON_YOUR_NETWORK : "Couldn't connect locally."
      }
      if (picked) {
        if (await late()) return true
        this.notice = null
        this.failRoute(e, 'local', lineNow(), why, { ...own, once: !hold })
        return false
      }
      // Auto moves on, and says why this network was skipped.
      if (why === 'blocked') this.notice = LOCAL_ACCESS_BLOCKED
      else if (why === 'rebinding' && !pending) this.notice = `${REBINDING_LINE} ${REBINDING_FIX}`
      let opened: boolean | undefined = false
      if (e.cloud?.online) opened = await this.connectCloud(e, undefined, true)
      else if (e.nearby) opened = await this.connectOverBluetooth(e, e.nearby, true)
      // Opened, or taken over by a newer open.
      if (opened !== false || this.refusedKey === e.key) return opened
      if (known && better) {
        const last = await plain()
        if (last !== false || this.refusedKey === e.key) return last
      }
      if (await late()) {
        this.notice = null
        return true
      }
      // A saved card still has a page when this browser cannot use its address. Only after Auto's other ways.
      if (unsupported && e.section === 'local' && e.saved.length && wanted() && this.goToItsPage(e)) return
      // Never the sign-in page from here (KAN-6283): another network gets its own line and the routes that are there.
      if (own && (own.asks || why !== 'weak')) {
        this.notice = null
        this.failRoute(e, 'local', lineNow(), why, { ...own, auto: true })
      } else if (why === 'elsewhere' || why === 'rebinding' || why === 'weak' || (why === 'blocked' && besideAddrs(id).length)) this.failRoute(e, 'local', lineNow(), why, { auto: true })
      else failNothing(this, e, lineNow(), why)
      return opened
    } finally {
      this.holdKey = null
      this.chainWanted = null
    }
  }

  /** Opens over the secure name once the probe an open moved past answers (KAN-9748). False when it does not. */
  async connectSlowName (e: DirectoryEntry, name: string, id: string | null | undefined, probe: Promise<SecureReach>, temporary = false): Promise<InPlaceResult> {
    let result: InPlaceResult = { ok: false, why: 'unreachable' }
    await this.run(e.key, async () => {
      const generation = currentOpenGeneration()
      result = await connectInPlace({ name, temporary, label: e.name, endpointId: e.endpointId, printerId: id, probe, isCurrent: () => generation === currentOpenGeneration() })
        .catch((error: unknown): InPlaceResult => refusedHere(e, error))
      if (result.ok && id) {
        clearRelayChoice(id)
        letGoAfterOpen(() => leaveBluetoothRoute(id))
      }
      return result.ok
    }, false, 'lan', id)
    return result as InPlaceResult
  }

  /** Asked again just before activation releases a working session. A recovery is left alone too. */
  autoLocalCheck (id: string | null | undefined, live: boolean, move?: AbortController) {
    const generation = currentOpenGeneration()
    const account = cloudState.account?.id
    // A cloud socket can itself drop and retry on this same page while LAN proves itself.
    return () => !!id && !move?.signal.aborted && generation === currentOpenGeneration() && routeMode(id) === 'auto' &&
      account === cloudState.account?.id && !switchBusy() &&
      (live ? cloudState.activePrinterId?.toLowerCase() === id.toLowerCase() : !this.$store.state.socket?.open)
  }

  /** An automatic move to the local network, on the hosted page: in place over the secure name, no choice recorded. */
  async connectLocalInPlaceAuto (e: DirectoryEntry, secureName: string | null, move?: AbortController): Promise<boolean | undefined> {
    const id = e.cloud?.id ?? e.endpointId
    const live = !!this.$store.state.socket?.open
    let result: InPlaceResult = { ok: false, why: 'unreachable' }
    // A session that works is left only for a name that answers quickly twice in a row (KAN-9748).
    let name = secureName
    if (this.$store.state.socket?.open) {
      // Already on it over WebTransport (KAN-9628): local and encrypted, nothing to move for.
      if (isWebTransportApiUrl(this.$store.state.config?.apiUrl) && localSession.instance?.endpointId?.toLowerCase() === id?.toLowerCase()) return true
      const generation = currentOpenGeneration()
      const mode = routeMode(id)
      for (let i = 0; name && i < 2; i++) {
        const reach = await probeSecureApi(name, QUICK_MS, move?.signal)
        if (move?.signal.aborted) return
        if (reach === 'reached') continue
        // Not quick enough to leave a working route for. The way without the name is dialled beside it, untouched.
        if (!wtTargetById(id)) return false
        name = null
      }
      // Another open, or a route chosen, while they were asked: this move is off.
      if (move?.signal.aborted || currentOpenGeneration() !== generation || routeMode(id) !== mode) return false
    }
    const ran = await this.run(e.key, async () => {
      const check = this.autoLocalCheck(id, live, move)
      result = await connectInPlace({
        name,
        label: e.name,
        endpointId: e.endpointId,
        printerId: id,
        ...(move ? { move, upgrade: live ? move : undefined, isCurrent: check, mayTakeOver: check } : {})
      })
      if (result.ok && id) {
        clearRelayChoice(id)
        if (routeMode(id) === 'auto') letGoAfterOpen(() => leaveBluetoothRoute(id))
      }
      return result.ok
    }, false, 'lan', id, move)
    if (ran === undefined || result.ok || this.refusedKey === e.key || move) return ran
    // The secure name did not answer. With a live session still up (the probe fails before anything is torn down)
    // it stays as it is; with none, Muon3D then Bluetooth carry it, as an automatic open does.
    if (this.$store.state.socket?.open) return false
    if (e.cloud?.online) return this.connectCloud(e, undefined, true)
    if (e.nearby) return this.connectOverBluetooth(e, e.nearby, true)
    // No secure name: its plain ways are still there, as before this route.
    if (!name && plainWaysOf(e).length) return this.connectByAddressFor(e, idOf(e), true).then(direct => direct.ok)
    return false
  }

  connectLocal (e: DirectoryEntry, auto: boolean | { move: AbortController } = false, picked = true, hold = picked) {
    // Only the background controller tries a route beside the page. A person's press never waits on it.
    const move = typeof auto === 'object' ? auto.move : undefined
    const live = !!move && !!this.$store.state.socket?.open
    if (auto && routeMode(idOf(e)) !== 'auto') return false
    // An automatic move never opens a tab or leaves the page: only a person's Connect locally does.
    if (!auto && mayTrySecureName()) {
      return this.connectLocalFromHostedPage(e, this.localRouteFor(e), picked, hold)
    }
    // An automatic move on the hosted page can't dial a plain local address (the browser blocks it). Where the
    // printer's secure name is reachable it is opened in place, from Muon3D or from nothing: never through Muon3D,
    // which would re-open the relay session it may already be on (KAN-9451).
    if (auto && mayTrySecureName()) {
      const route = this.localRouteFor(e)
      if (route.kind === 'secure') return this.connectLocalInPlaceAuto(e, route.name, move)
      if (wtTargetById(idOf(e))) return this.connectLocalInPlaceAuto(e, null, move)
      if (live || move) return false
      if (e.cloud?.online) return this.connectCloud(e, undefined, true)
      // Nothing better: its plain ways in, held to its id (KAN-12442).
      if (plainWaysOf(e).length) return this.connectByAddressFor(e, idOf(e), true).then(direct => direct.ok)
    }
    const instance = this.localInstance(e)
    if (!instance) {
      // The service found it beside this browser but gave no address to use
      // (only the printer's own hotspot): there is nothing to open here.
      this.notice = `Muon3D doesn't know the local address for ${e.name}. ` +
        'Search again, or add it by the IP address its screen shows under System.'
      return
    }
    const id = e.cloud?.id ?? e.endpointId
    if (id && !auto && hold) chooseRouteMode(id, 'lan')
    return this.run(e.key, async () => {
      const target = e.section === 'found' ? { ...instance, temporary: true } : instance
      let opened: boolean
      try {
        if (move) {
          const check = this.autoLocalCheck(id, live, move)
          opened = live && id
            ? await tryLocalUpgrade(id, target, move, check, ready => activateLocalPrinter(target, id, ready, undefined, false, move))
            : await activateLocalPrinter(target, id, check, undefined, false, move)
        } else opened = await activateLocalPrinter(target, id)
      } catch (error) {
        if (!(error instanceof PrinterAccessRefused)) throw error
        if (live || move) return false
        // KAN-12575: the printer's own 403 carried no Muon3D session, so it says nothing about this person's access: the
        // account may still hold the printer online. Only a refusal of that route (it carries the session) is "no access".
        if (!e.cloud?.online) {
          activationState.error = `Could not connect to ${spokenName(e.name)} at its own address.`
          return false
        }
        // The 'lan' just held was a choice of this network, which cannot be opened: Auto again, so a later drop still fails over.
        if (id && routeMode(id) === 'lan') chooseRouteMode(id, 'auto')
        return openManagedRoute(e, undefined, false, false)
      }
      if (opened) {
        if (e.endpointId && (!auto || routeMode(id) === 'auto')) {
          const printer = e.endpointId
          letGoAfterOpen(() => {
            leaveBluetoothRoute(printer)
            dropCloudConnection(printer)
          })
        }
        return true
      }
      return auto && !move && (!id || routeMode(id) === 'auto') ? openManagedRoute(e, undefined, true) : false
    }, true, 'lan', id ?? instance.endpointId, move)
  }

  openLocalEntry (e: DirectoryEntry) {
    if (e.active) {
      this.afterOpen()
      return
    }
    return this.connectLocal(e, false, false)
  }

  openFoundEntry (e: DirectoryEntry, connect = false) {
    const row = e.row
    if (!row) return
    switch (row.action) {
      case 'open': {
        // KAN-14831: let the keyed page explain the choices while its normal background routes run.
        if (e.health === 'unconfirmed' && e.beside && !e.beside.linked && mayTrySecureName() && this.goToItsPage(e)) return
        const way = foundOpenFor(e, cloudState.printers, !!cloudState.account)
        // KAN-9628: this network, encrypted, is before Muon3D.
        if (way.kind === 'relay' && !(e.cloud?.online && wtTargetById(way.printerId))) {
          return this.run(e.key, async () => {
            await activateCloudPrinter(way.printerId)
            return true
          }, false, 'cloud', way.printerId)
        }
        // KAN-6283: "Connect" on a found tile is the local route. It never goes to the sign-in page: on this network it
        // connects, elsewhere it says the printer isn't here and offers the routes that are.
        return this.connectLocal(e, false, false)
      }
      case 'set-up': {
        // Heard over Bluetooth: the sheet, where the characters are compared. The finder is for one that is not heard.
        if (!row.nearby) {
          const id = row.lan?.endpointId ?? row.cloudId
          if (!id || row.checkFirst) return
          const suffix = row.lan?.suffix
          // The device's own word goes into a path: four hex characters or nothing. The full id goes along.
          if (row.lan && suffix && /^[0-9a-f]{4}$/i.test(suffix)) {
            noteFoundNew(row.lan.apiUrl, suffix.toLowerCase(), id)
            this.$router.push({ path: `/printers/new/${suffix.toLowerCase()}`, query: { p: id } }).catch(() => undefined)
          } else {
            this.$router.push({ path: '/setup/find', query: { p: id } }).catch(() => undefined)
          }
          return
        }
        this.setupForConnect = connect
        this.setupPrinter = row.nearby
        this.setupDialog = true
        return
      }
      case 'nearby-info':
        // Set up, and not on this network or an account: still this browser's to pair with over Bluetooth, signed in or not.
        if (row.nearby?.endpointId) return this.pairNearby(e)
        this.notice = `${row.name} is nearby. This browser hears it over Bluetooth, but it isn't on this ` +
          "network or your account. Join the network it's on, or link it to your account at the printer."
        return
      case 'open-bluetooth':
        return this.pairNearby(e)
      case 'open-cloud': {
        const id = row.cloudId
        if (!id) return this.pairNearby(e)
        return this.run(e.key, async () => {
          await activateCloudPrinter(id)
          return true
        }, false, 'cloud', id)
      }
      default: {
        // A press on a row always does something: a new kind of row does not compile until it is handled here.
        const unhandled: never = row.action
        consola.warn('No way to open this row', unhandled)
      }
    }
  }

  async openInstance (instance: InstanceConfig) {
    // Typed on the https page: its address is unencrypted, so its page asks first (KAN-13413).
    if (window.location.protocol === 'https:' && /^http:/i.test(instance.apiUrl) && lnaSupported() && this.$router) {
      this.$emit('click')
      const page = pageOf({ id: instance.endpointId ?? null, name: instance.name ?? '', instance })
      page.take()
      this.$router.push(printerPath(page.slug)).catch(page.missed)
      return
    }
    await this.run(`address:${instance.apiUrl}`, () => activateLocalPrinter(instance), false, 'lan', instance.endpointId)
  }

  // -- managing --------------------------------------------------------------

  link (e: DirectoryEntry) {
    // Repeat the check after sign-in, when the account or nearby list may have changed.
    const id = e.endpointId || e.row?.cloudId
    if (printerLinkState(e) !== 'link' || (id && (stillLinked(id, !!nearbyOf(id)?.linked) || cloudState.printers.some(p => p.id === id)))) {
      this.notice = 'This printer is already linked.'
      return
    }
    if (!this.account) {
      this.pendingLink = e
      this.accountDialog = true
      return
    }
    const target = linkTargetOf(e)
    const nearbyId = target?.printerId ?? ''
    this.linkExpectedId = id || nearbyId
    this.linkPrinterId = nearbyId
    this.linkHost = nearbyId ? '' : (target?.host ?? '')
    this.linkDialog = true
  }

  /** The sign-in was closed without signing in: the Link it was for is dropped, not kept for a later one. */
  @Watch('accountDialog')
  onAccountDialog (open: boolean) {
    if (!open && !this.account) this.pendingLink = null
  }

  onSignedIn () {
    const pending = this.pendingLink
    this.pendingLink = null
    if (pending) this.link(pending)
    const open = this.pendingOpen
    this.pendingOpen = null
    if (open) this.openFoundEntry(open)
  }

  /**
   * Remove always works, connected or not (KAN-9478): a stale saved printer is the active instance and never
   * connects, so asking for another connection first left it for good. The session it holds is dropped, then it goes.
   */
  async remove (e: DirectoryEntry) {
    // Removing closes its connection, and a stop may be going out over it.
    if (stopRunning() && !await stopsOver()) {
      this.notice = STOP_STILL_SENT
      return
    }
    noteOpenStarted()
    const live = e.saved.some(s => s.active || s.apiUrl === this.$store.state.config.apiUrl) || (e.active === 'local')
    if (live) {
      cancelActivation()
      Vue.$socket?.close()
      localSession.instance = null
      await this.$store.dispatch('config/onInitApiConfig', { apiUrl: '', socketUrl: '', authKey: '' })
    }
    for (const s of e.saved) cancelNearbyRetry(slugForInstance(s))
    stopAsking(e.endpointId ?? e.cloud?.id ?? null)
    // A removed printer is no target of the stop key.
    const gone = (e.endpointId ?? e.cloud?.id)?.toLowerCase()
    if (gone && deferred.opening?.id.toLowerCase() === gone) deferred.opening = null
    for (const s of e.saved) await this.$store.dispatch('config/removeInstance', s)
    if (!e.cloud) forgetCardStop(e)
    if (live) this.$router?.push('/').catch(() => {})
  }

  askForAccess (e: DirectoryEntry) {
    if (!e.host) return
    this.accessClient = lanPrinterAccess(`http://${e.host}`)
    this.accessAsk = { kind: 'join' }
    this.accessName = e.name
    this.accessDialog = true
  }

  onAccessAnswered () {
    refreshKnownPrinters().catch(() => {})
  }

  async openAccess (e: DirectoryEntry) {
    if (!e.active) {
      if (e.section === 'cloud') await this.connectCloud(e)
      else await this.connectLocal(e)
      if (activationState.error || this.refusedKey === e.key) return
    }
    this.$emit('click')
    const hash = this.$store.getters['server/componentSupport']('muon_access') ? '#access' : '#protection'
    const settings = scopedPath('/settings', activeSlug())
    if (this.$route.path !== settings || this.$route.hash !== hash) {
      this.$router.push({ path: settings, hash }).catch(() => {})
    }
  }
}
