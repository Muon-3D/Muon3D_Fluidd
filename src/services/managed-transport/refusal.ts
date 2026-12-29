import { notYetReason } from '@/services/muon-setup/waiting'

/** A request refusal says nothing about the connection carrying it. */
export function requestRefused (error: unknown): boolean {
  const e = error as { status?: number, code?: number, kind?: string, message?: string, response?: { status?: number } } | null
  if (!e) return false
  const status = e.response?.status ?? e.status ?? e.code
  return status === 401 || status === 403 || e.kind === 'refused' ||
    /policy refused|denied for every role|not on the remote allowlist|permission_restricted/i.test(e.message ?? String(error))
}

/**
 * muon-link's own policy refusing a request for this role: "not on the remote allowlist; unlisted endpoints are
 * Owner-only by default", "only the owner is forwarded". It says what this person may not ask, never that the
 * printer is down or protected.
 */
export function policyRefusedText (text: unknown): boolean {
  return typeof text === 'string' && /not on the remote allowlist|unlisted endpoints are owner-only by default|only the owner is forwarded/i.test(text)
}

// A route policy can also refuse every role. Keep that broader test separate
// from the Owner-only wording used by Bluetooth admission.
export function routePolicyText (text: unknown): boolean {
  return policyRefusedText(text) || (typeof text === 'string' && /policy refused|denied for every role|permission_restricted/i.test(text))
}

/** A JSON-RPC or HTTP error that is muon-link's route policy refusal (any code, the words decide). */
export function policyRefusal (error: unknown): boolean {
  const e = error as { message?: unknown, error?: unknown, response?: { data?: unknown } } | null
  if (!e) return false
  // Only a 403 is a policy refusal; a 401 is a missing or bad sign-in, whatever its body says.
  const status = (e as { response?: { status?: number }, status?: number, code?: number }).response?.status ?? (e as { status?: number }).status ?? (e as { code?: number }).code
  if (typeof status === 'number' && status !== 403) return false
  const data = e.response?.data as { error?: unknown } | string | undefined
  return [e.message, typeof e.error === 'string' ? e.error : (e.error as { message?: unknown } | undefined)?.message,
    typeof data === 'string' ? data : typeof data?.error === 'string' ? data.error : (data?.error as { message?: unknown } | undefined)?.message]
    .some(routePolicyText)
}

/**
 * The muon-link gate's 403s that say nothing about this person's role (LAN_GATE_CONTRACT section 10): the page's origin
 * is not one the gate trusts (`origin_not_allowed`), or a pairing claim was rejected (`claim_rejected`). Neither means
 * "no access". The gate's role refusals carry no code (only its policy words), so those stay matched by the words.
 */
const GATE_REFUSAL_CODES = ['origin_not_allowed', 'claim_rejected']

export function gateRefusal (error: unknown): boolean {
  const e = error as { code?: unknown, error?: unknown, message?: unknown, body?: { error?: unknown, code?: unknown }, response?: { data?: { error?: unknown, code?: unknown } | string } } | null
  const data = e?.response?.data
  const fields = [e?.code, e?.error, e?.message, e?.body?.error, e?.body?.code, typeof data === 'string' ? data : data?.error, typeof data === 'string' ? undefined : data?.code]
  return fields.some(f => typeof f === 'string' && GATE_REFUSAL_CODES.some(code => f === code || f.includes(`"${code}"`) || f.includes(`: ${code}`)))
}

/**
 * KAN-12380: the printer answered and said no to this person, as opposed to not answering. A 403, or muon-link's
 * policy words, on the way in. A 401 is not this: it is a missing or stale sign-in, which signing in again fixes.
 */
export function permissionRefused (error: unknown): boolean {
  const e = error as { status?: number, code?: number, message?: string, response?: { status?: number } } | null
  if (!e) return false
  // A printer that is new takes only its set-up, from everybody: that says nothing about who may use it.
  if (notYetReason((e.response as { data?: unknown } | undefined)?.data ?? e)) return false
  const status = e.response?.status ?? e.status ?? e.code
  if (status === 401 || gateRefusal(error)) return false
  return status === 403 || policyRefusal(error) || routePolicyText(e.message ?? String(error))
}

export const NO_ACCESS = "You don't have access to this printer"

/** No alternative route will grant access. A local address alone is not a printer id. */
export function noPermissionProblem (printerId: string | null) {
  return { line: NO_ACCESS, access: { printerId }, choices: [] }
}

/** A probe that received HTTP 403 must not fall through to another route. */
export class PrinterAccessRefused extends Error {
  readonly status = 403
  constructor () { super(NO_ACCESS) }
}
