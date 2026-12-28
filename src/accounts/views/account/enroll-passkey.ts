import { createPasskey, deviceLabel } from '@/services/account/webauthn'
import { apiFetch, ApiProblem, clearGeneration } from '../../services/api'
import { accountsApi, type ReauthBody } from '../../services/account-api'
import { endPasskeySession } from '../../services/passkey'
import type { SignInSession } from '../../services/session'
import { hasStaffRole, type AccountPageState } from './page-state'

type Confirmation = SignInSession & { account: { id: string } }

// There is no password counterpart of /me/reauth/passkey. Use the console's
// ten-minute sign-in page session in memory only, without a refresh or handoff.
async function confirm (email: string, { password, code }: ReauthBody) {
  try {
    return await apiFetch<Confirmation>('/v1/auth/sign-in', {
      method: 'POST', body: { email, password, device: 'Muon3D sign-in', refresh: false }
    })
  } catch (err) {
    if (!(err instanceof ApiProblem) || err.status !== 403 || !err.ext.mfa_required ||
      typeof err.ext.mfa_token !== 'string' || !code) throw err
    return apiFetch<Confirmation>('/v1/auth/mfa', {
      method: 'POST', body: { mfa_token: err.ext.mfa_token, code }
    })
  }
}

export function enrollPasskey (page: AccountPageState) {
  const me = page.me.value
  if (!me) return
  const generation = clearGeneration()
  const current = () => page.me.value?.account.id === me.account.id &&
    clearGeneration() === generation && !page.writesDisabled.value
  const firstStaffKey = hasStaffRole(me) && !me.sign_in?.passkeys
  return page.withReauth(async body => {
    if (!current()) return
    const session = body.password ? await confirm(me.account.email, body) : null
    try {
      if (session && (!session.token || !me.account.id || session.account?.id !== me.account.id)) {
        throw new ApiProblem({ status: 403, title: '', detail: '', code: 'account_changed', ext: {}, request_id: null, retryAfterS: null })
      }
      if (!current()) return
      const options = await accountsApi.passkeyCreateOptions(session?.token)
      if (!current()) return
      const credential = await createPasskey(options.options.publicKey)
      if (!current()) return
      const finish = (proof: ReauthBody) => current()
        ? accountsApi.passkeyCreate(options.ceremony_id, credential, deviceLabel(), proof, session?.token)
        : Promise.resolve(undefined)

      // Staff without an existing passkey need a distinct, unspent code on
      // the write itself, even on a freshly confirmed session.
      return await (firstStaffKey
        ? page.withReauth(finish, 'To save your first staff passkey, wait for a new code or use an unused recovery code.', 'code')
        : finish({}))
    } finally {
      if (session?.token) await endPasskeySession(session).catch(() => { /* Expires in ten minutes. */ })
    }
  }, 'Confirm it’s you before your device creates a passkey.', 'enroll')
}
