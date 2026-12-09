/**
 * What choosing Share on a printers-list card does (storyboard 2.7, KAN-9484),
 * decided without any UI so it can be tested on its own:
 *
 *  - signed out: the account-needed sheet (nothing is kept across the sign-in);
 *  - signed in and the printer is on the account: the share drawer, with
 *    `canManage` only for the account that linked it (a shared printer is read-only);
 */
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

export type ShareStep =
  | { kind: 'account-needed', name: string }
  | { kind: 'sheet', printerId: string, name: string, canManage: boolean }

/** Null for a printer that is not on the account: the list offers no Share there (frame 2.7 shares the account's own printers). */
export function shareStepFor (entry: DirectoryEntry, signedIn: boolean): ShareStep | null {
  if (!signedIn) return { kind: 'account-needed', name: entry.name }
  const cloud = entry.cloud
  if (!cloud) return null
  return { kind: 'sheet', printerId: cloud.id, name: cloud.name || entry.name, canManage: !cloud.shared && cloud.role !== 'viewer' }
}

export const signedInAsText = (account: { name?: string | null, email?: string | null }): string =>
  `Signed in as ${account.name || account.email || 'your account'}`
