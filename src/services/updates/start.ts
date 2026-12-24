/**
 * Starting an install from Control (KAN-9228). Control used to send Moonraker's
 * machine.update.client over the socket and walk to the Updating page whatever came back,
 * so a printer whose Moonraker does not manage MuonOS looked like it was updating while
 * nothing ran. The printer's own route is POST /server/aux/update/install (the route Moonraker's own ota_start uses; /update/start
 * is a hidden alias that Moonraker's aux proxy does not forward, so it always answered 404): its answer is
 * checked, and the socket call is only the fallback for a printer without that route.
 */
export const START_PATH = '/server/aux/update/install'
/** Restart now into an update that is already written. Only printers that report `restart_ready` have it. */
export const RESTART_PATH = '/server/aux/update/restart'
/** For somebody the printer doesn't let restart it: a guest, or a session nobody signed in to, as over the home network. */
export const RESTART_ELSEWHERE = 'The printer restarts by itself when nobody has used it for 10 minutes. To restart now, use its screen.'

export type StartResult =
  | { kind: 'started' }
  | { kind: 'knob', challengeId: string | null, expiresAt: number | null }
  | { kind: 'fallback' }
  | { kind: 'refused', message: string, status: number }

type Post = (url: string, body: unknown, config: { validateStatus: () => boolean }) => Promise<{ status: number, data?: unknown }>

function messageOf (data: unknown): string {
  const body = (data && typeof data === 'object' && 'error' in data ? (data as { error: unknown }).error : data) as { message?: unknown, detail?: unknown } | string | null | undefined
  if (typeof body === 'string') return body
  const text = body && typeof body === 'object' ? (body.message ?? body.detail) : undefined
  return typeof text === 'string' ? text : ''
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
export async function startInstall (post: Post, challengeId?: string, path = START_PATH): Promise<StartResult> {
  let r: { status: number, data?: unknown }
  try {
    r = await post(path, challengeId ? { challenge_id: challengeId } : {}, { validateStatus: () => true })
  } catch {
    return { kind: 'refused', message: "The printer didn't answer, so nothing was started. Try again.", status: 0 }
  }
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
  // Before the knob press a 401 or 403 can only be about who asks; after it, it can also be the press that was refused.
  if (path === RESTART_PATH && (r.status === 401 || r.status === 403) && (!challengeId || JSON.stringify(r.data ?? '').includes('permission_restricted'))) return { kind: 'refused', message: RESTART_ELSEWHERE, status: r.status }
  // A restart has no other way to be asked for: the socket call would be an install.
  if (path === RESTART_PATH && (r.status === 404 || r.status === 405)) return { kind: 'refused', message: RESTART_ELSEWHERE, status: r.status }
  if (r.status === 404 || r.status === 405) return { kind: 'fallback' }
  if (r.status === 401 || r.status === 403) return { kind: 'refused', message: messageOf(r.data) || 'The printer did not accept this from here. Ask the owner, or start it on the printer.', status: r.status }
  return { kind: 'refused', message: messageOf(r.data) || "The printer couldn't start the update. Nothing was changed. Try again.", status: r.status }
}
