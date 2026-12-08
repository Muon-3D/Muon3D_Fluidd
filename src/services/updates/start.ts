/**
 * Starting an install from Control (KAN-9228). Control used to send Moonraker's
 * machine.update.client over the socket and walk to the Updating page whatever came back,
 * so a printer whose Moonraker does not manage MuonOS looked like it was updating while
 * nothing ran. The printer's own route is POST /server/aux/update/start: its answer is
 * checked, and the socket call is only the fallback for a printer without that route.
 */
export const START_PATH = '/server/aux/update/start'

export type StartResult =
  | { kind: 'started' }
  | { kind: 'knob' }
  | { kind: 'fallback' }
  | { kind: 'refused', message: string }

type Post = (url: string, body: unknown, config: { validateStatus: () => boolean }) => Promise<{ status: number, data?: unknown }>

function messageOf (data: unknown): string {
  const body = (data && typeof data === 'object' && 'error' in data ? (data as { error: unknown }).error : data) as { message?: unknown, detail?: unknown } | string | null | undefined
  if (typeof body === 'string') return body
  const text = body && typeof body === 'object' ? (body.message ?? body.detail) : undefined
  return typeof text === 'string' ? text : ''
}

export async function startInstall (post: Post): Promise<StartResult> {
  let r: { status: number, data?: unknown }
  try {
    r = await post(START_PATH, {}, { validateStatus: () => true })
  } catch {
    return { kind: 'refused', message: "The printer didn't answer, so nothing was started. Try again." }
  }
  if (r.status === 202) return { kind: 'knob' }
  if (r.status >= 200 && r.status < 300) return { kind: 'started' }
  if (r.status === 404 || r.status === 405) return { kind: 'fallback' }
  if (r.status === 401 || r.status === 403) return { kind: 'refused', message: messageOf(r.data) || 'The printer did not accept this from here. Ask the owner, or start it on the printer.' }
  return { kind: 'refused', message: messageOf(r.data) || "The printer couldn't start the update. Nothing was changed. Try again." }
}
