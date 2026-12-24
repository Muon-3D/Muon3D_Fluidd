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
import { mdnsHostFromName } from './ways-in'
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

/** Call it straight from the press: the browser opens its list for that alone, so nothing is waited for before it. */
export async function connectByBluetooth (want: WantedPrinter): Promise<BluetoothOutcome> {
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
  // Something else was opened while the list stood open.
  if (before !== currentOpenGeneration()) return end('stale')
  const id = picked.endpointId
  if (openAlready(id)) return end('stale')
  bluetoothWay.phase = 'connecting'
  const was = routeMode(id)
  // The network's ways stop here: this is the person's choice.
  const generation = noteOpenStarted()
  beginOpen()
  try {
    chooseRouteMode(id, 'ble')
    if (!cloudState.printers.some(p => p.id === id)) rememberBluetoothOnly(id, modelOnlyName(picked.display) ? want.name : picked.display)
    retryBluetooth(id)
    useBluetoothFor(id, picked.device)
    await releaseBluetoothLink(id)
    reconnectBluetooth(id)
    dropCloudConnection(id)
    await activateCloudPrinter(id)
    return end('opened')
  } catch (error) {
    if (generation !== currentOpenGeneration()) return end('stale')
    // The printer wants its code: the pairing dialog takes it from here, and Bluetooth stays the way.
    if (activationState.pairing === id) {
      startPairing(id).catch(() => {})
      return end('pairing')
    }
    // Not held: the page goes on offering every way there is.
    stopUsingBluetoothFor(id)
    chooseRouteMode(id, was)
    const said = activationState.error ?? (error as Error)?.message ?? "Couldn't connect over Bluetooth."
    activationState.error = null
    return end('failed', said)
  } finally {
    endOpen()
  }
}
