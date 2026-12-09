import { providerIds, providerNames } from './providers'

export type Notice = { text: string, variant: 'danger' | 'warning' | 'info' }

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
