import { createPasskey, deviceLabel } from '@/services/account/webauthn'
import { accountsApi } from '../../services/account-api'
import type { AccountPageState } from './page-state'

export function enrollPasskey (page: AccountPageState) {
  // A password-only session can get a reauth challenge at submission.
  // Retry that submission with the same registration, never create two keys.
  let registration: { ceremony: string, credential: unknown } | undefined
  return page.withReauth(async body => {
    if (!registration) {
      const options = await accountsApi.passkeyCreateOptions()
      const credential = await createPasskey(options.options.publicKey)
      registration = { ceremony: options.ceremony_id, credential }
    }
    return accountsApi.passkeyCreate(registration.ceremony, registration.credential, deviceLabel(), body)
  }, 'Confirm it’s you to add a passkey.')
}
