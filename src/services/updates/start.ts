/**
 * Starting an install from Control (KAN-9228). Control used to send Moonraker's
 * machine.update.client over the socket and walk to the Updating page whatever came back,
 * so a printer whose Moonraker does not manage MuonOS looked like it was updating while
 * nothing ran. The printer's own route is POST /server/aux/update/install (the route Moonraker's own ota_start uses; /update/start
 * is a hidden alias that Moonraker's aux proxy does not forward, so it always answered 404): its answer is
 * checked, and the socket call is only the fallback for a printer without that route.
 */
export const START_PATH = '/server/aux/update/install'

export type StartResult =
  | { kind: 'started' }
  | { kind: 'knob', challengeId: string | null, expiresAt: number | null }
  | { kind: 'fallback' }
  | { kind: 'refused', message: string, status: number }

type Post = (url: string, body: unknown, config: { validateStatus: () => boolean }) => Promise<{ status: number, data?: unknown, notOffered?: { line: string } }>

/** What the printer's own codes mean, in a sentence. No code is ever shown as it is. */
const CODE_TEXT: Record<string, string> = {
  aux_unavailable: "The printer's update service isn't available just now. Nothing was changed. Try again in a minute.",
  aux_timeout: 'The printer took too long to answer. Nothing was changed. Try again.',
  password_required: 'The printer asks for its connection password first. Enter it, then try again.',
  forbidden: "This connection isn't paired as a user of the printer, so it can't start an update.",
  viewer_read_only: 'This connection can watch the printer but not start an update.',
  path_disabled: "The printer's owner has turned off updates over this connection.",
  reauth_required: 'The printer wants you to sign in again before it starts an update.',
  permission_restricted: "This printer isn't letting this browser start an update."
}
/** For a code this list does not know. */
const GENERAL_TEXT = "The printer couldn't start the update. Nothing was changed. Try again."

/** A raw code: one lowercase word with underscores or digits, as the printer names a fault. */
const isCode = (text: string): boolean => /^[a-z][a-z0-9]*(?:[_-][a-z0-9]+)*$/.test(text)

function plain (text: string): string {
  const known = CODE_TEXT[text]
  if (known) return known
  return isCode(text) ? GENERAL_TEXT : text
}

/** The printer's reason in plain words, or '' when it gave none. A message that is already a sentence is kept. */
function messageOf (data: unknown): string {
  const body = (data && typeof data === 'object' && 'error' in data ? (data as { error: unknown }).error : data) as { message?: unknown, detail?: unknown, code?: unknown } | string | null | undefined
  if (typeof body === 'string') return plain(body)
  if (!body || typeof body !== 'object') return ''
  const detail = body.detail && typeof body.detail === 'object' ? body.detail as { code?: unknown, message?: unknown } : null
  const code = [body.code, detail?.code].find((c): c is string => typeof c === 'string' && c in CODE_TEXT)
  if (code) return CODE_TEXT[code]
  const text = body.message ?? (detail ? detail.message : body.detail)
  if (typeof text === 'string') return plain(text)
  const raw = body.code ?? detail?.code
  return typeof raw === 'string' && raw ? GENERAL_TEXT : ''
}

/** The knob challenge the printer opened, or null when this answer is not one. */
function consentOf (data: unknown): { challengeId: string | null, expiresAt: number | null } | null {
  const body = (data && typeof data === 'object' && 'result' in data ? (data as { result: unknown }).result : data) as { consent_required?: unknown, challenge_id?: unknown, expires_at?: unknown } | null | undefined
  if (!body || typeof body !== 'object') return null
  const id = typeof body.challenge_id === 'string' && body.challenge_id !== '' ? body.challenge_id : null
  // expires_at: epoch seconds or milliseconds, or an ISO time; null when absent or unreadable.
  const raw = body.expires_at
  let expiresAt: number | null = null
  if (typeof raw === 'number' && Number.isFinite(raw)) expiresAt = raw < 1e12 ? raw * 1000 : raw
  else if (typeof raw === 'string' && Number.isFinite(Date.parse(raw))) expiresAt = Date.parse(raw)
  return body.consent_required === true || id ? { challengeId: id, expiresAt } : null
}

/**
 * `challengeId`: the id the printer gave for a knob press, sent back once the person has pressed.
 * Without it every ask opens a NEW challenge (aux_api update_routes.py _presence_gate, no press is remembered),
 * so "ask again" would never get past the knob.
 */
export async function startInstall (post: Post, challengeId?: string): Promise<StartResult> {
  let r: { status: number, data?: unknown, notOffered?: { line: string } }
  try {
    r = await post(START_PATH, challengeId ? { challenge_id: challengeId } : {}, { validateStatus: () => true })
  } catch {
    return { kind: 'refused', message: 'No answer. Look at the printer.', status: 0 }
  }
  // This printer version or way has no install route: say so. The socket call is for the printer's own address only.
  if (r.notOffered) return { kind: 'refused', message: r.notOffered.line, status: r.status }
  // A knob press is wanted: directly a 202, through Moonraker a 200 { result: { consent_required, challenge_id } }.
  // Nothing is installed until the request is sent again with the challenge after the press, so this is not "started".
  const consent = consentOf(r.data)
  if (r.status === 202 || consent) return { kind: 'knob', challengeId: consent?.challengeId ?? null, expiresAt: consent?.expiresAt ?? null }
  if (r.status >= 200 && r.status < 300) {
    const body = r.data && typeof r.data === 'object' && 'result' in r.data ? r.data.result : r.data
    if (body && typeof body === 'object' && (('ok' in body && body.ok === false) ||
      ('state' in body && body.state === 'failed') ||
      ('state' in body && body.state === 'idle' && 'install' in body && (body.install as { phase?: unknown } | null)?.phase === 'failed') || ('error' in body && body.error && !('state' in body)))) {
      return { kind: 'refused', message: messageOf(body) || 'The printer could not start the update.', status: r.status }
    }
    return { kind: 'started' }
  }
  if (r.status === 404 || r.status === 405) return { kind: 'fallback' }
  if (r.status === 401 || r.status === 403) return { kind: 'refused', message: messageOf(r.data) || 'The printer did not accept this from here. Ask the owner, or start it on the printer.', status: r.status }
  return { kind: 'refused', message: messageOf(r.data) || "The printer couldn't start the update. Nothing was changed. Try again.", status: r.status }
}
