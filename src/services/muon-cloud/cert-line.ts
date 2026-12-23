import type { CloudPrinter } from './api'
import { consolePresence } from './presence'

export const CERT_EXPIRED_LINE = 'Secure local connections are off: this printer\'s certificate has expired. Connect the printer to the internet to renew it.'
export const CERT_NONE_LINE = 'Secure local connections are off until this printer has been online once.'

/**
 * The one quiet line for a printer whose certificate expired, or never existed, while it is offline to the
 * cloud (KAN-12663). Nothing for an older console or a shared printer (no `cert`), or a certificate that is
 * valid, due or being waited for, or while the printer is online (it renews itself).
 */
export function certLine (printer: Pick<CloudPrinter, 'online' | 'last_seen' | 'cert'> | undefined | null, now = Date.now()): string | null {
  if (!printer) return null
  const state = printer.cert?.state
  if (state !== 'expired' && state !== 'none') return null
  if (consolePresence(printer, now) !== 'offline') return null
  // "none" also covers a printer that has been online and never asked (older software): nothing is said of those.
  if (state === 'none' && printer.last_seen > 0) return null
  return state === 'expired' ? CERT_EXPIRED_LINE : CERT_NONE_LINE
}
