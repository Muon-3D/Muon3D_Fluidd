/**
 * The emergency stop of one printer on the printers page (KAN-12733): which printer a card's press is for.
 *
 * It only names the target; `sendStop` does the rest, over every way there is. No role, route or setting is looked
 * at: the printer decides (KAN-12440).
 */
import Vue from 'vue'
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { plainUrl, provesItself } from '@/services/muon-cloud/ways-in'
import { secureNameOf } from '@/services/secure-origin/hosted'
import { markStopped, openPrinter, sendStop, stopMarks, stopName, type StopTarget } from './emergency-stop'

type Store = Parameters<typeof openPrinter>[0]

function addressOf (e: DirectoryEntry): string {
  const secure = secureNameOf(e.cloud) ?? secureNameOf({ secure_name: e.beside?.secureName })
  // The https page can only reach a printer's secure name.
  if (secure && window.location.protocol === 'https:') return `https://${secure}`
  const host = e.lan?.host ?? e.host
  if (host) return host.includes('://') ? host : plainUrl(host)
  return e.saved.map(s => s.apiUrl).find(url => !!url && !isManagedApiUrl(url)) ?? ''
}

/** A locked printer's address, from what only the stop may read (KAN-12749). Nothing shown reads this. */
function lockedAddressOf (e: DirectoryEntry): string {
  const at = e.beside?.stopAt
  const secure = secureNameOf({ secure_name: at?.secureName })
  if (secure && window.location.protocol === 'https:') return `https://${secure}`
  const host = e.stopOnly ?? at?.localAddrs[0]
  if (host) return host.includes('://') ? host : plainUrl(host)
  return secure ? `https://${secure}` : ''
}

function idOf (e: DirectoryEntry): string | null {
  return e.endpointId ?? e.cloud?.id ?? e.beside?.printerId ?? e.lan?.endpointId ?? e.nearby?.endpointId ?? null
}

/** Without an id a name may be any printer's: the notice says which address the stop went to. */
function withAddress (target: StopTarget): StopTarget {
  if (target.id || !target.apiUrl) return target
  return { ...target, name: `${target.name} (${target.apiUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '')})` }
}

export function cardStopTarget (e: DirectoryEntry, name: string, store: Store): StopTarget {
  const id = idOf(e)
  const apiUrl = addressOf(e) || lockedAddressOf(e)
  // The printer Control is connected to keeps its open socket, the quickest way there is. By id, or without one by
  // the very address that is open: never by name.
  const open = openPrinter(store)
  if (open && (id && open.id ? open.id.toLowerCase() === id.toLowerCase() : !id && e.active === 'local' && open.apiUrl === apiUrl)) return withAddress(open)
  // `moved`: a printer at a plain address must say it is this one before the stop goes there (KAN-9809). A secure
  // name, or the address that served this page, is its own proof.
  return withAddress({ id, apiUrl, name: stopName(name), store: null, ...(id && apiUrl && !provesItself(apiUrl) ? { moved: true } : {}) })
}

const presses: Record<string, number> = {}

export function cardStopKey (e: DirectoryEntry): string {
  return (idOf(e) ?? e.key).toLowerCase()
}

/** A press on a card. The notice follows only the last press, so each card keeps its own outcome (`stopMarks`). */
export async function pressCardStop (e: DirectoryEntry, name: string, store: Store): Promise<void> {
  const key = cardStopKey(e)
  const press = presses[key] = (presses[key] ?? 0) + 1
  Vue.delete(stopMarks.failed, key)
  Vue.delete(stopMarks.stopped, key)
  const target = cardStopTarget(e, name, store)
  const outcome = await sendStop(target)
  if (presses[key] !== press) return
  if (outcome === 'failed') Vue.set(stopMarks.failed, key, target)
  else markStopped(key)
}

export interface CardStop {
  uid: number
  entry: DirectoryEntry
  name: string
  printing: boolean
}

/** Every printer with a STOP on the page now: what the stop dock offers, and how two of one name are told apart. */
export const cardStops = Vue.observable({ list: [] as CardStop[] })

/** One per printer, whatever number of cards show it. */
export function listedStops (): CardStop[] {
  const one = new Map<string, CardStop>()
  for (const s of cardStops.list) {
    const key = cardStopKey(s.entry)
    if (!one.has(key) || s.printing) one.set(key, s)
  }
  return [...one.values()]
}

/**
 * The order the dock offers them in: those printing first. `held` is the order it already shows, which stays while it is
 * open (a STOP must not change places under a finger): later ones go after it.
 */
export function dockOrder (stops: CardStop[], held: string[]): string[] {
  const keys = [...stops].sort((a, b) => Number(b.printing) - Number(a.printing)).map(s => cardStopKey(s.entry))
  const kept = held.filter(k => keys.includes(k))
  return [...kept, ...keys.filter(k => !kept.includes(k))]
}

/** What tells this printer from another of the same name: its address, else its model, else the end of its id. '' when the name is enough. */
export function twinMark (e: DirectoryEntry, name: string): string {
  const key = cardStopKey(e)
  const twins = listedStops().filter(s => s.name === name && cardStopKey(s.entry) !== key)
  if (!twins.length) return ''
  const address = (x: DirectoryEntry) => addressOf(x).replace(/^https?:\/\//i, '').replace(/\/+$/, '')
  const model = (x: DirectoryEntry) => x.cloud?.model ?? ''
  for (const read of [address, model]) {
    const mine = read(e)
    if (mine && twins.every(s => read(s.entry) !== mine)) return mine
  }
  return `ID ending ${key.slice(-4)}`
}
