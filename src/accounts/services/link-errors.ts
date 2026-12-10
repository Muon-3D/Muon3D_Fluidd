/**
 * What the Security page says when the console refuses or returns an error on linking, unlinking or removing a way in
 * (E04 §1.4, §9.8; `oauth_flow.rs` for the return codes).
 */
import { ApiProblem } from './api'
import { providerNames, type ProviderId } from './providers'

/** The console refuses to remove the last way in (409 `last_sign_in_method`); the page also greys the button first. */
export const ONLY_WAY_IN = 'It’s your only way in.'

export function isLastWayIn (err: unknown): boolean {
  return err instanceof ApiProblem && err.status === 409 && err.code === 'last_sign_in_method'
}

/**
 * What the provider-link return says (`/account/security?link_error=…`). `provider` is the id the person chose, from the
 * page's own memory or the console's `provider` parameter.
 */
export function linkErrorText (code: string, provider: string | null): string {
  const name = providerNames[provider as ProviderId] ?? null
  switch (code) {
    case 'identity_taken': return `That ${name ?? 'provider'} account already signs in to another Muon3D account.`
    case 'reauth_required': return 'Confirm it’s you, then link it again.'
    case 'email_unverified': return `Verify your email address first${name ? `, then link ${name}` : ''}.`
    default: return `We couldn’t link ${name ?? 'that account'}. Try again.`
  }
}
