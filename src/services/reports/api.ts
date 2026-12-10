/**
 * Manual reports (E07 SPEC 5.1.7 and 3.1.1): one JSON POST to the console's `/v1/reports`, then, with printer logs on,
 * the gzipped bundle by `PUT`. Console calls live here and in `auto.ts` and nowhere else in Control's reports.
 */
import { cloudBaseUrl, cloudSessionAllowed, refreshOutcome, storedToken } from '@/services/muon-cloud/api'
import { currentAccount } from '@/services/muon-cloud/account-events'
import { signatureOf } from './signature'
import { tail } from './console-ring'
import { clientEnv, controlChannel, controlVersion, platformString, printerFirmware } from './env'
import { buildBundle, type PrinterRef } from './logs'

export const POST_TIMEOUT_MS = 15_000
export const PUT_TIMEOUT_MS = 60_000
export const MAX_NOTE_CHARS = 2000

export interface ReportInput {
  area: string;
  err?: unknown;
  /** Overrides what `signatureOf(area, err)` would make (a recovery incident names its own). */
  signature?: string;
  error?: string;
  note: string;
  printer?: PrinterRef | null;
  includeLogs: boolean;
  /** The console lines the sheet showed, sent as they were shown. Default: the ring now. */
  consoleTail?: string[];
  /** The route's template, `/:printer/preview`: never the address with the printer's name in it. */
  route?: string;
  /** Whether the sheet showed "Sending as ...": what it listed is what is sent. Default: the state now. */
  signedIn?: boolean;
  /** The account id the sheet showed. If the signed-in account is another one by the time of sending, nothing is attached. */
  accountId?: string | null;
}

export interface ReportSent {
  number: string;
  /** The logs could not be attached; the report itself is filed. */
  logsFailed: boolean;
}

/** A report that did not go: what the sheet shows. */
export class ReportError extends Error {
  constructor (
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly requestId?: string,
    /** From a 429: seconds until the network may try again. */
    readonly retryAfterS?: number
  ) {
    super(message)
  }
}

export interface ManualBody {
  kind: 'manual';
  surface: 'control';
  version: string;
  platform: string;
  channel: 'beta' | 'stable';
  signature: string;
  error: string;
  console_tail: string[];
  env: Record<string, string>;
  note?: string;
  printer_id?: string;
  attach_account: boolean;
  bundle?: { bytes: number };
}

const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max) : text)

/** What a report from the menu (no error) says in place of one. */
export const NO_ERROR = { name: 'Error', message: 'Report sent without an error' }

export function signedIn (): boolean {
  return cloudSessionAllowed() && currentAccount().signedIn && storedToken() !== null
}

/** The `env` object of a report: only the keys the console keeps, each at most 64 characters. */
export function reportEnv (route?: string): Record<string, string> {
  const e = clientEnv()
  const env: Record<string, string> = { browser: e.browser, os: e.os }
  if (e.gpu) env.gpu = e.gpu
  const fw = printerFirmware()
  if (fw) env.printer_fw = fw
  if (route) env.route = route
  for (const k of Object.keys(env)) env[k] = cut(env[k], 64)
  return env
}

/** The body of shape 2, as the sheet lists it and the console takes it. `bundleBytes` is known only after the logs. */
export function buildManual (input: ReportInput, attachAccount: boolean, bundleBytes?: number): ManualBody {
  const made = input.signature && input.error
    ? { signature: input.signature, error: input.error }
    : signatureOf(input.area, input.err ?? NO_ERROR)
  const note = input.note.trim()
  const body: ManualBody = {
    kind: 'manual',
    surface: 'control',
    version: cut(controlVersion(), 64),
    platform: cut(platformString(), 64),
    channel: controlChannel(),
    signature: cut(made.signature, 256),
    error: cut(made.error, 2000),
    console_tail: input.consoleTail ?? tail(),
    env: reportEnv(input.route),
    attach_account: attachAccount
  }
  if (note) body.note = cut(note, MAX_NOTE_CHARS)
  if (attachAccount && input.printer?.id) body.printer_id = input.printer.id
  if (bundleBytes) body.bundle = { bytes: bundleBytes }
  return body
}

function withTimeout (ms: number, signal?: AbortSignal): { signal: AbortSignal, done: () => void } {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  const forward = () => controller.abort()
  signal?.addEventListener('abort', forward, { once: true })
  if (signal?.aborted) controller.abort()
  return {
    signal: controller.signal,
    done: () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', forward)
    }
  }
}

async function errorOf (response: Response): Promise<ReportError> {
  let body: Record<string, unknown> = {}
  try {
    const parsed = JSON.parse(await response.text())
    if (parsed && typeof parsed === 'object') body = parsed
  } catch { /* not JSON */ }
  const header = Number(response.headers.get('retry-after'))
  const retry = typeof body.retry_after_s === 'number' ? body.retry_after_s : (Number.isFinite(header) && header > 0 ? header : undefined)
  const id = typeof body.request_id === 'string' ? body.request_id : (response.headers.get('x-request-id') ?? undefined)
  return new ReportError(`The console answered ${response.status}.`, response.status, typeof body.code === 'string' ? body.code : undefined, id, retry)
}

async function post (body: ManualBody, token: string | null, signal?: AbortSignal): Promise<Response> {
  const t = withTimeout(POST_TIMEOUT_MS, signal)
  try {
    return await fetch(`${cloudBaseUrl()}/v1/reports`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      credentials: 'omit',
      signal: t.signal
    })
  } catch {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    throw new ReportError('The Muon3D service could not be reached.', 0)
  } finally {
    t.done()
  }
}

/**
 * Files a manual report. With `includeLogs` and a printer, the bundle is built first (its size is part of the
 * request) and uploaded once the console has answered with a number. A logs failure never fails the report.
 */
export async function sendReport (input: ReportInput, signal?: AbortSignal): Promise<ReportSent> {
  let wantsAccount = input.signedIn ?? signedIn()
  if (wantsAccount && input.accountId !== undefined && currentAccount().id !== input.accountId) wantsAccount = false
  let logsFailed = false
  let gz: Uint8Array | null = null
  if (input.includeLogs && input.printer) {
    const bundle = await buildBundle(input.printer, signal)
    if (bundle) {
      logsFailed = bundle.logsFailed
      if (bundle.gz.length) gz = bundle.gz
    }
  }

  let token = wantsAccount ? storedToken() : null
  let attach = wantsAccount
  let response = await post(buildManual(input, attach, gz?.length), token, signal)
  if (response.status === 401 && token) {
    // The session lapsed: refresh it once, and if it cannot be, send the report without the account.
    if ((await refreshOutcome()) === 'ok' && storedToken()) {
      token = storedToken()
    } else {
      token = null
      attach = false
    }
    response = await post(buildManual(input, attach, gz?.length), token, signal)
  }
  if (response.status !== 201) throw await errorOf(response)

  const answer = await response.json() as { number?: string, bundle_upload?: { url: string, token: string } | null }
  if (typeof answer.number !== 'string') throw new ReportError('The console sent an unreadable answer.', response.status)
  if (gz && answer.bundle_upload) {
    if (!(await putBundle(answer.bundle_upload, gz, signal))) logsFailed = true
  } else if (gz) {
    logsFailed = true
  }
  return { number: answer.number, logsFailed }
}

/**
 * The console's upload address resolved against its own base, or null: it must stay on the console's origin and under
 * `/v1/` once the URL parser has resolved dot segments (so `/v1/%2e%2e/x` is refused).
 */
export function uploadUrl (url: unknown): string | null {
  if (typeof url !== 'string' || !url.startsWith('/v1/') || /[\s\\]/.test(url)) return null
  try {
    const base = new URL(cloudBaseUrl())
    const resolved = new URL(url, base)
    return resolved.origin === base.origin && resolved.pathname.startsWith('/v1/') ? resolved.href : null
  } catch {
    return null
  }
}

export async function putBundle (upload: { url: string, token: string }, gz: Uint8Array, signal?: AbortSignal): Promise<boolean> {
  const target = uploadUrl(upload.url)
  if (!target) {
    console.warn('[reports] E_LOGS_UPLOAD_URL')
    return false
  }
  const t = withTimeout(PUT_TIMEOUT_MS, signal)
  try {
    const response = await fetch(target, {
      method: 'PUT',
      headers: { 'content-type': 'application/gzip', 'x-muon-upload-token': upload.token },
      body: gz,
      credentials: 'omit',
      signal: t.signal
    })
    if (response.status === 204) return true
  } catch {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  } finally {
    t.done()
  }
  console.warn('[reports] E_LOGS_FETCH')
  return false
}
