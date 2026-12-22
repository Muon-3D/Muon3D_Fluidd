/**
 * The emergency stop of one printer on the printers page (KAN-12733): which printer a card's press is for.
 *
 * It only names the target; `sendStop` does the rest, over every way there is. No role, route or setting is looked
 * at: the printer decides (KAN-12440).
 */
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { isManagedApiUrl } from '@/services/muon-cloud/origin'
import { secureNameOf } from '@/services/secure-origin/hosted'
import { openPrinter, stopName, type StopTarget } from './emergency-stop'

type Store = Parameters<typeof openPrinter>[0]

function addressOf (e: DirectoryEntry): string {
  const secure = secureNameOf(e.cloud) ?? secureNameOf({ secure_name: e.beside?.secureName })
  // The https page can only reach a printer's secure name.
  if (secure && window.location.protocol === 'https:') return `https://${secure}`
  const host = e.lan?.host ?? e.host
  if (host) return host.includes('://') ? host : `http://${host}`
  return e.saved.map(s => s.apiUrl).find(url => !!url && !isManagedApiUrl(url)) ?? ''
}

export function cardStopTarget (e: DirectoryEntry, name: string, store: Store): StopTarget {
  const id = e.endpointId ?? e.cloud?.id ?? e.beside?.printerId ?? e.lan?.endpointId ?? e.nearby?.endpointId ?? null
  const apiUrl = addressOf(e)
  // The printer Control is connected to keeps its open socket, the quickest way there is. By id, or without one by
  // the very address that is open: never by name.
  const open = openPrinter(store)
  if (open && (id && open.id ? open.id.toLowerCase() === id.toLowerCase() : !id && e.active === 'local' && open.apiUrl === apiUrl)) return open
  // `moved`: with an id, a printer at an address must say it is this one before the stop goes there (KAN-9809).
  return { id, apiUrl, name: stopName(name), store: null, ...(id && apiUrl ? { moved: true } : {}) }
}
