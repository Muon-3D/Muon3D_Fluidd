import { createPasskey, deviceLabel } from '@/services/account/webauthn'
import { apiFetch, ApiProblem, clearGeneration } from '../../services/api'
import { accountsApi, confirmationHeaders, isUnauthorized, redirectToSignIn, type ReauthBody } from '../../services/account-api'
import { rememberPasskey } from '../../services/passkey-hint'
import { endPasskeySession } from '../../services/passkey'
import type { SignInSession } from '../../services/session'
import { showToast } from '../../ui/toast'
import { accountChanged, ceremonyOpen, enrollmentReason, hasStaffRole, possibleProofs } from '../../services/confirmation'
import { words } from '../../services/words'
import type { AccountPageState } from './page-state'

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

function stopSetup (text = 'Couldn’t confirm it’s you. Please try again.') {
  showToast({ kind: 'error', text })
}

function requestedSteps (needs: unknown): string[] {
  if (needs == null) return []
  if (typeof needs === 'string') return [needs]
  if (Array.isArray(needs)) return needs
  if (typeof needs === 'object' && Object.values(needs).every(flag => typeof flag === 'boolean')) {
    return Object.entries(needs).filter(([, flag]) => flag).map(([step]) => step)
  }
  return ['unknown']
}

async function requestedProof (page: AccountPageState, needs: string[], entered: ReauthBody) {
  if (needs.includes('custodian')) return stopSetup(words.adminHelp)
  if (needs.includes('sign_in')) {
    if (!redirectToSignIn()) stopSetup('Sign in again, then try adding a passkey.')
    return
  }
  const methods = page.me.value?.sign_in
  const ask = async (proof: ReauthBody) => proof
  if (needs.length === 1 && needs[0] === 'passkey' && methods?.passkeys) {
    return page.withReauth(ask, words.existingKey, 'passkey')
  }
  if (needs.some(item => item !== 'code' && item !== 'password')) return stopSetup()
  const code = needs.includes('code')
  if (needs.includes('password')) {
    if (!methods?.password) return stopSetup()
    return page.withReauth(ask, words.addReason, code ? 'password-code' : 'password-only')
  }
  if (entered.code) return { code: entered.code }
  return page.withReauth(ask, words.firstCode, 'code')
}

// The ceremony, and beside it, where this session needs a proof for adding,
// the ways the server takes. Asking takes and spends no proof.
async function start () {
  const asked = Date.now()
  try {
    return { asked, answer: await accountsApi.passkeyCreateOptions() }
  } catch { /* The steps below ask again, and report what goes wrong. */ }
}

export async function enrollPasskey (page: AccountPageState) {
  const me = page.me.value
  if (!me) return
  const generation = clearGeneration()
  const current = () => page.me.value?.account.id === me.account.id &&
    clearGeneration() === generation && !page.writesDisabled.value
  const firstStaffKey = hasStaffRole(me) && !me.sign_in?.passkeys
  const expired = Symbol('expired confirmation')

  let first = await start()
  if (!current()) return
  const listed = first && possibleProofs(first.answer) ? first.answer : undefined
  // A passkey is on the device before it is saved: never start over after that.
  let created = false

  const register = async (body: ReauthBody) => {
    if (!current()) return
    // A listed proof goes with the write itself, which is where it is judged.
    const session = body.password && !listed ? await confirm(me.account.email, body) : null
    try {
      if (session && (!session.token || !me.account.id || session.account?.id !== me.account.id)) {
        throw new ApiProblem({ status: 403, title: '', detail: '', code: 'account_changed', ext: {}, request_id: null, retryAfterS: null })
      }
      if (!current()) return
      const finish = async (proof: ReauthBody) => {
        if (!current()) return
        try {
          // The first ceremony serves once, unless it is old or asks for steps.
          // A confirmation session that has waited is checked before a key is made.
          const ready = first && !(session && firstStaffKey) && !requestedSteps(first.answer.needs).length &&
            ceremonyOpen(first.answer.options.publicKey, first.asked)
            ? first.answer
            : undefined
          first = undefined
          let options = ready ?? await accountsApi.passkeyCreateOptions(session?.token)
          if (!current()) return
          const needs = requestedSteps(options.needs)
          if (needs.length) {
            const requested = await requestedProof(page, needs, proof)
            if (!requested || !current()) return
            proof = requested
          }
          if (firstStaffKey && session && body.code && normaliseCode(proof.code) === normaliseCode(body.code)) {
            return stopSetup('That code was just used. Try again with a new authenticator code or an unused recovery code.')
          }
          if (needs.length) {
            options = await accountsApi.passkeyCreateOptions(session?.token, needs.includes('passkey') ? undefined : proof)
            if (!current()) return
            if (requestedSteps(options.needs).length) return stopSetup()
          }
          const credential = await createPasskey(options.options.publicKey)
          created = true
          if (!current()) return
          const name = deviceLabel()
          const write = (answer?: ReauthBody, bearer?: string) =>
            accountsApi.passkeyCreate(options.ceremony_id, credential, name, me.account.id, answer, bearer)
          const save = (answer: ReauthBody) => write(answer, session?.token)
          try {
            return await save(proof)
          } catch (err) {
            // The server checks confirmation before consuming the ceremony.
            if (!(err instanceof ApiProblem) || err.status !== 403 || !current()) throw err
            const ways = possibleProofs(err.ext)
            if (err.ext.reauth_required !== true && !ways) throw err
            const methods = me.sign_in
            const ask = async (answer: ReauthBody) => answer
            if (ways) {
              const answer = await page.withReauth(ask, words.addReason, 'enroll', err.ext)
              if (!answer || !current()) return
              if (!answer.password) return await write(answer)
              try {
                return await save(answer)
              } catch (again) {
                // Here a recovery code does not count: do not suggest one.
                if (again instanceof ApiProblem && again.status === 403 && !ways.includes('password_recovery_code') &&
                  /authenticator|current code/i.test(again.detail)) return stopSetup(words.newAppCode)
                throw again
              }
            }
            if (!methods?.password && !methods?.passkeys && (!firstStaffKey || /sign in again/i.test(err.detail))) {
              return stopSetup(words.signIn)
            }
            const retry = firstStaffKey
              ? await page.withReauth(ask, 'Enter a new authenticator code or an unused recovery code to finish saving this passkey.', 'code')
              : await page.withReauth(ask, enrollmentReason(me), 'enroll', err.ext)
            if (!retry || !current()) return
            // Passkey confirmation updates the page session itself.
            if (!firstStaffKey && !retry.password) return await write()
            return await save(retry)
          }
        } catch (err) {
          // The code dialog treats a 401 as account sign-out. This bearer
          // belongs only to the ten-minute confirmation.
          if (session && isUnauthorized(err)) return expired
          if (accountChanged(err)) return stopSetup(words.accountChanged)
          throw err
        }
      }

      // Staff without an existing passkey need a distinct, unspent code on
      // the write itself, even on a freshly confirmed session.
      const result = await (firstStaffKey && !!session
        ? page.withReauth(finish, 'To save your first staff passkey, wait for a new authenticator code or use an unused recovery code. Your device may then ask you to create the passkey.', 'code')
        : finish(firstStaffKey || listed ? body : {}))
      if (result && result !== expired && current()) rememberPasskey(me.account.id)
      return result
    } finally {
      if (session?.token) await endPasskeySession(session).catch(() => { /* Expires in ten minutes. */ })
    }
  }

  const result = await page.withReauth(register, enrollmentReason(me, listed), 'enroll', listed)
  if (result !== expired) return result
  if (!current()) return
  if (created) {
    showToast({ kind: 'error', text: 'Confirmation expired. Try adding the passkey again.' })
    return
  }

  // The challenge expires sooner than the bearer. Start over once, with
  // fresh input and a new device ceremony, after releasing the old session.
  const retry = await page.withReauth(register, 'Confirmation expired. Confirm again to create your passkey.', 'enroll')
  if (retry !== expired) return retry
  if (current()) showToast({ kind: 'error', text: 'Confirmation expired. Try adding the passkey again.' })
}
