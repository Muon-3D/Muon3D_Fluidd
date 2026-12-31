/**
 * "Connect over Bluetooth" on a printer's own page (KAN-13413): the secure way that needs no network, offered where the
 * network has none, and where the printer was open over Bluetooth before the page was loaded again.
 *
 * One press opens the browser's own list. Only the printer the page is for is opened from it; another one is named, and
 * nothing of it is touched.
 */
import Vue from 'vue'
import store from '@/store'
import { activateCloudPrinter, activationState } from './activate'
import { beginOpen, chooseRouteMode, endOpen, routeMode } from './route-choice'
import { cloudState, dropCloudConnection, rememberBluetoothOnly } from './state'
import { localSession } from './local-session'
import { isManagedApiUrl } from './origin'
import { switchBusy } from './switch-busy'
import { mdnsHostFromName } from './ways-in'
import { stopRunning } from '@/services/control/stop-running'
import { STOP_STILL_SENT, stopsOver } from '@/services/control/after-stops'
import { currentOpenGeneration, noteOpenStarted } from '@/services/printer-pages/generation'
import { isPrinter, lookNearby, nearbyState, type NearbyPrinter } from '@/services/muon-ble/nearby'
import { reconnectBluetooth, releaseBluetoothLink, stopUsingBluetoothFor, useBluetoothFor } from '@/services/muon-ble/link'
import { retryBluetooth } from '@/services/muon-ble/retry'
import { startPairing } from '@/services/muon-ble/pairing'
import { shortName } from '@/services/muon-ble/webBluetooth'
import { modelOnlyName } from '@/util/printer-name'

/** The printer a page is for. With no id known (saved by its address alone) its whole name says which one it is. */
export interface WantedPrinter { id: string | null, name: string }

export const bluetoothWay = Vue.observable({
  /** The page's printer this is about, as `keyOf` writes it. */
  key: null as string | null,
  /** The browser's list is open, or the chosen printer is being opened. */
  phase: null as 'choosing' | 'connecting' | null,
  /** Why the last press did not open it. */
  said: null as string | null
})

export const keyOf = (want: WantedPrinter): string => (want.id ?? `name ${want.name}`).toLowerCase()

/** What the browser's list calls a printer, for a sentence: "Maple", or what the radio said where that is no name. */
const called = (p: NearbyPrinter): string => shortName(p.localName) ?? (p.display || p.localName || 'another printer')

function isTheOne (p: NearbyPrinter, want: WantedPrinter): boolean {
  if (want.id) return isPrinter(p, want.id)
  const host = mdnsHostFromName(want.name)
  return !!host && host === mdnsHostFromName(p.localName)
}

/** Whether the printer could be told from another in the browser's list at all. */
export const mayBeKnown = (want: WantedPrinter): boolean => !!want.id || !!mdnsHostFromName(want.name)

/** The page has opened it meanwhile by a secure way of the network: that one stays. */
function openAlready (id: string): boolean {
  const apiUrl: string = store.state.config.apiUrl ?? ''
  return !!apiUrl && !isManagedApiUrl(apiUrl) && !!store.state.socket?.open && localSession.instance?.endpointId?.toLowerCase() === id
}

export type BluetoothOutcome = 'opened' | 'pairing' | 'dismissed' | 'another' | 'failed' | 'stale'

let turn = 0

/** How long a printer that has answered waits for what is still running on the open one. */
const WAIT_FOR_WORK_MS = 60_000
const WORK_LOOK_MS = 250

/** The press that last took Bluetooth for a printer: an earlier one lets go of nothing that a later one uses. */
const heldBy = new Map<string, number>()

/**
 * Lets go of the radio for a printer that was not opened. An emergency stop to that printer may be going out over this
 * very link, and have no other way: then only once it has ended, which a press does within seconds (CANCEL_AFTER_MS).
 */
async function letGo (id: string, mine: number): Promise<void> {
  if (stopRunning()) {
    while (stopRunning()) await new Promise(resolve => setTimeout(resolve, WORK_LOOK_MS))
    // In use again: by a later press, or for the printer that is open by now or being opened.
    const inUse = [cloudState.activePrinterId, activationState.switching].some(other => other?.toLowerCase() === id.toLowerCase())
    if (inUse || heldBy.get(id) !== mine) return
  }
  heldBy.delete(id)
  stopUsingBluetoothFor(id)
}

/** Until nothing is on its way to the open printer; false when that took too long, or this open is no longer wanted. */
async function workIsOver (wanted: () => boolean, until: number): Promise<boolean> {
  while (switchBusy('press')) {
    if (!wanted() || Date.now() > until) return false
    await new Promise(resolve => setTimeout(resolve, WORK_LOOK_MS))
  }
  return wanted()
}

/**
 * Call it straight from the press: the browser opens its list for that alone, so nothing is waited for before it.
 * `here`: whether the person is still on the page the press was made on.
 */
export async function connectByBluetooth (want: WantedPrinter, here: () => boolean = () => true): Promise<BluetoothOutcome> {
  const picking = lookNearby()
  const mine = ++turn
  const key = keyOf(want)
  Object.assign(bluetoothWay, { key, phase: 'choosing', said: null })
  const end = (outcome: BluetoothOutcome, said: string | null = null): BluetoothOutcome => {
    if (mine !== turn) return 'stale'
    Object.assign(bluetoothWay, { phase: null, said })
    return outcome
  }
  const before = currentOpenGeneration()
  const picked = await picking
  if (mine !== turn) return 'stale'
  // Said here, on the page it is about.
  const unread = nearbyState.error
  nearbyState.error = null
  if (!picked) return unread ? end('failed', unread) : end('dismissed')
  const short = want.name.split(/\s*·\s*/)[0]
  if (!picked.endpointId || !isTheOne(picked, want)) {
    return end('another', `You chose ${called(picked)}, and this page is for ${short}. Nothing was opened. Choose ${short} in the list.`)
  }
  // Something else was opened, or the page was left, while the list stood open.
  if (before !== currentOpenGeneration() || !here()) return end('stale')
  const id = picked.endpointId
  if (openAlready(id)) return end('stale')
  bluetoothWay.phase = 'connecting'
  const was = routeMode(id)
  // The network's ways stop here: this is the person's choice.
  const generation = noteOpenStarted()
  // The radio can take most of a minute, and leaving for the list of printers, or going back to the one that is open,
  // starts no other open that would end this one. So it is asked at the last moment, before the open printer is let go
  // of: only for the page the press was made on, and never under a stop, an upload or a print start (KAN-13413).
  const wanted = () => generation === currentOpenGeneration() && here()
  let heldBack = false
  const mayTakeOver = () => {
    heldBack = wanted() && switchBusy('press')
    return wanted() && !heldBack
  }
  const until = Date.now() + WAIT_FOR_WORK_MS
  const heldBefore = heldBy.get(id)
  heldBy.set(id, mine)
  // Before anything of this printer's is taken down: a stop may be going out over the link it still has (KAN-13413).
  if (stopRunning() && !await stopsOver(wanted, until)) {
    // This press took nothing, so it lets go of nothing: the link there is may be the open printer's own.
    if (heldBy.get(id) === mine) {
      if (heldBefore === undefined) heldBy.delete(id)
      else heldBy.set(id, heldBefore)
    }
    return wanted() ? end('failed', STOP_STILL_SENT) : end('stale')
  }
  beginOpen()
  try {
    chooseRouteMode(id, 'ble')
    if (!cloudState.printers.some(p => p.id === id)) rememberBluetoothOnly(id, modelOnlyName(picked.display) ? want.name : picked.display)
    retryBluetooth(id)
    useBluetoothFor(id, picked.device)
    await releaseBluetoothLink(id)
    // Pressed while the link was being hung up.
    if (stopRunning() && !await stopsOver(wanted, until)) throw new Error(STOP_STILL_SENT)
    reconnectBluetooth(id)
    dropCloudConnection(id)
    for (;;) {
      heldBack = false
      try {
        await activateCloudPrinter(id, { answerFirst: true, mayTakeOver })
        return end('opened')
      } catch (error) {
        // It answered, and only the work on the open printer was in its way: once that is over it is opened after all.
        if (!heldBack || !await workIsOver(wanted, until)) throw error
      }
    }
  } catch (error) {
    if (generation !== currentOpenGeneration()) return end('stale')
    if (!here()) {
      // Left meanwhile: the printer that is open stays, and nothing holds the radio for this one.
      letGo(id, mine).catch(() => {})
      chooseRouteMode(id, was)
      return end('stale')
    }
    // The printer wants its code: the pairing dialog takes it from here, and Bluetooth stays the way.
    if (activationState.pairing === id) {
      startPairing(id).catch(() => {})
      return end('pairing')
    }
    // Not held: the page goes on offering every way there is.
    letGo(id, mine).catch(() => {})
    chooseRouteMode(id, was)
    const said = heldBack
      ? `Something is still being sent to the printer that is open. Connect to ${short} once that is done.`
      : activationState.error ?? (error as Error)?.message ?? "Couldn't connect over Bluetooth."
    activationState.error = null
    return end('failed', said)
  } finally {
    endOpen()
  }
}
