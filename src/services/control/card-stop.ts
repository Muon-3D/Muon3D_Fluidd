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
import { openPrinter, sendStop, stopName, type StopTarget } from './emergency-stop'

type Store = Parameters<typeof openPrinter>[0]

function addressOf (e: DirectoryEntry): string {
  const secure = secureNameOf(e.cloud) ?? secureNameOf({ secure_name: e.beside?.secureName })
  // The https page can only reach a printer's secure name.
  if (secure && window.location.protocol === 'https:') return `https://${secure}`
  const host = e.lan?.host ?? e.host
  if (host) return host.includes('://') ? host : plainUrl(host)
  return e.saved.map(s => s.apiUrl).find(url => !!url && !isManagedApiUrl(url)) ?? ''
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
  const apiUrl = addressOf(e)
  // The printer Control is connected to keeps its open socket, the quickest way there is. By id, or without one by
  // the very address that is open: never by name.
  const open = openPrinter(store)
  if (open && (id && open.id ? open.id.toLowerCase() === id.toLowerCase() : !id && e.active === 'local' && open.apiUrl === apiUrl)) return withAddress(open)
  // `moved`: a printer at a plain address must say it is this one before the stop goes there (KAN-9809). A secure
  // name, or the address that served this page, is its own proof.
  return withAddress({ id, apiUrl, name: stopName(name), store: null, ...(id && apiUrl && !provesItself(apiUrl) ? { moved: true } : {}) })
}

/** The cards whose last press did not stop their printer, by the printer. A card may be redrawn elsewhere meanwhile. */
export const cardStopState = Vue.observable({ failed: {} as Record<string, boolean> })
const presses: Record<string, number> = {}

export function cardStopKey (e: DirectoryEntry): string {
  return (idOf(e) ?? e.key).toLowerCase()
}

/** A press on a card. The notice follows only the last press, so each card keeps its own outcome. */
export async function pressCardStop (e: DirectoryEntry, name: string, store: Store): Promise<void> {
  const key = cardStopKey(e)
  const press = presses[key] = (presses[key] ?? 0) + 1
  Vue.set(cardStopState.failed, key, false)
  const outcome = await sendStop(cardStopTarget(e, name, store))
  if (presses[key] === press) Vue.set(cardStopState.failed, key, outcome === 'failed')
}
