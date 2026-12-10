/**
 * The one adapter the share sheet (storyboard 2.20) and its siblings use for
 * a printer's people (KAN-9365, KAN-9484). It wraps `accountApi` (the console,
 * muon-link-cloud crates/muon-console):
 *
 *   GET    /v1/printers/:id/shares          people with access
 *   POST   /v1/printers/:id/shares          {email, role, ends_at}: a role change is the same POST with a new role
 *   DELETE /v1/printers/:id/shares/:share   remove a person
 *   GET    /v1/printers/:id/invites         pending invites
 *   POST   /v1/printers/:id/invites         {email, role, ends_at}: invite; the same address again updates and re-mails it (Resend)
 *   DELETE /v1/printers/:id/invites/:invite cancel
 *   GET/POST/DELETE /v1/printers/:id/links[/:link]
 *
 * No data is made up. A route the console answers 404/405/501 for is reported
 * `unsupported`, and the sheet hides that row or action instead of showing
 * a broken one. Anything else is a plain sentence the sheet can show.
 */
import { accountApi, type InviteLink, type PrinterInvite, type PrinterShare } from '@/services/account/api'
import { AccountError } from '@/services/account/client'
import { shareRoleOf, type ShareLevel } from '@/services/people-access/model'

export type Result<T> =
  | { ok: true, value: T }
  | { ok: false, unsupported: boolean, message: string }

async function run<T> (call: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await call() }
  } catch (error) {
    const missing = error instanceof AccountError && error.missing
    return { ok: false, unsupported: missing, message: error instanceof Error && error.message ? error.message : 'The Muon3D service did not answer. Try again.' }
  }
}

export interface Sharing {
  shares: Result<PrinterShare[]>;
  invites: Result<PrinterInvite[]>;
  links: Result<InviteLink[]>;
}

/** Everything the sheet shows, each part on its own so one missing route hides only its row. */
export async function loadSharing (printerId: string): Promise<Sharing> {
  const [shares, invites, links] = await Promise.all([
    run(async () => (await accountApi.shares(printerId)).shares ?? []),
    run(async () => (await accountApi.invites(printerId)).invites ?? []),
    run(async () => (await accountApi.links(printerId)).links ?? [])
  ])
  return { shares, invites, links }
}

/** Only who a printer is shared with (the same GET as the sheet's, without its invites and links): the owner's card row. */
export const loadShares = (printerId: string): Promise<Result<PrinterShare[]>> =>
  run(async () => (await accountApi.shares(printerId)).shares ?? [])

const roleFor = (level: ShareLevel): Result<never> | string => {
  const role = shareRoleOf(level)
  return role ?? { ok: false, unsupported: true, message: 'This printer cannot be shared with that much access yet.' }
}

/** Invite by email. The console mails them; the same address again updates the invite and mails it again. */
export async function invite (printerId: string, email: string, level: ShareLevel, endsAt: number | null = null): Promise<Result<PrinterInvite>> {
  const role = roleFor(level)
  if (typeof role !== 'string') return role
  return run(async () => (await accountApi.sendInvite(printerId, email.trim(), role, endsAt)).invite)
}

/** Resend: the same POST with the same address, role and end. */
export const resendInvite = (printerId: string, invite: PrinterInvite): Promise<Result<PrinterInvite>> =>
  run(async () => (await accountApi.sendInvite(printerId, invite.email, invite.role, invite.ends_at)).invite)

export const cancelInvite = (printerId: string, inviteId: string): Promise<Result<void>> =>
  run(async () => { await accountApi.withdrawInvite(printerId, inviteId) })

/** Change a person's role: the share POST again with the new role (their end date is kept). */
export async function changeLevel (printerId: string, share: PrinterShare, level: ShareLevel): Promise<Result<PrinterShare>> {
  const role = roleFor(level)
  if (typeof role !== 'string') return role
  return run(async () => (await accountApi.share(printerId, share.email, role, share.ends_at)).share)
}

export const removePerson = (printerId: string, shareId: string): Promise<Result<void>> =>
  run(async () => { await accountApi.removeShare(printerId, shareId) })

/**
 * "Anyone with the link" on: one link, read-only, each person approved by the owner and not expiring until
 * the owner turns it off. The console's link options are richer; this is the sheet's default.
 */
export const LINK_DEFAULT = { lifetime: 'none', max_uses: null, role: 'viewer', approve_each: true } as const

export const linkOn = (printerId: string): Promise<Result<InviteLink>> =>
  run(async () => (await accountApi.createLink(printerId, { ...LINK_DEFAULT })).link)

/** Link off: every link of the printer is revoked, so none keeps working. */
export async function linkOff (printerId: string, links: InviteLink[]): Promise<Result<void>> {
  for (const link of links) {
    const done = await run(async () => { await accountApi.revokeLink(printerId, link.id) })
    if (!done.ok) return done
  }
  return { ok: true, value: undefined }
}
