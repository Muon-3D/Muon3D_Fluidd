import { providerIds, providerNames } from './providers'

export type Notice = { text: string, variant: 'danger' | 'warning' | 'info' }

const doneTexts = {
  password: 'Password changed. Sign in with your new password.',
  two_step_on: 'Two-step verification is on. Sign in again with a code from your app.',
  two_step_off: 'Two-step verification is off. Sign in again.',
  recovery_codes: 'Your new recovery codes are ready to use. Sign in again.',
  passkey_removed: 'Passkey removed. Sign in again.',
  provider_unlinked: 'Sign-in unlinked. Sign in again.',
  deletion: 'Your account will be deleted in 14 days. Sign in before then to keep it.'
} as const

export type DoneKind = keyof typeof doneTexts

/** The `?done=` copy on /signin: what the person just changed, when the change signed them out. */
export function doneNotice (done: unknown): Notice | null {
  return typeof done === 'string' && Object.prototype.hasOwnProperty.call(doneTexts, done)
    ? { text: doneTexts[done as DoneKind], variant: 'info' }
    : null
}

/** The `?error=` copy shared by /signin and /signup (SPEC 7.1, 4.2). */
export function queryNotice (error: unknown, providerId: unknown): Notice | null {
  const provider = providerIds.find(id => id === providerId)
  const name = provider ? providerNames[provider] : 'provider'
  switch (error) {
    case 'handoff_expired':
      return { text: 'That sign-in took too long. Sign in again.', variant: 'danger' }
    case 'link_required':
      return { text: `There's already a MUON3D account with that email. Sign in to it, then link ${name} from Account › Sign-in & security.`, variant: 'danger' }
    case 'provider_failed':
      return { text: `${provider ? name : 'Provider'} sign-in didn't work. Try again, or use another way.`, variant: 'danger' }
    case 'provider_email_unverified':
      // TODO(E02-T21): Restore the emailed-link continuation from SPEC 8.13 when it ships.
      return { text: `Your ${name} account hasn't confirmed this email. Continue with your email instead.`, variant: 'danger' }
    case 'two_step_timeout':
      return { text: 'That took too long. Sign in again.', variant: 'warning' }
    case 'two_step_tries':
      return { text: 'Too many wrong codes. Sign in again.', variant: 'warning' }
    default:
      return null
  }
}
