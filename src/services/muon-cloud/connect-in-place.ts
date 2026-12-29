/**
 * Connecting to a printer on this network FROM the hosted page, in the same tab (KAN-5459, Jack 23 Nov: "it should
 * just open on control.muon3d.com as 'connected locally'").
 *
 * A printer holds a certificate for its own name, `<label>.muonlan.net`, so an https page may reach it: Moonraker over
 * `https://<name>` and its socket on `wss://<name>/websocket`. Nothing here leaves the page. The printer answers a
 * request from https://control.muon3d.com with the CORS and Private Network Access headers a public page needs.
 *
 * What it sends to the printer: nothing from the Muon3D account. The probe is a plain GET with `credentials: 'omit'`
 * and no headers. After it, the printer is opened as any local printer is (activateLocalPrinter), which speaks to its
 * own Moonraker with that printer's own Moonraker login, kept per printer. No console token is ever an input here.
 *
 * Only a name under our own zone is dialled (`printerName`), and a redirect is an error, so a reply can never send
 * the page off the zone.
 */
import { noPermissionProblem, permissionRefused } from '@/services/managed-transport/refusal'
import store from '@/store'
import { deviceOffline } from '@/services/connection/network'
import { isManagedApiUrl, isWebTransportApiUrl } from './origin'
import { lanUntried, wtTargetById, type WtTarget } from './wt-route'
import { hostName, plainKey, resumePlain } from './plain-choice'
import { plainIsOver } from './plain-over'
import { noteNameTry } from './secure-tries'
import { whyNotSecure } from './why-not-secure'
import { canTrialLanBesideLive, tryLocalUpgrade } from './auto-local'
import { switchBusy } from './switch-busy'
import { stopRunning } from '@/services/control/stop-running'
import { stopsOver } from '@/services/control/after-stops'
import { dialForOpen, openOverWebTransport } from './wt-open'
import { localSession } from './local-session'
import type { InstanceConfig } from '@/store/config/types'
import { printerName } from '@/services/secure-origin'
import { clearRelayChoice } from '@/services/secure-origin/hosted'
import { MUON_LOCAL_URL, MUON_LOCAL_QUESTION, openMuonLocal, setLeave } from './muon-local'
import { activateCloudPrinter, activateLocalPrinter, activationState, webTransportReopen } from './activate'
import { autoRunning, type AutoMove, beginOpen, chooseRouteMode, endOpen, openInFlight, routeMode } from './route-choice'
import { cloudState, dropCloudConnection, rememberBluetoothOnly } from './state'
import { discoveryState, lanFetch, localNetworkPermission } from './discovery'
import { cantReachLine, desktopChromium, FAILS_AT_ONCE_MS, noWayHereLine, otherWaysLine, secureNameOnlyBrowser, stillTryingLine, weakLine } from './ways-in'
import { moveSavedTo } from './saved-address'
import { connectByAddress, directCandidates, LNA_PREPROMPT } from './direct-address'
import { asking, forgetSlowName, headStartFor, networkOf, noteSlowName, within, type SecureReach } from './secure-head-start'
import { rememberByAddress } from './direct-address-state'
import { currentOpenGeneration, noteOpenStarted } from '@/services/printer-pages/generation'
import { isPrinter, nearbyState, permittedPrinterFor, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { heardRecently } from '@/services/muon-ble/heard'
import { reconnectBluetooth, releaseBluetoothLink, stopUsingBluetoothFor, useBluetoothFor, wantsBluetoothFor } from '@/services/muon-ble/link'
import { retryBluetooth } from '@/services/muon-ble/retry'
import { startPairing } from '@/services/muon-ble/pairing'

/** Said when the browser's local-network question was refused. One line: the person's next step is in it. */
export const LOCAL_ACCESS_BLOCKED =
  "Your browser blocked access to printers on your network. Allow 'local network access' for control.muon3d.com in the address bar, then try again."

/**
 * Said when the secure name did not answer although the printer is on this network (KAN-6283): the router's DNS
 * rebinding protection drops a public name that points at a private address, so the name never resolves.
 */
export const REBINDING_LINE = "Your network's router may be blocking the printer's secure address (DNS rebinding protection)."
export const REBINDING_FIX = "To fix it, allow muonlan.net in the router's DNS rebind exceptions, or use another DNS server."

/** Said when the printer is not beside this browser at all: another network. Never a reason to sign in. */
export const NOT_ON_YOUR_NETWORK = "This printer isn't on your network."

/**
 * What the printer's page says when the secure name did not answer but the service puts the printer beside this
 * browser: the name never resolved (Chrome's Secure DNS, or the router's rebind protection).
 */
export function cantFindLine (label: string, secureName: string): string {
  if (!desktopChromium()) return `This browser can't reach ${label} at its secure address. The router may be blocking it, or the printer's certificate may have expired.`
  return `Your network or browser can't find ${label}'s local address (${secureName}). ` +
    "Turn off Chrome's Secure DNS (Settings › Privacy and security › Security), " +
    "or allow muonlan.net in your router's DNS rebind exceptions."
}

/**
 * The one line the printer's page shows under "Can't reach" for a failed local open (KAN-9478): the list page's own
 * wording for a refused or pending local-network permission, and a name-resolution failure of its own. Null when
 * there is nothing more to say than the page already does.
 */
export function openFailureLine (o: { why: string, printerId: string | null | undefined, label: string, secureName: string }): string | null {
  const kind = localFailure(o.printerId, o.why)
  if (kind === 'blocked') return LOCAL_ACCESS_BLOCKED
  if (kind === 'rebinding' && noWayHere(o.printerId)) return noWayHereLine(o.label)
  if (kind === 'weak') return weakLine(o.label)
  if (kind === 'rebinding') return cantFindLine(o.label, o.secureName)
  if (kind === 'elsewhere') return NOT_ON_YOUR_NETWORK
  return null
}

/**
 * Whether this browser has no way left to this printer but its secure name (KAN-9748): no local network access, not on
 * the account, and no WebTransport way to it, or that one just failed (KAN-9628).
 */
export function noWayHere (printerId: string | null | undefined): boolean {
  const want = printerId?.toLowerCase()
  return secureNameOnlyBrowser() && !lanUntried(printerId) && !cloudState.printers.some(p => p.id.toLowerCase() === want)
}

/** What the page says while the browser's one-time local-network question is open. */
export function permissionLine (permission: string): string | null {
  if (permission === 'denied') return LOCAL_ACCESS_BLOCKED
  if (permission === 'prompt') return LNA_PREPROMPT
  return null
}

export type LocalFailure = 'blocked' | 'weak' | 'rebinding' | 'elsewhere' | 'other'

/**
 * Why a local open failed, as far as a browser can tell. A fetch that cannot resolve or connect only says
 * "TypeError", so the service's own list decides: a printer it puts beside this browser whose secure name still
 * does not answer is the router blocking the name; one it does not list (after the list was read) is on another
 * network. Local-network permission denied is its own case (LOCAL_ACCESS_BLOCKED).
 *
 * Only a browser with Local Network Access can fall back to the printer's IP in place (direct-address.ts); elsewhere
 * http://<ip> is mixed content and https://<ip> has no certificate, so the way round is another route.
 */
export function localFailure (printerId: string | null | undefined, why: string, probed = true): LocalFailure {
  if (why === 'blocked') return 'blocked'
  // With no network on this device, nothing is blamed (KAN-9748).
  if ((why !== 'unreachable' && why !== 'late') || deviceOffline()) return 'other'
  const want = printerId?.toLowerCase()
  const beside = want ? discoveryState.cloud.find(c => c.printerId.toLowerCase() === want) : undefined
  // Only a failure that came at once can be the name: after a timeout the router is never blamed (KAN-9748).
  if (beside) return !probed ? 'other' : whyNotSecure(printerId) === 'elsewhere' ? 'elsewhere' : why === 'late' ? 'weak' : 'rebinding'
  return discoveryState.cloudChecked ? 'elsewhere' : 'other'
}

/** The addresses of a printer the service lists beside this browser, for a direct connect. */
export function besideAddrs (printerId: string | null | undefined): string[] {
  const want = printerId?.toLowerCase()
  const beside = want ? discoveryState.cloud.find(c => c.printerId.toLowerCase() === want) : undefined
  return directCandidates(beside?.localAddrs ?? [])
}

/** How long the secure name's first answer is waited for: it wins over a fallback when it comes within this. */
const PROBE_MS = 15_000
/** The second try, before anything is said. */
export const RETRY_PROBE_MS = 10_000
/** A try made in the background afterwards, and the pause between tries (KAN-9748). */
export const BACKGROUND_PROBE_MS = 30_000
export const BACKGROUND_PAUSE_MS = 5000
export const BACKGROUND_FOR_MS = 10 * 60_000

export type { SecureReach }
/**
 * Whether anything answers HTTP at the name at all. An answer the page may not read (no CORS headers on a 502 or 401) is
 * still an answer: the name resolves. Asked only before the router would be blamed.
 */
async function answersAtAll (zoned: string, signal?: AbortSignal): Promise<boolean> {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal?.addEventListener('abort', cancel)
  const timer = setTimeout(() => controller.abort(), QUICK_MS)
  try {
    const response = await lanFetch(`https://${zoned}/server/info`, { mode: 'no-cors', credentials: 'omit', cache: 'no-store', signal: controller.signal })
    return response.type === 'opaque' || response.status > 0
  } catch {
    return false
  } finally {
    signal?.removeEventListener('abort', cancel)
    clearTimeout(timer)
  }
}

/** Between the two tries of a name. */
export const TRY_GAP_MS = 1000
/** To move off a working route, the name answers this fast, twice in a row (KAN-9748). */
export const QUICK_MS = 2000

export type InPlaceResult =
  | { ok: true }
  | { ok: false, why: 'blocked' | 'unreachable' | 'late' | 'answered' | 'failed' | 'bad-name' | 'stale' }
  /**
   * The name has not answered within its head start (KAN-9748): take the next route. `probe` is still running; hand it
   * back to connectInPlace when nothing else opened the printer, or once it says 'reached'.
   */
  | { ok: false, why: 'slow', probe: Promise<SecureReach> }

/** The Fluidd instance for a printer's secure name, or null for a name that is not under our zone. */
export function secureInstance (name: string, label: string, endpointId?: string | null): InstanceConfig | null {
  const zoned = printerName(name)
  if (!zoned) return null
  return {
    name: label,
    apiUrl: `https://${zoned}`,
    socketUrl: `wss://${zoned}/websocket`,
    active: true,
    ...(endpointId ? { endpointId } : {})
  }
}

/**
 * Whether this page reaches the printer's Moonraker over its secure name: `GET /server/info`, no credentials, no
 * redirects. 'blocked' is a refused local-network permission, told apart from a printer that is off or elsewhere.
 * A 403 here is 'unreachable', never a refusal of this person: the request carries no session, so the printer cannot
 * know who is asking (a Viewer on its network is refused here and still reaches it through Muon3D). Only a refusal
 * of a request that carried a session counts as 'no access' (KAN-12442).
 */
export async function probeSecureApi (name: string, limit = PROBE_MS, signal?: AbortSignal): Promise<SecureReach> {
  const zoned = printerName(name)
  if (!zoned) return 'unreachable'
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal?.addEventListener('abort', cancel)
  const timer = setTimeout(() => controller.abort(), limit)
  const started = Date.now()
  // A phone suspends a tab that is out of sight, and its requests then fail for no reason of the network's.
  let hidden = document.visibilityState === 'hidden'
  const hid = () => { hidden = hidden || document.visibilityState === 'hidden' }
  document.addEventListener('visibilitychange', hid)
  try {
    const response = await lanFetch(`https://${zoned}/server/info`, {
      mode: 'cors', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: controller.signal
    })
    return response.ok ? 'reached' : 'answered'
  } catch {
    if (signal?.aborted) return 'unreachable'
    const late = hidden || Date.now() - started >= FAILS_AT_ONCE_MS
    if ((await localNetworkPermission()) === 'denied') return 'blocked'
    return late ? 'late' : 'unreachable'
  } finally {
    document.removeEventListener('visibilitychange', hid)
    signal?.removeEventListener('abort', cancel)
    clearTimeout(timer)
  }
}

/**
 * The probe an open uses. It is asked twice before anything is said (KAN-9748). 'unreachable' (the only answer the
 * router may be blamed for) means both tries failed at once: a browser is told no reason, so this is the best evidence
 * it can have that the name does not resolve. Anything slower is 'late'.
 */
function probeTwice (name: string, signal?: AbortSignal): Promise<SecureReach> {
  const state = { atOnce: false }
  const probe = (async () => {
    const first = await probeSecureApi(name, PROBE_MS, signal)
    if (signal?.aborted) return first
    if (first !== 'late' && first !== 'unreachable') return first
    state.atOnce = first === 'unreachable'
    await new Promise<void>(resolve => {
      const done = () => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', done)
        resolve()
      }
      const timer = setTimeout(done, TRY_GAP_MS)
      signal?.addEventListener('abort', done)
    })
    if (signal?.aborted) return first
    const second = await tryAgain(name, first, signal)
    if (signal?.aborted) return second
    const zoned = printerName(name)
    return second === 'unreachable' && zoned && await answersAtAll(zoned, signal) ? 'answered' : second
  })()
  firstTries.set(probe, state)
  return probe
}

// The pinned route still gets its turn if the relay fails to open.
const deferredLan = new WeakSet<Promise<SecureReach>>()
/** Probes whose first try failed at once: not a name to move past, its second try is a second away. */
const firstTries = new WeakMap<Promise<SecureReach>, { atOnce: boolean }>()

async function tryAgain (name: string, first: SecureReach, signal?: AbortSignal): Promise<SecureReach> {
  const second = await probeSecureApi(name, RETRY_PROBE_MS, signal)
  return first === 'late' && second === 'unreachable' ? 'late' : second
}

/** Whether this printer is already open over WebTransport: local and encrypted, nothing to move for. */
function onWebTransport (id: string): boolean {
  return isWebTransportApiUrl(store.state.config.apiUrl) && !!store.state.socket?.open &&
    localSession.instance?.endpointId?.toLowerCase() === id.toLowerCase()
}

/** Whether the session Control has open is this printer's, by whichever way. */
function openIs (id: string): boolean {
  const want = id.toLowerCase()
  const apiUrl: string = store.state.config.apiUrl ?? ''
  if (!apiUrl) return false
  return (isManagedApiUrl(apiUrl) ? cloudState.activePrinterId : localSession.instance?.endpointId)?.toLowerCase() === want
}

/** Whether Control's session is this printer's by another way than its secure name: Muon3D, or its plain address. */
function onFallback (id: string): boolean {
  const apiUrl: string = store.state.config.apiUrl ?? ''
  if (isManagedApiUrl(apiUrl)) return cloudState.activePrinterId?.toLowerCase() === id
  if (isWebTransportApiUrl(apiUrl)) return localSession.instance?.endpointId?.toLowerCase() === id
  return /^http:/i.test(apiUrl) && localSession.instance?.endpointId?.toLowerCase() === id
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Keeps asking a secure name that was slow, and moves over to it when it answers (KAN-9748): from Muon3D or the plain
 * address that opened meanwhile (after two quick answers in a row), or onto a page still waiting for this printer.
 * Never while an open is running, never past a route the person chose, and no longer once the printer is not open or
 * wanted.
 */
async function switchOverWhenAnswered (o: ConnectInPlaceOptions, probe: Promise<SecureReach>): Promise<void> {
  const id = (o.printerId ?? o.endpointId)?.toLowerCase()
  const zoned = printerName(o.name ?? '')
  if (!id || !zoned) return
  const mine = Symbol(id)
  asking.set(id, mine)
  const generation = currentOpenGeneration()
  const until = Date.now() + BACKGROUND_FOR_MS
  const live = () => asking.get(id) === mine && Date.now() < until
  const waiting = () => !store.state.config.apiUrl && currentOpenGeneration() === generation && !!o.stillShown?.()
  // KAN-14567: the controller owns the fallback throughout retries. A late HTTP answer
  // cannot displace an established route or bypass its socket proof.
  const controlled = autoRunning()
  const automatic = () => routeMode(id) === 'auto' && onFallback(id) && (controlled || autoRunning() || store.state.socket?.open)
  // Even a held local choice can have a working plain or pinned fallback when the name catches up.
  const allowed = () => ['auto', 'lan'].includes(routeMode(id)) && !wantsBluetoothFor(id) && !automatic() &&
    (!store.state.socket?.open || !onFallback(id) || canTrialLanBesideLive())
  let reach = await probe
  let quick = 0
  for (;;) {
    while (live() && (openInFlight() || activationState.switching)) await sleep(200)
    // A caller waiting on this same probe takes it first.
    await sleep(0)
    if (!live() || !allowed() || reach === 'unreachable' || reach === 'blocked') {
      if (asking.get(id) === mine) asking.delete(id)
      return
    }
    const working = onFallback(id)
    if (!working && !waiting()) return
    if (working ? quick >= 2 : reach === 'reached') {
      if (!switchBusy()) break
      await sleep(BACKGROUND_PAUSE_MS)
      continue
    }
    await sleep(quick ? TRY_GAP_MS : BACKGROUND_PAUSE_MS)
    if (document.visibilityState === 'hidden') continue
    reach = await probeSecureApi(zoned, working ? QUICK_MS : BACKGROUND_PROBE_MS)
    quick = reach === 'reached' ? quick + 1 : 0
    // Not quick enough for a working route is not a reason to stop asking.
    if (working && reach !== 'reached') reach = 'late'
  }

  const before = localSession.instance
  const relayed = isManagedApiUrl(store.state.config.apiUrl ?? '')
  const reopen = webTransportReopen()
  const working = onFallback(id)
  const opened = currentOpenGeneration()
  const unchanged = () => live() && currentOpenGeneration() === opened && allowed()
  beginOpen()
  try {
    const moved = await connectInPlace({
      ...o,
      headStart: false,
      switching: true,
      probe: Promise.resolve('reached'),
      isCurrent: unchanged,
      ...(relayed ? { mayTakeOver: () => unchanged() && !switchBusy() } : {})
    })
    if (moved.ok) {
      forgetSlowName(zoned)
      clearRelayChoice(id)
      return
    }
    // The move did not take on this link: back to what was working, unless something else was asked for since.
    if (!working || !unchanged()) return
    if (relayed) await activateCloudPrinter(o.printerId ?? id)
    else if (reopen) await reopen()
    else if (before) {
      // It was open there a moment ago, by the person's own choice: that is not opening it anew (KAN-13413).
      resumePlain(plainKey(o.printerId ?? id, null), hostName(before.apiUrl)!)
      await connectByAddress({ addrs: [new URL(before.apiUrl).hostname], label: before.name, printerId: o.printerId ?? id, isCurrent: unchanged })
    }
  } finally {
    endOpen()
    if (asking.get(id) === mine) asking.delete(id)
  }
}

export interface ConnectInPlaceOptions {
  /** The printer's secure name, or null for a printer that has none. */
  name: string | null, label: string, temporary?: boolean, endpointId?: string | null, printerId?: string | null, isCurrent?: () => boolean,
  /** The caller has another route to try: answer 'slow' when the name has not answered in its head start. */
  headStart?: boolean,
  /** The probe an earlier 'slow' answer left running. */
  probe?: Promise<SecureReach>,
  /** Whether the page still waits for this printer, should the name answer after nothing else opened it. */
  stillShown?: () => boolean,
  /** The background asking's own move: it stays on record until it is done. */
  switching?: boolean,
  /** A working session is open. Prove the local socket beside it before the move (KAN-14567). */
  upgrade?: AutoMove,
  move?: AutoMove,
  /** For a move nobody pressed: asked again right before what is open is let go of. False leaves it open. */
  mayTakeOver?: () => boolean
}

/**
 * The probe, given only its head start: null when it has not answered in that time and the next route may start. While
 * the browser's local-network question is open the person has the whole probe time to answer it, unless Muon3D can
 * carry the printer meanwhile (Control moves over to the name once they allow it).
 */
async function headStart (name: string, probe: Promise<SecureReach>, printerId: string | null | undefined): Promise<SecureReach | null> {
  const zoned = printerName(name)
  const want = printerId?.toLowerCase()
  // Muon3D needs no permission of the browser's, so it does not wait for the answer to one.
  const relay = cloudState.printers.some(p => p.id.toLowerCase() === want && p.online)
  // KAN-14835: let an already answered name win, but give the relay
  // the very next turn. A held LAN choice keeps its normal window.
  if (relay && routeMode(printerId) === 'auto') return within(probe, 0)
  if (!zoned || (!relay && (await localNetworkPermission()) === 'prompt')) return probe
  const network = networkOf(discoveryState.cloud.find(c => c.printerId.toLowerCase() === want)?.localAddrs)
  let early = await within(probe, headStartFor(zoned, network))
  // A second try that hangs is not waited for: the next route is a second away at most.
  if (early === null && firstTries.get(probe)?.atOnce) early = await within(probe, TRY_GAP_MS)
  if (early === null) noteSlowName(zoned, network)
  // It may still answer: then it is not a name this network drops.
  probe.then(reach => { if (reach === 'reached') forgetSlowName(zoned) }, () => {})
  return early
}

/** WebTransport has this long to itself when Muon3D can carry the printer, so a blocked one costs no noticeable time. */
export const WT_BESIDE_MS = 1500

/**
 * The way without the name (KAN-9628): WebTransport to the address the service lists, beside a name that is still being
 * asked (`probe`). 'name' when the name answered first; a result when this way settled it; null when it did not answer.
 * The session is made before anything is torn down.
 */
async function overWebTransport (o: ConnectInPlaceOptions, id: string, target: WtTarget, probe: Promise<SecureReach> | null): Promise<InPlaceResult | 'name' | null> {
  // KAN-14567: a browser dial can resolve after cancellation. Give that session
  // straight back and clear the shorter relay budget as soon as the page moves on.
  const dial = dialForOpen(id, target)
  const closeLate = () => { dial.then(session => session?.close()).catch(() => {}) }
  const carried = cloudState.printers.some(p => p.id.toLowerCase() === id.toLowerCase() && p.online)
  const signal = o.move?.signal
  let cancel: () => void
  const pending = signal
    ? Promise.race([dial, new Promise<null>(resolve => {
      cancel = () => resolve(null)
      signal.addEventListener('abort', cancel)
    })])
    : dial
  const lan = carried ? within(pending, WT_BESIDE_MS) : pending
  const named = probe && new Promise<'name'>(resolve => { probe.then(reach => { if (reach === 'reached') resolve('name') }, () => {}) })
  const first = await (named ? Promise.race([lan, named]) : lan).finally(() => signal?.removeEventListener('abort', cancel))
  if (first === 'name' || !first) {
    closeLate()
    if (signal?.aborted) return { ok: false, why: 'stale' }
    return first === 'name' ? 'name' : null
  }
  // Another open or a removal came while it was dialled, or this printer's session is in the middle of an upload or a
  // print start: neither is broken into.
  const stale = !!o.isCurrent && !o.isCurrent()
  let check = o.mayTakeOver
  const mayTakeOver = () => !(openIs(id) && switchBusy()) && (check?.() ?? true)
  if (stale || !mayTakeOver()) {
    first.close()
    return { ok: false, why: stale ? 'stale' : 'failed' }
  }
  let handedOver = false
  const activate = () => {
    handedOver = true
    return openOverWebTransport({ printerId: id, label: o.label, endpointId: o.endpointId }, target, undefined, first, o.temporary, mayTakeOver, o.move)
  }
  if (o.upgrade) {
    try {
      const opened = await tryLocalUpgrade(id, first, o.upgrade, o.isCurrent ?? (() => true), ready => {
        check = ready
        return activate()
      })
      if (!opened) return { ok: false, why: 'failed' }
    } finally {
      if (!handedOver) first.close()
    }
  } else if (!await activate()) return null
  // The installed transport can be re-opened by the person after this trial is over.
  check = undefined
  asking.delete(id.toLowerCase())
  return { ok: true }
}

/**
 * The one secure way in on this network, in place: the printer's secure name, and beside it, once the name has had its
 * head start (or at once for a printer with no name), WebTransport to its address (KAN-9628). Call it straight from the
 * click: the browser's local-network question belongs to that gesture, and the probe is the first thing this does.
 */
export async function connectInPlace (o: ConnectInPlaceOptions): Promise<InPlaceResult> {
  // WebTransport dials before tryLocalUpgrade sees the pinned session (KAN-14567).
  if (o.upgrade && !canTrialLanBesideLive()) return { ok: false, why: 'failed' }
  const instance = o.name ? secureInstance(o.name, o.label, o.endpointId ?? o.printerId) : null
  const id = o.printerId ?? o.endpointId ?? null
  // A handed-back probe only needs the pinned attempt if the relay went first.
  let lan = id && (!o.probe || deferredLan.delete(o.probe)) ? wtTargetById(id) : null
  if (!instance) {
    if (!lan || !id) return { ok: false, why: 'bad-name' }
    if (onWebTransport(id)) return { ok: true }
    const over = await overWebTransport(o, id, lan, null)
    return over && over !== 'name' ? over : { ok: false, why: 'bad-name' }
  }
  const started = Date.now()
  const probe = o.probe ?? probeTwice(o.name!, o.move?.signal)
  if (id && !o.probe && !o.move) noteNameTry(id, probe, printerName(o.name) ?? undefined)
  let reach = o.headStart ? await headStart(o.name!, probe, id) : await probe
  // The probe can take seconds (and a local-network prompt): another open or a removal since means this one is stale.
  if (o.isCurrent && !o.isCurrent()) return { ok: false, why: 'stale' }
  // No second head start for a pinned address from the same stale listing.
  // The caller can reuse this exact probe if cloud activation fails.
  if (reach === null && id && routeMode(id) === 'auto' &&
    cloudState.printers.some(p => p.id.toLowerCase() === id.toLowerCase() && p.online)) {
    deferredLan.add(probe)
    switchOverWhenAnswered(o, probe).catch(() => {})
    return { ok: false, why: 'slow', probe }
  }
  // The service's list may have landed during the head start. It is never waited for.
  if (reach !== 'reached' && !lan && id && !o.probe) lan = wtTargetById(id)
  if (reach !== 'reached' && lan && id) {
    if (onWebTransport(id)) return { ok: true }
    const over = await overWebTransport(o, id, lan, reach === null ? probe : null)
    if (over === 'name') reach = 'reached'
    else if (over) {
      // A name that was only slow is still asked, and takes the printer back by #915's rule: it carries the camera.
      if (over.ok && !o.move && (reach === null || reach === 'late')) switchOverWhenAnswered(o, probe).catch(() => {})
      return over
    }
    if (o.isCurrent && !o.isCurrent()) return { ok: false, why: 'stale' }
  }
  if (!o.move && (reach === null || (reach === 'late' && !o.probe))) switchOverWhenAnswered(o, probe).catch(() => {})
  if (reach === null) return { ok: false, why: 'slow', probe }
  if (reach === 'reached' && !o.switching) asking.delete((o.printerId ?? o.endpointId ?? '').toLowerCase())
  if (reach !== 'reached') return { ok: false, why: reach }
  if (o.temporary) instance.temporary = true
  if (o.mayTakeOver && !o.mayTakeOver()) return { ok: false, why: 'failed' }
  const weak = !!o.probe || Date.now() - started >= FAILS_AT_ONCE_MS
  const activate = () => o.mayTakeOver
    ? activateLocalPrinter(instance, o.printerId ?? o.endpointId ?? null, o.mayTakeOver, undefined, false, o.move)
    : activateLocalPrinter(instance, o.printerId ?? o.endpointId ?? null)
  let activated = o.upgrade && id
    ? await tryLocalUpgrade(id, instance, o.upgrade, o.mayTakeOver ?? (() => true), ready => activateLocalPrinter(instance, id, ready, undefined, false, o.move))
    : await activate()
  // KAN-14567: a failed named socket may still have a pinned alternative. Never retry
  // without proof, or start a second dial after a cancellation or a takeover.
  if (o.move?.signal.aborted || (!activated && o.move?.taken)) return { ok: false, why: 'stale' }
  // A weak link loses a request now and then: one more go, unless it was another printer or another open took over.
  if (!activated && !o.upgrade && weak && activationState.error && !activationState.mismatch && !(o.isCurrent && !o.isCurrent())) {
    activated = await activate()
  }
  if (!activated) {
    // The name answered and would not open: the way without it, unless another printer is at that name.
    if (lan && id && !activationState.mismatch && (!o.isCurrent || o.isCurrent())) {
      const over = await overWebTransport(o, id, lan, null)
      if (over && over !== 'name') return over
    }
    return { ok: false, why: 'failed' }
  }
  // The secure name works again: a reload goes to it, not to the address used while it did not.
  rememberByAddress(o.printerId ?? o.endpointId, null)
  plainIsOver(o.printerId ?? o.endpointId)
  if (!o.temporary) moveSavedTo(instance, o.endpointId ?? o.printerId)
  return { ok: true }
}

export interface OpenOnNetwork {
  refusal?: ReturnType<typeof noPermissionProblem>;
  /** The printer was opened (in place, or through Muon3D): the caller goes to it. */
  opened: boolean;
  /** The one plain line to show, when there is one. */
  line: string | null;
  /** Nothing opened it: ask whether to open muon3d.local. */
  ask: boolean;
  /** The printer answered too slowly: offer Try again. */
  again?: boolean;
  /** Only a connection without encryption is left: the printer's own page says why, and asks (KAN-13413). */
  page?: boolean;
}

/**
 * The printer's Bluetooth device when it is detected nearby without a chooser: heard in the last 30 seconds, or a
 * device this browser already holds permission for (what the printer tile's failover uses). Null otherwise; the
 * chooser needs its own click and is never opened from here.
 */
async function detectedNearby (printerId: string): Promise<NearbyPrinter | null> {
  const now = Date.now()
  const heard = nearbyState.printers.find(p => !!p.device && isPrinter(p, printerId) && heardRecently(p, now))
  return heard ?? await permittedPrinterFor(printerId).catch(() => null)
}

/**
 * Opens the printer over Bluetooth, as the tile does (pairNearbyPrinter with no held route). A printer that does
 * not know this browser goes into pairing. Returns whether Bluetooth took it; on a failure nothing stays held.
 */
async function openOverBluetooth (printerId: string, label: string, heard: NearbyPrinter, isCurrent: () => boolean): Promise<'opened' | 'pairing' | 'failed'> {
  // A stop may be going out over the connections taken down here. Nothing was touched yet, so nothing is let go of either.
  if (stopRunning() && !await stopsOver(isCurrent)) return 'failed'
  chooseRouteMode(printerId, 'auto')
  if (!cloudState.printers.some(p => p.id === printerId)) rememberBluetoothOnly(printerId, heard.display || heard.localName || label)
  retryBluetooth(printerId)
  try {
    useBluetoothFor(printerId, heard.device)
    await releaseBluetoothLink(printerId)
    // Pressed while the link was being hung up.
    if (stopRunning() && !await stopsOver(isCurrent)) throw new Error('Not opened: a stop is still being sent')
    reconnectBluetooth(printerId)
    dropCloudConnection(printerId)
    await activateCloudPrinter(printerId)
    return 'opened'
  } catch (error) {
    if (activationState.pairing === printerId) {
      await startPairing(printerId).catch(() => {})
      return 'pairing'
    }
    stopUsingBluetoothFor(printerId)
    if (permissionRefused(error)) throw error
    return 'failed'
  }
}

/**
 * What a click on a printer found on this network does from the hosted page when no route was picked (a scan result,
 * the sign-in page's list): connect in place over its secure name, else Muon3D's relay where the account holds the
 * printer online, else Bluetooth where the printer is detected nearby, else say what else reaches it and ask about muon3d.local.
 * Signed out there is no relay: this network, Bluetooth, the line and the question. Never an address of the printer itself.
 */
export async function openOnNetwork (o: {
  name: string | null, label: string, printerId: string,
  /** The line to show while only the slow secure name is left (KAN-9748). */
  onWaiting?: (line: string) => void
}): Promise<OpenOnNetwork> {
  const generation = noteOpenStarted()
  beginOpen()
  try {
    return await tryNetworkRoutes(o, generation)
  } catch (error) {
    if (!permissionRefused(error)) throw error
    if (generation !== currentOpenGeneration()) return { opened: false, line: null, ask: false }
    return { opened: false, line: null, ask: false, refusal: noPermissionProblem(o.printerId) }
  } finally {
    endOpen()
  }
}

async function tryNetworkRoutes (o: Parameters<typeof openOnNetwork>[0], generation: number): Promise<OpenOnNetwork> {
  const isCurrent = () => generation === currentOpenGeneration()
  const secure = (probe?: Promise<SecureReach>) => connectInPlace({ name: o.name, label: o.label, printerId: o.printerId, isCurrent, headStart: !probe, probe })
    .catch((error: unknown): InPlaceResult => {
      // The printer refused opening it on this network, which sends no Muon3D session (KAN-12442): the account may still
      // hold it, so Muon3D is tried next. Only a refusal of a request that carried a session ends in "no access".
      if (permissionRefused(error)) return { ok: false, why: 'failed' }
      throw error
    })
  const opened = () => {
    chooseRouteMode(o.printerId, 'auto')
    clearRelayChoice(o.printerId)
    return { opened: true, line: null, ask: false }
  }
  const done = await secure()
  if (!done.ok && done.why === 'stale') return { opened: false, line: null, ask: false }
  if (done.ok) return opened()
  // Still unanswered after its head start: the other routes go on as for a name that failed (KAN-9748).
  const slow = done.why === 'slow' ? done : null
  let blocked = done.why === 'blocked'
  let why = localFailure(o.printerId, done.why === 'slow' ? 'unreachable' : done.why)
  // A name that is only slow so far is not yet the router's doing.
  const reason = () => blocked ? LOCAL_ACCESS_BLOCKED : why === 'rebinding' && !slow ? `${REBINDING_LINE} ${REBINDING_FIX}` : null
  if (cloudState.printers.some(p => p.id === o.printerId && p.online)) {
    try {
      await activateCloudPrinter(o.printerId)
      return { opened: true, line: reason(), ask: false }
    } catch (error) {
      if (permissionRefused(error)) throw error
    }
  }
  const heard = await detectedNearby(o.printerId)
  if (heard) {
    const bt = await openOverBluetooth(o.printerId, o.label, heard, isCurrent)
    if (bt === 'opened') return { opened: true, line: null, ask: false }
    if (bt === 'pairing') return { opened: false, line: null, ask: false }
  }
  // Last, its address (KAN-6283): the name did not resolve although the printer is here, and neither Muon3D nor Bluetooth
  // carried it. A refusal carries no Muon3D session, so it says nothing of this person.
  // A name that answered with an error leaves the address to try, as before.
  // By what the name did, not by who is blamed for it: offline, or a name only slow so far, has the address too.
  if (done.why === 'unreachable' || done.why === 'late' || done.why === 'answered' || done.why === 'slow') {
    // A secure name that answered meanwhile is taken instead.
    let answered = false
    slow?.probe.then(reach => { answered = reach === 'reached' }, () => {})
    const direct = await connectByAddress({ addrs: besideAddrs(o.printerId), label: o.label, printerId: o.printerId, isCurrent: () => isCurrent() && !answered })
      .catch((error: unknown) => {
        if (permissionRefused(error)) return { ok: false, why: 'failed' } as const
        throw error
      })
    if (direct.ok) {
      chooseRouteMode(o.printerId, 'auto')
      clearRelayChoice(o.printerId)
      return { opened: true, line: null, ask: false }
    }
    if (direct.why === 'unencrypted') return { opened: false, line: null, ask: false, page: true }
    if (direct.why === 'stale' && !(answered && isCurrent())) return { opened: false, line: null, ask: false }
    if (direct.why === 'blocked') {
      blocked = true
      why = 'blocked'
    }
  }
  // Nothing else carried it: the name gets the rest of its time.
  if (slow) {
    o.onWaiting?.(stillTryingLine(o.label))
    const late = await secure(slow.probe)
    if (late.ok) return opened()
    if (late.why === 'stale') return { opened: false, line: null, ask: false }
    if (why !== 'blocked') why = localFailure(o.printerId, late.why)
  }
  if (why === 'weak') return { opened: false, line: `${weakLine(o.label)} ${otherWaysLine(cloudState.printers.some(p => p.id === o.printerId))}`, ask: false, again: true }
  if (why === 'rebinding' && noWayHere(o.printerId)) return { opened: false, line: noWayHereLine(o.label), ask: true }
  if (slow && why === 'rebinding') return { opened: false, line: `${REBINDING_LINE} ${REBINDING_FIX}`, ask: true }
  if (why === 'elsewhere') return { opened: false, line: NOT_ON_YOUR_NETWORK, ask: false }
  return { opened: false, line: reason() ?? `${cantReachLine(o.label)} ${otherWaysLine(cloudState.printers.some(p => p.id === o.printerId))}`, ask: true }
}

export { moveSavedTo, MUON_LOCAL_URL, MUON_LOCAL_QUESTION, openMuonLocal, setLeave }
