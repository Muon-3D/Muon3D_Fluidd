import { ApiProblem } from './api'
import type { AccountMe } from './account-me'
import { words } from './words'

export type ConfirmationMode = 'passkey' | 'password-only' | 'password-code' | 'enroll' | 'code' | 'password' | 'method' | 'normal'

export function hasStaffRole (me: AccountMe | null) {
  return Boolean(me?.staff_roles?.length || me?.staff_role || me?.account.staff_role)
}

// The ways the server can name for adding a passkey. The two e-mail ones are
// left out until this page has the call that sends the code, as is any name
// it does not know.
const proofNames = ['passkey', 'password_recovery_code', 'password_app_code', 'password', 'recent_sign_in'] as const
export type Proof = typeof proofNames[number]
export interface LaterProof { proof: Proof, from: Date }

function known (name: unknown): name is Proof {
  return (proofNames as readonly unknown[]).includes(name)
}

/**
 * `possible_proofs` of a refusal. Undefined when the server sends no list:
 * the page then behaves as before. The list only informs; the server judges
 * the proof again in the write.
 */
export function possibleProofs (answer?: Record<string, unknown>): Proof[] | undefined {
  const list = answer?.possible_proofs
  return Array.isArray(list) ? list.filter(known) : undefined
}

// Unix seconds, or a date written year first.
function date (from: unknown) {
  const time = typeof from === 'number'
    ? from * 1000
    : typeof from === 'string' && /^\d{4}-\d{2}-\d{2}(T|$)/.test(from) ? Date.parse(from) : NaN
  const value = new Date(time)
  return time > Date.now() && !Number.isNaN(value.getTime()) ? value : undefined
}

function laterProofs (answer: Record<string, unknown> | undefined, now: Proof[]): LaterProof[] {
  const list = answer?.proofs_later
  if (!Array.isArray(list)) return []
  return list.reduce<LaterProof[]>((out, entry) => {
    const proof: unknown = entry?.proof
    const from = date(entry?.from)
    if (known(proof) && from && !now.includes(proof) && !out.some(item => item.proof === proof)) out.push({ proof, from })
    return out
  }, [])
}

/**
 * What the dialog offers. `adding` says the change is adding a passkey, the
 * one change for which a server list is read.
 */
export function confirmationChoices (me: AccountMe | null, mode: ConfirmationMode, answer?: Record<string, unknown>, adding = mode === 'enroll') {
  const methods = me?.sign_in
  const staff = hasStaffRole(me)
  const base = { accountId: me?.account.id, staff }
  const listed = adding ? possibleProofs(answer) : undefined
  if (listed) {
    const recovery = listed.includes('password_recovery_code')
    const needsCode = recovery || listed.includes('password_app_code')
    return {
      ...base,
      needsCode,
      // A recovery code counts only where the server says so.
      allowRecovery: recovery,
      hasPassword: needsCode || listed.includes('password'),
      hasPasskey: listed.includes('passkey'),
      codeOnly: false,
      recentOnly: listed.includes('recent_sign_in'),
      later: laterProofs(answer, listed),
      listed: true
    }
  }
  const password = Boolean(methods?.password ?? me?.account.has_password)
  const passkeys = (methods?.passkeys ?? 0) > 0
  const strict = staff && mode === 'enroll'
  const codeOnly = mode === 'code' || (strict && !passkeys && !password && !!methods?.two_step)
  return {
    ...base,
    needsCode: mode === 'password-code' || (mode !== 'password-only' && Boolean(methods?.two_step)),
    allowRecovery: true,
    hasPassword: !codeOnly && mode !== 'passkey' && !(strict && passkeys) && password,
    hasPasskey: !['password', 'password-code', 'password-only', 'code'].includes(mode) && passkeys,
    codeOnly,
    recentOnly: mode === 'enroll' && !staff && !password && !passkeys,
    later: [] as LaterProof[],
    listed: false
  }
}

// A ceremony lasts as long as the browser's own question may take, so only a fresh one covers it.
// The half minute of slack keeps the quick case at one request.
export function ceremonyOpen (publicKey: Record<string, unknown>, asked: number) {
  const question = Number(publicKey.timeout) || 300000
  return asked + question - Date.now() >= question - 30000
}

// The write named an account that is no longer the signed-in one. Both error shapes carry the code.
export function accountChanged (err: unknown) {
  return err instanceof ApiProblem && err.status === 409 && (err.code === 'account_changed' || err.ext.code === 'account_changed')
}

export function enrollmentReason (me: AccountMe, answer?: Record<string, unknown>) {
  // With a list, the rows say what will do.
  if (hasStaffRole(me) && !possibleProofs(answer)) {
    if (me.sign_in?.passkeys) return words.strictKey
    if (!me.sign_in?.password) return words.firstCode
  }
  return words.addReason
}
