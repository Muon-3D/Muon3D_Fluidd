/**
 * "Type on your phone" (KAN-9320 part b): the phone types into the field of the
 * keyboard that is open on the printer's own screen.
 *
 * Contract (agreed with MuonUI and muon_panel, 8 to 9 Dec):
 *  - the printer's QR names it: `/type?p=<iroh endpoint id>&k=<22 base64url chars>`;
 *  - `server.muon.panel.keyboard_text {k, text}` replaces the whole field,
 *    `server.muon.panel.keyboard_submit {k}` is Done/Join on the panel;
 *  - the printer's PanelState carries `keyboard: null | {k, kind, label, title,
 *    min_len, max_len, length}`. Never the value, so there is nothing to read back.
 *
 * SECURITY: the text typed here may be a Wi-Fi password. This module accepts it
 * only for a keyboard that is open (the view disables the field otherwise) and
 * hands it to the printer's own connection. It never logs it (no console, no
 * consola, no error that carries it), never puts it in a URL or in storage, and
 * never sends it anywhere but the printer.
 */

export const TYPE_PATH = '/type'
/** The two verbs as direct paths, like navigate's (the relay's device policy gates by exact path): POST {k, text} and POST {k}. */
export const KEYBOARD_TEXT_PATH = '/server/muon/panel/keyboard_text'
export const KEYBOARD_SUBMIT_PATH = '/server/muon/panel/keyboard_submit'
export const PANEL_STATE_PATH = '/server/muon/panel/state'

/** The phone's typing goes out this long after the last key. */
export const DEBOUNCE_MS = 150
/** How often the keyboard's state is read while the page is visible. */
export const STATE_POLL_MS = 1500
/** A keyboard with no max_len caps the phone's text here (MuonUI#235). */
export const DEFAULT_MAX_LEN = 128

const K_PATTERN = /^[A-Za-z0-9_-]{22}$/
const P_PATTERN = /^[A-Za-z0-9_-]{16,128}$/

export interface TypeTarget {
  /** The printer's Iroh endpoint id (public). */
  p: string
  /** The keyboard session: minted by the printer per open, dead on close. */
  k: string
}

/** The two QR parameters, or null if either is missing or malformed. */
export function readTarget (query: Record<string, unknown>): TypeTarget | null {
  const one = (v: unknown) => (Array.isArray(v) ? v[0] : v)
  const p = one(query.p)
  const k = one(query.k)
  if (typeof p !== 'string' || typeof k !== 'string') return null
  if (!P_PATTERN.test(p) || !K_PATTERN.test(k)) return null
  return { p, k }
}

export interface PanelKeyboard {
  k: string
  kind: 'text' | 'password'
  label: string
  title: string
  minLen: number
  /** Always set: the printer's own, or DEFAULT_MAX_LEN when it sent none. */
  maxLen: number
  length: number
}

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null)
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')

/** `state.keyboard` rebuilt from known fields only; null means closed (or not a keyboard). */
export function readKeyboard (raw: unknown): PanelKeyboard | null {
  if (!isPlain(raw) || typeof raw.k !== 'string' || !K_PATTERN.test(raw.k)) return null
  if (raw.kind !== 'text' && raw.kind !== 'password') return null
  const max = num(raw.max_len)
  return {
    k: raw.k,
    kind: raw.kind,
    label: str(raw.label, 120),
    title: str(raw.title, 120),
    minLen: num(raw.min_len) ?? 0,
    maxLen: max !== null && max > 0 ? max : DEFAULT_MAX_LEN,
    length: num(raw.length) ?? 0
  }
}

/** The keyboard in a printer's panel state (body of GET panel/state, or a bare state), or null. */
export function keyboardFromState (body: unknown): PanelKeyboard | null {
  const state = isPlain(body) && 'result' in body ? body.result : body
  return isPlain(state) ? readKeyboard(state.keyboard) : null
}

/** Open only while the printer reports this very keyboard session. */
export function isOpenFor (keyboard: PanelKeyboard | null, k: string): keyboard is PanelKeyboard {
  return !!keyboard && keyboard.k === k
}

/** Cut to the printer's limit, in characters (code points), never in the middle of one. */
export function clampText (text: string, maxLen: number): string {
  const chars = Array.from(text)
  return chars.length > maxLen ? chars.slice(0, maxLen).join('') : text
}

export type FailureKind = 'closed' | 'forbidden' | 'too_long' | 'invalid_text' | 'too_short' | 'busy' | 'generic' | 'unreachable'

const CODES: ReadonlyArray<readonly [string, FailureKind]> = [
  ['keyboard_closed', 'closed'],
  ['forbidden', 'forbidden'],
  ['too_long', 'too_long'],
  ['invalid_text', 'invalid_text'],
  ['too_short', 'too_short'],
  ['busy', 'busy']
]

/**
 * The printer's error code, however it was carried (a bare code, a message
 * that names it, or an object with `error`/`message`), as what to tell the
 * person. Unknown codes, `invalid_op` among them, are the generic failure.
 */
export function failureKind (code: unknown): FailureKind {
  const text = typeof code === 'string' ? code : isPlain(code) ? `${code.error ?? ''} ${code.message ?? ''}` : ''
  const lower = text.toLowerCase()
  for (const [name, kind] of CODES) if (lower.includes(name)) return kind
  return 'generic'
}

export type SendResult = { ok: true } | { ok: false, kind: FailureKind }

export type PrinterFetch = (path: string, init?: RequestInit) => Promise<Response>

/**
 * One verb over the printer's own connection: POST of the params to its
 * path (`server.muon.panel.keyboard_text` is /server/muon/panel/keyboard_text). Params are in the body only, never in a URL. Nothing
 * thrown or returned carries the text: a failed call is a kind, not a message.
 */
export async function callPrinter (fetchPrinter: PrinterFetch, path: string, params: Record<string, unknown>): Promise<SendResult> {
  let body: unknown
  try {
    const response = await fetchPrinter(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify(params)
    })
    body = await response.json().catch(() => null)
    if (!response.ok && !(isPlain(body) && 'error' in body)) return { ok: false, kind: response.status === 403 ? 'forbidden' : 'generic' }
  } catch {
    return { ok: false, kind: 'unreachable' }
  }
  if (!isPlain(body)) return { ok: false, kind: 'generic' }
  if (body.error !== undefined && body.error !== null) return { ok: false, kind: failureKind(body.error) }
  const result = body.result
  if (isPlain(result)) {
    if (result.ok === false) return { ok: false, kind: failureKind(result.error) }
    if (result.ok === true) return { ok: true }
  }
  // Moonraker answers "ok" for a call with nothing to report.
  return result === 'ok' ? { ok: true } : { ok: false, kind: 'generic' }
}

/** The keyboard's state as the printer reports it now, or null if closed or unreadable. */
export async function readPrinterKeyboard (fetchPrinter: PrinterFetch): Promise<{ keyboard: PanelKeyboard | null } | null> {
  try {
    const response = await fetchPrinter(PANEL_STATE_PATH, { cache: 'no-store' })
    if (!response.ok) return null
    return { keyboard: keyboardFromState(await response.json()) }
  } catch {
    return null
  }
}

export interface KeyboardSender {
  /** The whole field's text. Sent after the debounce; a newer text replaces an older one not yet sent. */
  setText (text: string): void;
  /** Sends any pending text now, then Done/Join. */
  submit (): Promise<SendResult>;
  /** Drops pending text (the page hid, or the keyboard closed). */
  cancel (): void;
}

export interface SenderOptions {
  k: string
  fetchPrinter: PrinterFetch
  /** Where the outcome of each send goes (status line). */
  onResult: (result: SendResult, what: 'text' | 'submit') => void
  debounceMs?: number
}

/**
 * Debounced, one call at a time, last text wins: a call in flight is never
 * overtaken by a newer one on the wire, and the newest text always goes last.
 */
export function createSender (opts: SenderOptions): KeyboardSender {
  const wait = opts.debounceMs ?? DEBOUNCE_MS
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending: string | null = null
  let inflight: Promise<SendResult | null> = Promise.resolve(null)
  let generation = 0

  const clear = () => {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  const flush = (): Promise<SendResult | null> => {
    clear()
    // A debounce may already have sent the edit. Its refusal still matters.
    if (pending === null) return inflight
    const text = pending
    pending = null
    const current = generation
    const run = inflight.then(async (): Promise<SendResult> => {
      if (current !== generation) return { ok: false, kind: 'closed' }
      const result = await callPrinter(opts.fetchPrinter, KEYBOARD_TEXT_PATH, { k: opts.k, text })
      if (current === generation) opts.onResult(result, 'text')
      return result
    })
    inflight = run
    return run
  }

  return {
    setText (text) {
      pending = text
      clear()
      timer = setTimeout(() => { flush().catch(() => {}) }, wait)
    },
    async submit () {
      const current = generation
      const run = flush().then(async (sent): Promise<SendResult> => {
        if (current !== generation) return { ok: false, kind: 'closed' }
        if (sent && !sent.ok) return sent
        const result = await callPrinter(opts.fetchPrinter, KEYBOARD_SUBMIT_PATH, { k: opts.k })
        if (current === generation) opts.onResult(result, 'submit')
        return result
      })
      inflight = run.then(() => null)
      return run
    },
    cancel () {
      generation++
      inflight = inflight.then(() => null)
      clear()
      pending = null
    }
  }
}

/** A page on the console (control.muon3d.com) reaches the printer through Muon3D; a printer-served page talks to its own origin. */
export function isHostedControl (hostname: string): boolean {
  const h = hostname.toLowerCase()
  return h === 'muon3d.com' || h.endsWith('.muon3d.com')
}

/**
 * Which of the account's printers is the one the QR names. `p` is the printer's
 * Iroh EndpointId. In the console's printer list (GET /v1/printers) a printer's
 * `id` is its EndpointId (muon-link-cloud store.rs `Printer.id`, and
 * `relay_admits` compares it with the dialled endpoint), so that is matched; an
 * `endpoint_id` field, if a console ever adds one, is matched first. Compared
 * case-insensitively. Returns the id Control dials it by, or null.
 */
export function printerIdForEndpoint (printers: ReadonlyArray<{ id: string, endpoint_id?: string | null }>, p: string): string | null {
  const want = p.toLowerCase()
  const byField = printers.find(x => typeof x.endpoint_id === 'string' && x.endpoint_id.toLowerCase() === want)
  if (byField) return byField.id
  return printers.find(x => x.id.toLowerCase() === want)?.id ?? null
}

/** Thrown by the hosted connect: why the console cannot carry this keyboard. */
export class NoRouteError extends Error {
  readonly why: 'signed_out' | 'not_in_list' | 'unreachable'
  constructor (why: 'signed_out' | 'not_in_list' | 'unreachable') {
    super(why)
    this.name = 'NoRouteError'
    this.why = why
  }
}
