import { permissionsPath, refusal, switchPath } from './api'
import type { Change } from './staging'

/**
 * Save (KAN-9231, the MuonOS contract of KAN-9311). A remote change applies
 * nothing until someone confirms on the printer's own screen: the printer
 * answers 202 `{consent_required, challenge_id, expires_at, instruction}`
 * (through Moonraker it may be a 200 `{result: {consent_required, ...}}`).
 * A remote change needs a free slot at the printer: one waiting prompt per caller and
 * two overall. A 429 on the first request means the slot is taken (nothing was asked);
 * a 429 while polling means slow down (back off, keep waiting). Control then sends the
 * same body plus `challenge_id` about every 2 s:
 *   409 `confirmation_pending` (not pressed yet) keep waiting · 409 `confirmation_mismatch`
 *   (body or caller differs) refused, the prompt is still up · 200 applied · 403 refused at
 *   the panel · 410 or 404 the request ran out (or was applied a moment ago: the caller
 *   re-reads the printer to tell, KAN-9435).
 * `POST <permissions>/apply {changes:[{kind,id,value}]}` takes every change of
 * one Save under one challenge; a printer without it (404) is sent the
 * per-change routes instead. A plain 200 with no consent fields is saved
 * at once: that is a printer that has not got the panel step yet.
 */
export interface Reply { status: number, data: unknown }
export type Post = (path: string, body: Record<string, unknown>) => Promise<Reply>

export type ApplyOutcome =
  | { kind: 'saved' }
  | { kind: 'refused', message: string, holdUntil?: number }
  | { kind: 'expired', holdUntil?: number }
  | { kind: 'stopped', holdUntil?: number }

export interface ApplyResult {
  saved: Change[];
  refused: string[];
  expired: boolean;
  stopped: boolean;
  /** Changes of this Save that were never sent (a stop ended the run before their turn). Still staged. */
  unsent?: Change[];
  /** A challenge may still be waiting at the printer until then (ms epoch): do not open another. */
  holdUntil?: number;
}

/** A prompt the printer is showing for this request: kept so a person who stops waiting can still have it applied. */
export interface PendingAsk {
  path: string;
  body: Record<string, unknown>;
  challengeId: string;
  /** When the printer's prompt runs out (ms epoch). */
  lives: number;
  /** The changes this one request carries. */
  covers: Change[];
}

export const BUSY_MESSAGE = 'A change is already waiting for the knob at the printer. Press it or wait for it to expire.'
export const MISMATCH_MESSAGE = 'The printer says this is not the change it asked about, so nothing was applied. Save again.'
const CHALLENGE_LIFE_MS = 120000
const BACKOFF_MAX_MS = 8000
/** The printer's own expiry is used only when it leaves at least this long (a clock far off would be wrong either way) and at most twice the contract's life. */
const MIN_REMAINING_MS = 10000

export interface ApplyOptions {
  post: Post;
  managed: boolean;
  changes: Change[];
  /** The printer is asking on its screen: show "confirm on the printer". */
  onAsk?: () => void;
  /** The printer's prompt for the request now being waited on (for a quiet resume after Stop waiting). */
  onChallenge?: (ask: PendingAsk | null) => void;
  /** Said by the person: stop waiting. */
  cancelled?: () => boolean;
  /** The printer's wording for a change, for a refusal. */
  labelOf?: (c: Change) => string;
  /** The printer asked us to slow down (429 while waiting). */
  onSlow?: (message: string) => void;
  pollMs?: number;
  waitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const unwrap = (data: unknown): Record<string, unknown> => {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  return (d.result && typeof d.result === 'object' ? d.result : d) as Record<string, unknown>
}

/** The printer's `expires_at`: epoch SECONDS (MuonOS `time.time() + ttl`), or an ISO string. Milliseconds are tolerated. NaN when it is neither. */
export function expiryMs (v: unknown): number {
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v
  if (typeof v === 'string' && v.trim()) return /^\d+(\.\d+)?$/.test(v.trim()) ? expiryMs(Number(v)) : Date.parse(v)
  return NaN
}

/** A consent step is asked for: a 202, or a body that says so (Moonraker's 200). */
export function consentOf (reply: Reply): { challengeId: string, expiresAt?: number } | null {
  const body = unwrap(reply.data)
  if (reply.status !== 202 && body.consent_required !== true) return null
  const id = body.challenge_id
  const at = expiryMs(body.expires_at)
  return { challengeId: typeof id === 'string' || typeof id === 'number' ? String(id) : '', ...(Number.isFinite(at) ? { expiresAt: at } : {}) }
}

/** A 409 that is not "the knob has not been pressed yet": the body or caller differs. MuonOS says `confirmation_mismatch` / `confirmation_pending`; wording is the fallback. */
export function isMismatch409 (data: unknown): boolean {
  const { message, code } = refusal(unwrap(data))
  if (code === 'confirmation_mismatch') return true
  if (code === 'confirmation_pending') return false
  const detail = (data && typeof data === 'object' ? (data as Record<string, unknown>).detail : null)
  const text = `${code} ${message} ${typeof detail === 'string' ? detail : ''}`
  return /mismatch|differ|does not match|doesn't match|different (caller|change|body)|not the same|bound to/i.test(text)
}

const wire = (c: Change) => ({ kind: c.kind, id: c.id, value: c.value })

/** One request that may ask on the panel: sends it, and waits out the challenge. */
async function runOne (path: string, body: Record<string, unknown>, o: Required<Pick<ApplyOptions, 'post' | 'pollMs' | 'waitMs' | 'sleep' | 'now'>> & Pick<ApplyOptions, 'onAsk' | 'cancelled' | 'onSlow' | 'onChallenge'>, covers: Change[]): Promise<ApplyOutcome | { kind: 'missing' }> {
  o.onChallenge?.(null) // each request has its own prompt: the one before it is spent
  // Note: if the person pressed Stop while this first POST was in flight, it may still come back 202. The run then
  // ends at its first poll (cancelled), the caller learns no prompt of ours is being tracked, and holds instead.
  const reply = await o.post(path, body)
  // No such route (or not for this method): a printer without the batch. A 404 that carries a code
  // (`unknown_permission`) is the printer refusing this setting, not a missing route.
  if (reply.status === 405 || (reply.status === 404 && !refusal(unwrap(reply.data)).code)) return { kind: 'missing' }
  if (reply.status === 429) return { kind: 'refused', message: BUSY_MESSAGE }
  const ask = consentOf(reply)
  if (ask && !ask.challengeId) return { kind: 'refused', message: 'The printer asked to confirm but did not say how. Nothing changed.' }
  if (!ask) {
    if (reply.status >= 200 && reply.status < 300) return { kind: 'saved' }
    return { kind: 'refused', message: refusal(unwrap(reply.data)).message }
  }
  o.onAsk?.()
  const started = o.now()
  // The printer's own expiry when it gives one and it is plausible against our clock; else the contract's 120 s.
  const lives = ask.expiresAt && ask.expiresAt >= started + MIN_REMAINING_MS && ask.expiresAt <= started + 2 * CHALLENGE_LIFE_MS ? ask.expiresAt : started + CHALLENGE_LIFE_MS
  o.onChallenge?.({ path, body, challengeId: ask.challengeId, lives, covers })
  // Wait as long as the prompt lives, so a press in its last seconds is not lost (a caller may cap it with waitMs).
  return pollChallenge(path, body, ask.challengeId, o, Math.min(started + o.waitMs, lives), lives)
}

/** Waits out one challenge: re-sends the same body with its id until it is applied, refused, ran out, or `until`. */
export async function pollChallenge (path: string, body: Record<string, unknown>, challengeId: string, o: Required<Pick<ApplyOptions, 'post' | 'pollMs' | 'sleep' | 'now'>> & Pick<ApplyOptions, 'cancelled' | 'onSlow'>, until: number, lives: number): Promise<ApplyOutcome> {
  let reply: Reply
  let delay = o.pollMs
  while (o.now() < until) {
    await o.sleep(delay)
    if (o.cancelled?.()) return { kind: 'stopped', holdUntil: lives }
    reply = await o.post(path, { ...body, challenge_id: challengeId })
    if (reply.status === 429) {
      delay = Math.min(Math.max(delay * 2, o.pollMs), Math.max(BACKOFF_MAX_MS, o.pollMs))
      o.onSlow?.('The printer asked us to slow down, so this is checking less often. Still waiting for the knob.')
      continue
    }
    delay = o.pollMs
    if (reply.status === 409) {
      if (isMismatch409(reply.data)) return { kind: 'refused', message: MISMATCH_MESSAGE, holdUntil: lives } // the printer's prompt is still up
      continue // not pressed yet
    }
    if (reply.status === 410 || reply.status === 404) return { kind: 'expired' }
    if (reply.status === 403) return { kind: 'refused', message: refusal(unwrap(reply.data)).message }
    if (reply.status >= 200 && reply.status < 300) {
      if (!consentOf(reply)) return { kind: 'saved' }
      continue // still asking (a printer answering 200 while waiting)
    }
    return { kind: 'refused', message: refusal(unwrap(reply.data)).message }
  }
  return { kind: 'expired', holdUntil: lives } // we gave up waiting; the printer may still be asking
}

/** Sends a Save: one batch, or each change on its own route for a printer without the batch. */
export async function applyChanges (opts: ApplyOptions): Promise<ApplyResult> {
  const o = {
    post: opts.post,
    pollMs: opts.pollMs ?? 2000,
    waitMs: opts.waitMs ?? Infinity,
    sleep: opts.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))),
    now: opts.now ?? Date.now,
    onAsk: opts.onAsk,
    cancelled: opts.cancelled,
    onSlow: opts.onSlow,
    onChallenge: opts.onChallenge
  }
  const out: ApplyResult = { saved: [], refused: [], expired: false, stopped: false }
  const labelOf = opts.labelOf ?? ((c: Change) => c.id)
  const batch = await runOne(`${permissionsPath(opts.managed)}/apply`, { changes: opts.changes.map(wire) }, o, opts.changes)
  if (batch.kind !== 'missing') {
    if (batch.kind === 'saved') out.saved = [...opts.changes]
    else if (batch.kind === 'refused') { out.refused.push(batch.message); out.holdUntil = batch.holdUntil } else if (batch.kind === 'expired') { out.expired = true; out.holdUntil = batch.holdUntil } else { out.stopped = true; out.holdUntil = batch.holdUntil }
    return out
  }
  for (const [i, c] of opts.changes.entries()) {
    if (o.cancelled?.()) { out.stopped = true; out.unsent = opts.changes.slice(i); break }
    const path = c.kind === 'knob' ? permissionsPath(opts.managed) : switchPath(opts.managed)
    const r = await runOne(path, { id: c.id, value: c.value }, o, [c])
    if (r.kind === 'saved') out.saved.push(c)
    else if (r.kind === 'refused') { out.refused.push(`${labelOf(c)}: ${r.message}`); out.holdUntil = Math.max(out.holdUntil ?? 0, r.holdUntil ?? 0) || undefined } else if (r.kind === 'missing') out.refused.push(`${labelOf(c)}: The printer didn't take that change.`)
    else {
      if (r.kind === 'expired') out.expired = true
      else out.stopped = true
      out.holdUntil = r.holdUntil
      if (i + 1 < opts.changes.length) out.unsent = opts.changes.slice(i + 1) // never sent: the run ended at this one
      break
    }
  }
  return out
}

export interface NoteOptions {
  /** How many changes the Save asked for, so the note can say "1 of 2 saved". */
  total?: number;
  /** The result came from the quiet check after Stop waiting. */
  quiet?: boolean;
  /** The settings could not be re-read, so nothing is known about a prompt that ran out. */
  read?: boolean;
  /** The quiet check itself failed. */
  checkFailed?: boolean;
}

/**
 * What a Save did, in the printer's words. The one accounting every path uses (normal end, Stop, quiet check,
 * re-read): it compares what was saved with what was asked for, and says "applied" only when that is all of it.
 */
export function saveNoteFor (r: ApplyResult, o: NoteOptions = {}): string {
  const unsent = r.unsent ?? []
  if (!r.refused.length && !r.expired && !r.stopped && !unsent.length) return o.quiet ? 'Confirmed on the printer. The change was applied.' : 'Saved.'
  const parts: string[] = []
  if (r.saved.length) parts.push(o.total ? `${r.saved.length} of ${o.total} saved.` : `${r.saved.length} saved.`)
  if (r.refused.length) parts.push(r.refused.join(' '))
  const settled = r.saved.length || r.refused.length
  if ((r.expired || r.stopped) && o.read === false) {
    parts.push("Couldn't check the printer, so it isn't known whether the rest was applied. Look at its screen, then reload this page.")
  } else if (r.expired && o.checkFailed) {
    parts.push("Stopped checking: the printer didn't answer. Your edits are still here; check the printer's screen, then Save again.")
  } else if (r.expired) {
    parts.push(unsent.length ? "The one waiting wasn't confirmed in time." : settled ? "The rest weren't confirmed in time; nothing else changed." : "Nobody confirmed on the printer's screen in time. Nothing changed.")
  }
  if (r.stopped && !r.expired) {
    parts.push('Stopped before the rest were sent. Save again to send them.')
  } else if (unsent.length) {
    parts.push(unsent.length === 1 ? "The other wasn't sent; Save again to send it." : `The other ${unsent.length} weren't sent; Save again to send them.`)
  }
  return parts.join(' ')
}
