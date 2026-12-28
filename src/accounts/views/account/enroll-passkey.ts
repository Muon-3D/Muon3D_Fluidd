import { createPasskey, deviceLabel } from '@/services/account/webauthn'
import { apiFetch, ApiProblem, clearGeneration } from '../../services/api'
import { accountsApi, confirmationHeaders, isUnauthorized, type ReauthBody } from '../../services/account-api'
import { endPasskeySession } from '../../services/passkey'
import type { SignInSession } from '../../services/session'
import { showToast } from '../../ui/toast'
import { hasStaffRole, type AccountPageState } from './page-state'

type Confirmation = SignInSession & { account: { id: string } }

// There is no password counterpart of /me/reauth/passkey. Use the console's
// ten-minute sign-in page session in memory only, without a refresh or handoff.
async function confirm (email: string, { password, code }: ReauthBody) {
  try {
    return await apiFetch<Confirmation>('/v1/auth/sign-in', {
      method: 'POST', headers: await confirmationHeaders(), body: { email, password, device: 'Muon3D sign-in', refresh: false }
    })
  } catch (err) {
    if (!(err instanceof ApiProblem) || err.status !== 403 || !err.ext.mfa_required ||
      typeof err.ext.mfa_token !== 'string' || !code) throw err
    return apiFetch<Confirmation>('/v1/auth/mfa', {
      method: 'POST', headers: await confirmationHeaders(), body: { mfa_token: err.ext.mfa_token, code }
    })
  }
}

function normaliseCode (code = '') {
  return code.replace(/[\s-]/g, '').toLowerCase()
}

export async function enrollPasskey (page: AccountPageState) {
  const me = page.me.value
  if (!me) return
  const generation = clearGeneration()
  const current = () => page.me.value?.account.id === me.account.id &&
    clearGeneration() === generation && !page.writesDisabled.value
  const firstStaffKey = hasStaffRole(me) && !me.sign_in?.passkeys
  const expired = Symbol('expired confirmation')

  const register = async (body: ReauthBody) => {
    if (!current()) return
    const session = body.password ? await confirm(me.account.email, body) : null
    try {
      if (session && (!session.token || !me.account.id || session.account?.id !== me.account.id)) {
        throw new ApiProblem({ status: 403, title: '', detail: '', code: 'account_changed', ext: {}, request_id: null, retryAfterS: null })
      }
      if (!current()) return
      const finish = async (proof: ReauthBody) => {
        if (!current()) return
        try {
          const options = await accountsApi.passkeyCreateOptions(session?.token)
          if (!current()) return
          if (firstStaffKey && body.code && normaliseCode(proof.code) === normaliseCode(body.code)) {
            showToast({ kind: 'error', text: 'That code was just used. Try again with a new authenticator code or an unused recovery code.' })
            return
          }
          const credential = await createPasskey(options.options.publicKey)
          if (!current()) return
          return await accountsApi.passkeyCreate(options.ceremony_id, credential, deviceLabel(), proof, session?.token)
        } catch (err) {
          // The code dialog treats a 401 as account sign-out. This bearer
          // belongs only to the ten-minute confirmation.
          if (firstStaffKey && session && isUnauthorized(err)) return expired
          throw err
        }
      }

      // Staff without an existing passkey need a distinct, unspent code on
      // the write itself, even on a freshly confirmed session.
      return await (firstStaffKey
        ? page.withReauth(finish, 'To save your first staff passkey, wait for a new authenticator code or use an unused recovery code. Your device will ask you to create the passkey next.', 'code')
        : finish({}))
    } finally {
      if (session?.token) await endPasskeySession(session, session.account?.id).catch(() => { /* Expires in ten minutes. */ })
    }
  }

  const result = await page.withReauth(register, 'Confirm it’s you before your device creates a passkey.', 'enroll')
  if (result !== expired) return result
  if (!current()) return

  // The challenge expires sooner than the bearer. Start over once, with
  // fresh input and a new device ceremony, after releasing the old session.
  const retry = await page.withReauth(register, 'Confirmation expired. Confirm again to create your passkey.', 'enroll')
  if (retry !== expired) return retry
  if (current()) showToast({ kind: 'error', text: 'Confirmation expired. Try adding the passkey again.' })
}
