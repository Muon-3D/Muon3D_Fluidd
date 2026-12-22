import { cloudPrinterConnection, cloudState } from '@/services/muon-cloud/state'
import { NoRouteError, isHostedControl, printerIdForEndpoint, type PrinterFetch } from './index'

/**
 * The line to printer `p`: Control's existing connection client, not a new
 * transport.
 *
 *  - Served by the printer (first-run set-up on its hotspot, or its own
 *    address): the printer is the origin, so its own routes, as /setup does.
 *    No sign-in is needed; the printer decides who may type.
 *  - Hosted (control.muon3d.com): the encrypted Iroh session the console's
 *    grant opens (`cloudPrinterConnection`, the one every printer page uses).
 *    There is no plain-HTTP fallback here.
 */
export async function connectPrinter (p: string, location: Pick<Location, 'hostname'> = window.location): Promise<PrinterFetch> {
  if (!isHostedControl(location.hostname)) return (path, init) => window.fetch(path, init)
  if (!cloudState.account) throw new NoRouteError('signed_out')
  // The printer the QR names, among this account's own: matched by endpoint id, never by guessing.
  const id = printerIdForEndpoint(cloudState.printers, p)
  // The list never loaded: that is "can't reach", not "not yours".
  if (!id && cloudState.printersAsOf === 0) throw new NoRouteError('unreachable')
  if (!id) throw new NoRouteError('not_in_list')
  const transport = await cloudPrinterConnection(id)
  return (path, init) => transport.fetch(path, init)
}

/** Resolves once the signed-in account (and so the route to the printer) has been restored, or failed to. */
export function cloudRestored (): Promise<void> {
  return new Promise(resolve => {
    if (cloudState.ready) return resolve()
    const timer = setInterval(() => {
      if (cloudState.ready) { clearInterval(timer); resolve() }
    }, 100)
  })
}
