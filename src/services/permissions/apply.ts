import { permissionsPath, refusal, switchPath } from './api'
import type { Change } from './staging'

/**
 * Save (KAN-9231, the MuonOS contract of KAN-9311). A remote change applies
 * nothing until Control redeems a confirmation from the printer's screen: it
 * answers 202 `{consent_required, challenge_id, expires_at, instruction}`
 * (through Moonraker it may be a 200 `{result: {consent_required, ...}}`).
 * Control then sends the same body plus `challenge_id` about every 2 s:
 *   409 pending or 429 keep waiting · 200 applied · 409 mismatch or 403 refused
 *   · 410 or 404 the request ran out.
 * `POST <permissions>/apply {changes:[{kind,id,value}]}` takes every change of
 * one Save under one challenge; a printer without it (404) is sent the
 * per-change routes instead. A plain 200 with no consent fields is saved
 * at once, including Wi-Fi and hotspot-only batches on an Open printer.
 */
export interface Reply { status: number, data: unknown }
export type Post = (path: string, body: Record<string, unknown>) => Promise<Reply>

export type ApplyOutcome =
  | { kind: 'saved' }
  | { kind: 'refused', message: string }
  | { kind: 'busy', message: string }
  | { kind: 'expired' }
  | { kind: 'stopped' }

export interface ApplyResult {
  saved: Change[];
  refused: string[];
  expired: boolean;
  stopped: boolean;
}

export interface ConfirmationInfo {
  instruction?: string;
  deadline: number;
  index: number;
  total: number;
}

export interface ApplyOptions {
  post: Post;
  managed: boolean;
  changes: Change[];
  /** The printer is asking on its screen: show "confirm on the printer". */
  onAsk?: (info: ConfirmationInfo) => void;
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

const DEFAULT_WAIT_MS = 125000
const MIN_EXPIRY_OFFSET_MS = 10000
const MAX_WAIT_MS = 180000
const EXPIRY_GRACE_MS = 5000

function confirmationDeadline (expiresAt: unknown, now: number, waitMs: number): number {
  const expiryMs = typeof expiresAt === 'number' ? expiresAt * 1000 : Date.parse(typeof expiresAt === 'string' ? expiresAt : '')
  // The expiry comes from the printer's wall clock, which can differ from the browser's.
  if (expiryMs >= now + MIN_EXPIRY_OFFSET_MS && expiryMs <= now + MAX_WAIT_MS) {
    return Math.min(expiryMs + EXPIRY_GRACE_MS, now + MAX_WAIT_MS)
  }
  return now + waitMs
}

const BUSY = "Another confirmation is already waiting on the printer's screen. Answer it there, then Save again."

function firstRefusalMessage (data: Record<string, unknown>): string {
  const { code, message } = refusal(data)
  if (code === 'confirmations_waiting') return BUSY
  if (code === 'confirmation_unavailable') return "The printer can't ask for a confirmation right now. Try again in a moment."
  return message
}

const wire = (c: Change) => ({ kind: c.kind, id: c.id, value: c.value })

/** One request that may ask on the panel: sends it, and waits out the challenge. */
async function runOne (path: string, body: Record<string, unknown>, o: Required<Pick<ApplyOptions, 'post' | 'pollMs' | 'waitMs' | 'sleep' | 'now'>> & Pick<ApplyOptions, 'onAsk' | 'cancelled'>, index: number, total: number): Promise<ApplyOutcome | { kind: 'missing' }> {
  let reply = await o.post(path, body)
  if (reply.status === 429) return { kind: 'busy', message: BUSY }
  // This route or method is missing. The caller can fall back if this was a batch.
  if ((reply.status === 404 && refusal(unwrap(reply.data)).code !== 'unknown_permission') || reply.status === 405) return { kind: 'missing' }
  const ask = consentOf(reply)
  if (ask && !ask.challengeId) return { kind: 'refused', message: 'The printer asked to confirm but did not say how. Nothing changed.' }
  if (!ask) {
    if (reply.status >= 200 && reply.status < 300) return { kind: 'saved' }
    return { kind: 'refused', message: firstRefusalMessage(unwrap(reply.data)) }
  }
  const { expires_at: expiresAt, instruction: rawInstruction } = unwrap(reply.data)
  const instruction = typeof rawInstruction === 'string' && !rawInstruction.includes('challenge_id') ? rawInstruction.trim().slice(0, 200) || undefined : undefined
  const deadline = confirmationDeadline(expiresAt, o.now(), o.waitMs)
  o.onAsk?.({ instruction, deadline, index, total })
  let delay = o.pollMs
  while (o.now() < deadline) {
    await o.sleep(Math.min(delay, Math.max(0, deadline - o.now())))
    if (o.cancelled?.()) return { kind: 'stopped' }
    if (o.now() >= deadline) break
    reply = await o.post(path, { ...body, challenge_id: ask.challengeId })
    if (reply.status === 429) {
      delay = Math.min(delay * 2, 8000)
      continue
    }
    delay = o.pollMs
    if (reply.status === 409) {
      const data = unwrap(reply.data)
      const { code, message } = refusal(data)
      // Older proxies may preserve only the text of the conflict.
      const reason = typeof data.detail === 'string' ? data.detail : message
      if (code === 'confirmation_pending') continue
      if (!code && !/mismatch|different (caller|change|body)|does not match/i.test(reason)) continue
      if (!code) return { kind: 'refused', message: 'The printer asked about a different change. Check your edits and save again.' }
      return { kind: 'refused', message }
    }
    if (reply.status === 410 || reply.status === 404) return { kind: 'expired' }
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
    waitMs: opts.waitMs ?? DEFAULT_WAIT_MS,
    sleep: opts.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))),
    now: opts.now ?? Date.now,
    onAsk: opts.onAsk,
    cancelled: opts.cancelled
  }
  const out: ApplyResult = { saved: [], refused: [], expired: false, stopped: false }
  const labelOf = opts.labelOf ?? ((c: Change) => c.id)
  const batch = await runOne(`${permissionsPath(opts.managed)}/apply`, { changes: opts.changes.map(wire) }, o, 1, 1)
  if (batch.kind !== 'missing') {
    if (batch.kind === 'saved') out.saved = [...opts.changes]
    else if (batch.kind === 'refused' || batch.kind === 'busy') out.refused.push(batch.message)
    else if (batch.kind === 'expired') out.expired = true
    else out.stopped = true
    return out
  }
  for (const [i, c] of opts.changes.entries()) {
    if (o.cancelled?.()) { out.stopped = true; break }
    const path = c.kind === 'knob' ? permissionsPath(opts.managed) : switchPath(opts.managed)
    const r = await runOne(path, { id: c.id, value: c.value }, o, i + 1, opts.changes.length)
    if (r.kind === 'saved') out.saved.push(c)
    else if (r.kind === 'busy') {
      out.refused.push(r.message)
      break
    } else if (r.kind === 'refused') out.refused.push(`${labelOf(c)}: ${r.message}`)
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
