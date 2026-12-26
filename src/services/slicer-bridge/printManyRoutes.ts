/**
 * Wires `src/services/print-many`'s `resolveRoute` dependencies to Fluidd's real
 * per-printer transports:
 * - Selected printer -> Fluidd's `$httpClient` (`createSelectedRoute`, guarded by live selection);
 * - Saved / LAN printers -> direct `fetch` (`createLanRoute`);
 * - Account printers -> shared `cloudPrinterConnection(id)` (`createCloudRoute`, never closed);
 * - Bluetooth printers -> `bluetoothRouteFor` (explicit) or `openBleLink` (auto-fallback, without
 *   recording a held Bluetooth preference) on the tab's shared `browserEndpoint`, reusing the open
 *   link/session per printer and closing cached handles on `dispose()`.
 *
 * Explicit route choices (`routeMode`, `wantsBluetoothFor`) are held without fallback.
 */
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { activationState } from '@/services/muon-cloud/activate'
import { isManagedApiUrl, isWebTransportApiUrl } from '@/services/muon-cloud/origin'
import { cloudPrinterConnection, cloudState } from '@/services/muon-cloud/state'
import { browserEndpoint } from '@/services/muon-cloud/iroh'
import { relayUrlForBluetooth } from '@/services/muon-cloud/relay'
import { routeMode } from '@/services/muon-cloud/route-choice'
import {
  bluetoothRouteFor,
  openBleLink,
  takesBleLinks,
  wantsBluetoothFor,
  type BleLinkHandle
} from '@/services/muon-ble/link'
import {
  createBluetoothRoute,
  createCloudRoute,
  createLanRoute,
  createSelectedRoute,
  RouteError,
  type BleFetchSession,
  type PrintRoute,
  type PrintRouteKind,
  type ResolveRouteDeps,
  type SendDeps
} from '@/services/print-many'
import type { HttpClient } from './adapter'
import { DIFFERENT_PRINTER_LINE, verifyLocalIdentity, wantedIds } from '@/services/muon-cloud/identity-check'

export interface PrintManyRouteOptions {
  http: HttpClient;
  /** True when `$httpClient` is bound to a managed transport (Iroh/BLE) that doesn't report axios upload progress. */
  remote: () => boolean;
  /** Fluidd's current local API URL (`$store.state.config.apiUrl`), checked when no cloud printer is active. */
  apiUrl?: () => string | null | undefined;
  /**
   * The EndpointId of the saved printer Fluidd is on, when known (KAN-9809). Two printers can share one address (two
   * laptop hotspots), so a printer whose own id differs is not the open one even at the open address.
   */
  endpointId?: () => string | null | undefined;
}

export interface PrintManySendDeps extends SendDeps {
  /** Closes all cached Bluetooth printer handles opened by this session. */
  dispose: () => void;
}

interface CachedBleSession {
  link: BleLinkHandle;
  session: BleFetchSession;
  close: () => void;
}

function normalizeApiUrl (url: string | null | undefined): string {
  return (url ?? '').trim().replace(/\/+$/, '').toLowerCase()
}

function isEntrySelected (
  entry: DirectoryEntry,
  isRemote: () => boolean,
  getApiUrl?: () => string | null | undefined,
  getEndpointId?: () => string | null | undefined
): boolean {
  if (activationState.switching !== null) return false
  const currentApi = normalizeApiUrl(getApiUrl?.())
  // Over WebTransport the open printer is known by its id alone (KAN-9628): its saved http:// entry is this one, and a
  // file for it goes through the session, never over plain http. Asked first: the page's client is bound to a
  // transport then too, which `isRemote` reads as Muon3D or Bluetooth.
  if (isWebTransportApiUrl(currentApi)) {
    const open = getEndpointId?.()?.toLowerCase() || null
    return !!open && (entry.cloud?.id ?? entry.endpointId ?? entry.nearby?.endpointId)?.toLowerCase() === open
  }
  if (isRemote()) {
    const activeCloud = cloudState.activePrinterId?.toLowerCase() ?? null
    if (!activeCloud) return false
    const entryId = (entry.cloud?.id ?? entry.endpointId ?? entry.nearby?.endpointId)?.toLowerCase() ?? null
    return entryId !== null && entryId === activeCloud
  }
  if (!currentApi || isManagedApiUrl(currentApi)) return false
  // Another printer at the open printer's address is not the open one: an upload to it would go to the open printer.
  const openId = getEndpointId?.()?.toLowerCase() || null
  const ownId = (entry.cloud?.id ?? entry.endpointId ?? entry.nearby?.endpointId)?.toLowerCase() ?? null
  if (openId && ownId && openId !== ownId) return false
  if (entry.saved.some(s => normalizeApiUrl(s.apiUrl) === currentApi)) return true
  if (entry.lan?.apiUrl && normalizeApiUrl(entry.lan.apiUrl) === currentApi) return true
  return false
}

/** Builds `SendDeps` wired to Fluidd's live transports for `sendMany` / `sendOne`. */
export function createPrintManySendDeps (options: PrintManyRouteOptions): PrintManySendDeps {
  const bleSessions = new Map<string, CachedBleSession>()

  const isSelected = (entry: DirectoryEntry): boolean => isEntrySelected(entry, options.remote, options.apiUrl, options.endpointId)

  // A printer open over WebTransport is on this network, whatever the client is bound to.
  const onLan = () => !options.remote() || isWebTransportApiUrl(normalizeApiUrl(options.apiUrl?.()))
  const away = () => options.remote() && !isWebTransportApiUrl(normalizeApiUrl(options.apiUrl?.()))

  const chosenRouteFor = (entry: DirectoryEntry): PrintRouteKind | null => {
    const id = entry.cloud?.id ?? entry.endpointId ?? entry.nearby?.endpointId
    if (!id) return null
    const mode = routeMode(id)
    if (mode === 'auto') return null
    if (mode === 'ble') {
      return isSelected(entry) && away() && entry.route === 'bluetooth' ? null : 'bluetooth'
    }
    if (mode === 'cloud') {
      return isSelected(entry) && away() && entry.route !== 'bluetooth' ? null : 'cloud'
    }
    if (mode === 'lan') {
      return isSelected(entry) && onLan() ? null : 'lan'
    }
    return null
  }

  const routeDeps: ResolveRouteDeps = {
    isSelected,
    chosenRoute: chosenRouteFor,
    wantsBluetooth: (printerId: string) => wantsBluetoothFor(printerId),
    selectedRoute: (entry: DirectoryEntry) => createSelectedRoute(options.http, {
      reportsProgress: () => !options.remote(),
      isSelected: () => isSelected(entry)
    }),
    // A saved address can now reach another printer (two laptop hotspots hand out the same 192.168.137.x): ask who
    // answers before a file goes there. Only a different printer stops it (KAN-9809); no answer sends as before.
    lanRoute: async (apiUrl: string, entry: DirectoryEntry) => {
      const want = wantedIds([entry.cloud?.id, entry.endpointId, entry.nearby?.endpointId])
      if (want.length && (await verifyLocalIdentity(apiUrl, want)).verdict === 'mismatch') {
        throw new RouteError('offline', DIFFERENT_PRINTER_LINE)
      }
      return createLanRoute(apiUrl)
    },
    cloudRoute: async (printerId: string): Promise<PrintRoute | null> => {
      const transport = await cloudPrinterConnection(printerId)
      return createCloudRoute(transport)
    },
    bluetoothRoute: async (printerId: string, entry: DirectoryEntry): Promise<PrintRoute | null> => {
      const id = printerId.toLowerCase()
      const cached = bleSessions.get(id)
      if (cached && cached.link.isOpen()) {
        return createBluetoothRoute(cached.session)
      }
      if (cached) {
        bleSessions.delete(id)
        try { cached.close() } catch { /* already closed */ }
      }
      const endpoint = await browserEndpoint(relayUrlForBluetooth(cloudState.config?.relay_url))
      let link: BleLinkHandle | null = null
      let ownsLink = false
      if (wantsBluetoothFor(printerId)) {
        link = await bluetoothRouteFor(endpoint, printerId)
      } else if (entry.nearby?.device && takesBleLinks(endpoint)) {
        link = await openBleLink(endpoint, entry.nearby.device)
        ownsLink = true
        if (link.printerId.toLowerCase() !== id) {
          await link.disconnect().catch(() => {})
          throw new RouteError('bluetooth-lost', 'The printer nearby is not the one asked for.')
        }
      }
      if (!link) return null
      let printer
      try {
        printer = await endpoint.connect(printerId, 'bluetooth')
      } catch (err) {
        if (ownsLink) await link.disconnect().catch(() => {})
        throw err
      }
      const activeLink = link
      const session: BleFetchSession = {
        isOpen: () => activeLink.isOpen(),
        fetch: (method, path, headers, body) => printer.fetch(method, path, headers, body),
        fetchWithProgress: printer.fetchWithProgress
          ? (method, path, headers, body, progress) => printer.fetchWithProgress!(method, path, headers, body, progress)
          : undefined
      }
      let closed = false
      const closeOnce = () => {
        if (closed) return
        closed = true
        if (bleSessions.get(id)?.link === activeLink) bleSessions.delete(id)
        try { printer.close() } catch { /* already closed */ }
        if (ownsLink) {
          activeLink.disconnect().catch(() => {})
        }
      }
      bleSessions.set(id, { link: activeLink, session, close: closeOnce })
      activeLink.closed.then(closeOnce, closeOnce)
      return createBluetoothRoute(session)
    }
  }

  const dispose = () => {
    for (const cached of [...bleSessions.values()]) {
      try { cached.close() } catch { /* already closed */ }
    }
    bleSessions.clear()
  }

  return { routeDeps, isOpenPrinter: isSelected, dispose }
}
