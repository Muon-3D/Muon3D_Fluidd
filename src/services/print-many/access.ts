/**
 * Access gate for sending a print to a printer.
 *
 * Printers are open by default: an open printer, a local/LAN printer, or a
 * cloud printer owned by or shared as operator to this account needs no code,
 * prompt or grant. Only an account share with the explicit `viewer` role is
 * refused before anything is uploaded.
 */
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

export const VIEW_ONLY_REASON = 'View only: ask the owner for print access'

export interface PrintAccess {
  ok: boolean;
  reason: string | null;
}

/**
 * Whether this account/browser may print on `entry`.
 *
 * - Cloud `viewer` share -> `{ ok: false, reason: 'View only: ask the owner for print access' }`.
 * - Open printers, local/LAN/Bluetooth printers, owners and operators -> `{ ok: true, reason: null }`.
 */
export function printAccess (entry: Pick<DirectoryEntry, 'cloud'>): PrintAccess {
  if (entry.cloud?.role === 'viewer') {
    return { ok: false, reason: VIEW_ONLY_REASON }
  }
  return { ok: true, reason: null }
}
