/**
 * What choosing Share on a printers-list card does (storyboard 2.7, KAN-9484),
 * decided without any UI so it can be tested on its own:
 *
 *  - signed out: the account-needed sheet; the choice is kept as an intent so
 *    that after sign-in the share drawer reopens on the same printer;
 *  - signed in and the printer is on the account: the share drawer, with
 *    `canManage` only for the account that linked it (a shared printer is read-only);
 *  - signed in and the printer is not on the account: a plain note, nothing opens.
 */
import type { DirectoryEntry } from '@/services/muon-cloud/directory'

export type ShareStep =
  | { kind: 'account-needed', printerKey: string, name: string }
  | { kind: 'sheet', printerId: string, name: string, canManage: boolean }
  | { kind: 'not-on-account', name: string }

export function shareStepFor (entry: DirectoryEntry, signedIn: boolean): ShareStep {
  if (!signedIn) return { kind: 'account-needed', printerKey: entry.key, name: entry.name }
  const cloud = entry.cloud
  if (!cloud) return { kind: 'not-on-account', name: entry.name }
  return { kind: 'sheet', printerId: cloud.id, name: cloud.name || entry.name, canManage: !cloud.shared && cloud.role !== 'viewer' }
}

/**
 * Finds the card an intent was made on. A printer chosen while signed out was a
 * saved one on this network; once signed in the same printer is usually an account
 * card too, so a card on the account (by key, then by name) wins over the old one.
 */
export function entryForIntent (entries: DirectoryEntry[], printerKey: string, name: string): DirectoryEntry | null {
  return entries.find(e => e.key === printerKey && !!e.cloud) ?? entries.find(e => e.name === name && !!e.cloud) ?? entries.find(e => e.key === printerKey) ?? null
}

export const signedInAsText = (account: { name?: string | null, email?: string | null }): string =>
  `Signed in as ${account.name || account.email || 'your account'}`

export const TOAST_MS = 1200
