import { cloudState } from '@/services/muon-cloud/state'
import { localSession } from '@/services/muon-cloud/local-session'
import { isManagedApiUrl, isWebTransportApiUrl } from '@/services/muon-cloud/origin'

/**
 * Which printer the page is connected to, told by the connection itself, not by the page's address, which can name
 * another printer (or none, on Printers) while a connection opens. A plain address is its own answer. Muon3D and
 * Bluetooth share one placeholder address, and so does WebTransport: there the printer's id tells them apart. The id is
 * not used for a plain address: a reconnect can fill it in later, and the printer would then look like another one.
 */
export function openConnectionKey (apiUrl: unknown): string {
  const url = String(apiUrl ?? '').replace(/\/+$/, '').toLowerCase()
  if (isManagedApiUrl(url)) return `${url}|${cloudState.activePrinterId ?? ''}`
  if (isWebTransportApiUrl(url)) return `${url}|${localSession.instance?.endpointId?.toLowerCase() ?? ''}`
  return url
}

interface Http {
  get: (url: string, config?: any) => Promise<any>
  post: (url: string, body?: unknown, config?: any) => Promise<any>
}

/** A call for a printer that is no longer the one connected. It was not sent. */
export class OtherPrinterError extends Error {}

/**
 * KAN-13153: the page's one HTTP client follows whichever printer is connected, while the update watch, and an install
 * queued for after the print, belong to one printer. `isOpen` says whether that printer is still the connected one: it
 * is asked again for every call, and when it isn't, nothing is sent.
 */
export function onlyWhileOpen (http: () => Http, isOpen: () => boolean) {
  const checked = <T>(send: () => Promise<T>): Promise<T> => isOpen() ? send() : Promise.reject(new OtherPrinterError('Another printer is connected'))
  return {
    get: (url: string, config?: any) => checked(() => http().get(url, config)),
    post: (url: string, body?: unknown, config?: any) => checked(() => http().post(url, body, config))
  }
}
