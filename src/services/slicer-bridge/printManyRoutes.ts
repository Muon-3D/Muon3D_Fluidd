/**
 * Wires `src/services/print-many`'s `resolveRoute` dependencies to Fluidd's real
 * per-printer transports:
 * - Selected printer -> Fluidd's `$httpClient` (`createSelectedRoute`);
 * - Saved / LAN printers -> direct `fetch` (`createLanRoute`);
 * - Account printers -> shared `cloudPrinterConnection(id)` (`createCloudRoute`, never closed);
 * - Bluetooth printers -> `bluetoothRouteFor` on the tab's Iroh endpoint (`createBluetoothRoute`),
 *   reusing the open link/session per printer so retries never leak WASM handles.
 *
 * Explicit route choices (`routeMode`, `wantsBluetoothFor`) are held without fallback.
 */
import type { DirectoryEntry } from '@/services/muon-cloud/directory'
import { cloudPrinterConnection, cloudState } from '@/services/muon-cloud/state'
import { endpointForDial } from '@/services/muon-cloud/iroh'
import { relayUrlForBluetooth } from '@/services/muon-cloud/relay'
import { routeMode } from '@/services/muon-cloud/route-choice'
import { bluetoothRouteFor, useBluetoothFor, wantsBluetoothFor, type BleLinkHandle } from '@/services/muon-ble/link'
import {
  createBluetoothRoute,
  createCloudRoute,
  createLanRoute,
  createSelectedRoute,
  type BleFetchSession,
  type PrintRoute,
  type PrintRouteKind,
  type ResolveRouteDeps,
  type SendDeps
} from '@/services/print-many'
import type { HttpClient } from './adapter'

export interface PrintManyRouteOptions {
  http: HttpClient;
  /** True when `$httpClient` is bound to a managed transport (Iroh/BLE) that doesn't report axios upload progress. */
  remote: () => boolean;
}

interface CachedBleSession {
  link: BleLinkHandle;
  session: BleFetchSession;
  close: () => void;
}

function chosenRouteFor (entry: DirectoryEntry): PrintRouteKind | null {
  const id = entry.cloud?.id ?? entry.endpointId
  if (!id) return null
  const mode = routeMode(id)
  if (mode === 'auto') return null
  if (mode === 'ble') return 'bluetooth'
  if (mode === 'cloud') return entry.active === 'cloud' ? null : 'cloud'
  if (mode === 'lan') return entry.active === 'local' ? null : 'lan'
  return null
}

/** Builds `SendDeps` wired to Fluidd's live transports for `sendMany` / `sendOne`. */
export function createPrintManySendDeps (options: PrintManyRouteOptions): SendDeps {
  const bleSessions = new Map<string, CachedBleSession>()

  const routeDeps: ResolveRouteDeps = {
    chosenRoute: chosenRouteFor,
    wantsBluetooth: (printerId: string) => wantsBluetoothFor(printerId),
    selectedRoute: () => createSelectedRoute(options.http, { reportsProgress: () => !options.remote() }),
    lanRoute: (apiUrl: string) => createLanRoute(apiUrl),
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
      if (!wantsBluetoothFor(printerId) && entry.nearby?.device) {
        useBluetoothFor(printerId, entry.nearby.device)
      }
      const endpoint = await endpointForDial(relayUrlForBluetooth(cloudState.config?.relay_url), printerId)
      const link = await bluetoothRouteFor(endpoint, printerId)
      if (!link) return null
      const printer = await endpoint.connect(printerId, 'bluetooth')
      const session: BleFetchSession = {
        isOpen: () => link.isOpen(),
        fetch: (method, path, headers, body) => printer.fetch(method, path, headers, body),
        fetchWithProgress: printer.fetchWithProgress
          ? (method, path, headers, body, progress) => printer.fetchWithProgress!(method, path, headers, body, progress)
          : undefined
      }
      const closeOnce = () => {
        if (bleSessions.get(id)?.link === link) bleSessions.delete(id)
        try { printer.close() } catch { /* already closed */ }
      }
      bleSessions.set(id, { link, session, close: closeOnce })
      link.closed.then(closeOnce, closeOnce)
      return createBluetoothRoute(session)
    }
  }
  return { routeDeps }
}
