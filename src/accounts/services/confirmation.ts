import type { AccountMe } from './account-me'
import { words } from './words'

export type ConfirmationMode = 'passkey' | 'password-only' | 'password-code' | 'enroll' | 'code' | 'password' | 'method' | 'normal'

export function hasStaffRole (me: AccountMe | null) {
  return Boolean(me?.staff_roles?.length || me?.staff_role || me?.account.staff_role)
}

// Provisional wire spelling. Only the response to this action can advertise
// email. Sign-in links, a verified address and MFA do not imply this proof.
function emailOffered (answer?: Record<string, unknown>) {
  const proofs = answer?.possible_proofs
  return Array.isArray(proofs) && proofs.includes('email_code')
}

export function confirmationChoices (me: AccountMe | null, mode: ConfirmationMode, answer?: Record<string, unknown>) {
  const methods = me?.sign_in
  const staff = hasStaffRole(me)
  const password = Boolean(methods?.password ?? me?.account.has_password)
  const passkeys = (methods?.passkeys ?? 0) > 0
  const strict = staff && mode === 'enroll'
  const codeOnly = mode === 'code' || (strict && !passkeys && !password && !!methods?.two_step)
  return {
    accountId: me?.account.id,
    staff,
    needsCode: mode === 'password-code' || (mode !== 'password-only' && Boolean(methods?.two_step)),
    hasPassword: !codeOnly && mode !== 'passkey' && !(strict && passkeys) && password,
    hasPasskey: !['password', 'password-code', 'password-only', 'code'].includes(mode) && passkeys,
    codeOnly,
    recentOnly: mode === 'enroll' && !staff && !password && !passkeys,
    emailOffered: (mode === 'normal' || (mode === 'enroll' && !staff)) && emailOffered(answer)
  }
}

export function enrollmentReason (me: AccountMe) {
  if (hasStaffRole(me)) {
    if (me.sign_in?.passkeys) return words.strictKey
    if (!me.sign_in?.password) return words.firstCode
  }
  return words.addReason
}
