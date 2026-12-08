import { permissionsPath, refusal, switchPath } from './api'
import type { Change } from './staging'

/**
 * Save (KAN-9231, the MuonOS contract of KAN-9311). A remote change applies
 * nothing until someone confirms on the printer's own screen: the printer
 * answers 202 `{consent_required, challenge_id, expires_at, instruction}`
 * (through Moonraker it may be a 200 `{result: {consent_required, ...}}`).
 * Control then sends the same body plus `challenge_id` about every 2 s:
 *   409 not pressed yet (so does 429), keep waiting · 200 applied · 403 refused at the
 *   panel · 410 or 404 the request ran out.
 * `POST <permissions>/apply {changes:[{kind,id,value}]}` takes every change of
 * one Save under one challenge; a printer without it (404) is sent the
 * per-change routes instead. A plain 200 with no consent fields is saved
 * at once: that is a printer that has not got the panel step yet.
 */
export interface Reply { status: number, data: unknown }
export type Post = (path: string, body: Record<string, unknown>) => Promise<Reply>

export type ApplyOutcome =
  | { kind: 'saved' }
  | { kind: 'refused', message: string }
  | { kind: 'expired' }
  | { kind: 'stopped' }

export interface ApplyResult {
  saved: Change[];
  refused: string[];
  expired: boolean;
  stopped: boolean;
}

export interface ApplyOptions {
  post: Post;
  managed: boolean;
  changes: Change[];
  /** The printer is asking on its screen: show "confirm on the printer". */
  onAsk?: () => void;
  /** Said by the person: stop waiting. */
  cancelled?: () => boolean;
  /** The printer's wording for a change, for a refusal. */
  labelOf?: (c: Change) => string;
  pollMs?: number;
  waitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const unwrap = (data: unknown): Record<string, unknown> => {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  return (d.result && typeof d.result === 'object' ? d.result : d) as Record<string, unknown>
}

/** A consent step is asked for: a 202, or a body that says so (Moonraker's 200). */
export function consentOf (reply: Reply): { challengeId: string } | null {
  const body = unwrap(reply.data)
  if (reply.status !== 202 && body.consent_required !== true) return null
  const id = body.challenge_id
  return { challengeId: typeof id === 'string' || typeof id === 'number' ? String(id) : '' }
}

const wire = (c: Change) => ({ kind: c.kind, id: c.id, value: c.value })

/** One request that may ask on the panel: sends it, and waits out the challenge. */
async function runOne (path: string, body: Record<string, unknown>, o: Required<Pick<ApplyOptions, 'post' | 'pollMs' | 'waitMs' | 'sleep' | 'now'>> & Pick<ApplyOptions, 'onAsk' | 'cancelled'>): Promise<ApplyOutcome | { kind: 'missing' }> {
  let reply = await o.post(path, body)
  // No such route (or not for this method): a printer without the batch, or one that answers 403/405 for it.
  if (reply.status === 404 || reply.status === 405) return { kind: 'missing' }
  const ask = consentOf(reply)
  if (ask && !ask.challengeId) return { kind: 'refused', message: 'The printer asked to confirm but did not say how. Nothing changed.' }
  if (!ask) {
    if (reply.status >= 200 && reply.status < 300) return { kind: 'saved' }
    return { kind: 'refused', message: refusal(unwrap(reply.data)).message }
  }
  o.onAsk?.()
  const until = o.now() + o.waitMs
  while (o.now() < until) {
    await o.sleep(o.pollMs)
    if (o.cancelled?.()) return { kind: 'stopped' }
    reply = await o.post(path, { ...body, challenge_id: ask.challengeId })
    if (reply.status === 409 || reply.status === 429) continue // not pressed yet, or the printer asks to slow down
    if (reply.status === 410 || reply.status === 404) return { kind: 'expired' }
    if (reply.status === 403) return { kind: 'refused', message: refusal(unwrap(reply.data)).message }
    if (reply.status >= 200 && reply.status < 300) {
      if (!consentOf(reply)) return { kind: 'saved' }
      continue // still asking (a printer answering 200 while waiting)
    }
    return { kind: 'refused', message: refusal(unwrap(reply.data)).message }
  }
  return { kind: 'expired' }
}

/** Sends a Save: one batch, or each change on its own route for a printer without the batch. */
export async function applyChanges (opts: ApplyOptions): Promise<ApplyResult> {
  const o = {
    post: opts.post,
    pollMs: opts.pollMs ?? 2000,
    waitMs: opts.waitMs ?? 90000,
    sleep: opts.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))),
    now: opts.now ?? Date.now,
    onAsk: opts.onAsk,
    cancelled: opts.cancelled
  }
  const out: ApplyResult = { saved: [], refused: [], expired: false, stopped: false }
  const labelOf = opts.labelOf ?? ((c: Change) => c.id)
  const batch = await runOne(`${permissionsPath(opts.managed)}/apply`, { changes: opts.changes.map(wire) }, o)
  if (batch.kind !== 'missing') {
    if (batch.kind === 'saved') out.saved = [...opts.changes]
    else if (batch.kind === 'refused') out.refused.push(batch.message)
    else if (batch.kind === 'expired') out.expired = true
    else out.stopped = true
    return out
  }
  for (const c of opts.changes) {
    if (o.cancelled?.()) { out.stopped = true; break }
    const path = c.kind === 'knob' ? permissionsPath(opts.managed) : switchPath(opts.managed)
    const r = await runOne(path, { id: c.id, value: c.value }, o)
    if (r.kind === 'saved') out.saved.push(c)
    else if (r.kind === 'refused') out.refused.push(`${labelOf(c)}: ${r.message}`)
    else if (r.kind === 'missing') out.refused.push(`${labelOf(c)}: The printer didn't take that change.`)
    else {
      if (r.kind === 'expired') out.expired = true
      else out.stopped = true
      break
    }
  }
  return out
}

/** What a Save did, in the printer's words: what was saved, what was refused, what nobody confirmed. */
export function saveNoteFor (r: ApplyResult): string {
  if (!r.refused.length && !r.expired) return 'Saved.'
  const parts: string[] = []
  if (r.saved.length) parts.push(`${r.saved.length} saved.`)
  if (r.refused.length) parts.push(r.refused.join(' '))
  if (r.expired) parts.push(r.saved.length || r.refused.length ? "The rest weren't confirmed in time; nothing else changed." : "Nobody confirmed on the printer's screen in time. Nothing changed.")
  return parts.join(' ')
}
