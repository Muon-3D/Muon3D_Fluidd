/**
 * The printer logs of a manual report (E07 SPEC 5.1.7): the end of `klippy.log` and `moonraker.log`, fetched through
 * Control's own printer client, redacted line by line, packed as a tar and gzipped in the browser. When the pre-fault
 * buffer holds a snapshot for this printer it goes in as a third entry, `prefault.json`, in the same bundle.
 */
import { httpClientActions } from '@/api/httpClientActions'
import { redact } from './redact'
import { lastPrefault, prefaultBytes, prefaultJson, type PrefaultSnapshot } from './prefault'

export const KLIPPY_TAIL_BYTES = 2 * 1024 * 1024
export const MOONRAKER_TAIL_BYTES = 512 * 1024
export const LOGS_FETCH_TIMEOUT_MS = 20_000
export const BUNDLE_MAX_BYTES = 10 * 1024 * 1024

export interface TarEntry {
  name: string;
  data: Uint8Array;
}

const encoder = new TextEncoder()

function octal (value: number, width: number): string {
  return value.toString(8).padStart(width - 1, '0') + '\0'
}

function writeAscii (block: Uint8Array, offset: number, text: string) {
  for (let i = 0; i < text.length; i++) block[offset + i] = text.charCodeAt(i) & 0xff
}

/** A plain ustar archive: one 512-byte header and the data padded to 512 per entry, then two empty blocks. */
export function tar (entries: TarEntry[], mtime: number = Math.floor(Date.now() / 1000)): Uint8Array {
  const parts: Uint8Array[] = []
  for (const entry of entries) {
    const header = new Uint8Array(512)
    writeAscii(header, 0, entry.name.slice(0, 99))
    writeAscii(header, 100, octal(0o644, 8))
    writeAscii(header, 108, octal(0, 8))
    writeAscii(header, 116, octal(0, 8))
    writeAscii(header, 124, octal(entry.data.length, 12))
    writeAscii(header, 136, octal(mtime, 12))
    writeAscii(header, 148, '        ')
    header[156] = 0x30
    writeAscii(header, 257, 'ustar\0')
    writeAscii(header, 263, '00')
    let sum = 0
    for (const b of header) sum += b
    writeAscii(header, 148, sum.toString(8).padStart(6, '0') + '\0 ')
    parts.push(header, entry.data)
    const pad = (512 - (entry.data.length % 512)) % 512
    if (pad) parts.push(new Uint8Array(pad))
  }
  parts.push(new Uint8Array(1024))
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** gzip with the browser's own `CompressionStream`. */
export async function gzip (bytes: Uint8Array): Promise<Uint8Array> {
  const source = new ReadableStream<Uint8Array>({
    start (controller) {
      controller.enqueue(bytes)
      controller.close()
    }
  })
  const reader = source.pipeThrough(new CompressionStream('gzip')).getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}

/** A log line is cut here before it is redacted: the redaction rules never run over a megabyte-long line. */
export const LOG_LINE_MAX = 8 * 1024

/** Redacts a log's text line by line. A tail that starts mid-line loses that first partial line. */
export function redactLog (text: string, partialStart: boolean): string {
  const lines = text.split('\n')
  if (partialStart && lines.length > 1) lines.shift()
  return lines.map(line => redact(line.length > LOG_LINE_MAX ? line.slice(0, LOG_LINE_MAX) : line)).join('\n')
}

export interface PrinterRef {
  id: string | null;
  name: string;
  apiUrl: string;
}

const trimSlash = (url: string | undefined): string => (url ?? '').replace(/\/+$/, '')

/** The printer's API address, or an error when it is not the printer Control is connected to (its credentials go there). */
function printerBase (printer: PrinterRef): string {
  const base = trimSlash(printer.apiUrl)
  if (!base || base !== trimSlash(httpClientActions.defaults.baseURL)) throw new Error('E_LOGS_PRINTER')
  return base
}

async function tailOf (printer: PrinterRef, path: string, bytes: number, signal: AbortSignal): Promise<Uint8Array> {
  const response = await httpClientActions.get<ArrayBuffer>(`/server/files/logs/${path}`, {
    baseURL: printerBase(printer),
    headers: { Range: `bytes=-${bytes}` },
    responseType: 'arraybuffer',
    signal,
    timeout: LOGS_FETCH_TIMEOUT_MS,
    validateStatus: status => status === 200 || status === 206
  })
  let data = new Uint8Array(response.data)
  // A printer that ignored the range sent the whole file: keep the end.
  const partial = response.status === 206 || data.length > bytes
  if (data.length > bytes) data = data.slice(data.length - bytes)
  const text = new TextDecoder().decode(data)
  return encoder.encode(redactLog(text, partial && data.length >= bytes))
}

export interface Bundle {
  gz: Uint8Array;
  /** The log files could not be fetched (the pre-fault snapshot may still be in). */
  logsFailed: boolean;
  /** Whether `prefault.json` is in it. */
  prefault: boolean;
}

/**
 * Builds the bundle. 20 s for the whole fetch, and `signal` aborts it (the sheet closing). Never throws for a printer
 * that does not answer: `logsFailed` says so. Returns null when there is nothing to send at all.
 */
export async function buildBundle (printer: PrinterRef, signal?: AbortSignal): Promise<Bundle | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), LOGS_FETCH_TIMEOUT_MS)
  const forward = () => controller.abort()
  signal?.addEventListener('abort', forward, { once: true })
  const entries: TarEntry[] = []
  let logsFailed = false
  try {
    const [klippy, moonraker] = await Promise.all([
      tailOf(printer, 'klippy.log', KLIPPY_TAIL_BYTES, controller.signal),
      tailOf(printer, 'moonraker.log', MOONRAKER_TAIL_BYTES, controller.signal)
    ])
    entries.push({ name: 'klippy.log', data: klippy }, { name: 'moonraker.log', data: moonraker })
  } catch {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    logsFailed = true
    console.warn('[reports] E_LOGS_FETCH')
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', forward)
  }
  const snap = lastPrefault(printer.apiUrl)
  if (snap) entries.push({ name: 'prefault.json', data: encoder.encode(prefaultJson(snap)) })
  if (!entries.length) return logsFailed ? { gz: new Uint8Array(0), logsFailed, prefault: false } : null
  const gz = await gzip(tar(entries))
  if (gz.length > BUNDLE_MAX_BYTES) return { gz: new Uint8Array(0), logsFailed: true, prefault: false }
  return { gz, logsFailed, prefault: !!snap }
}

interface ListedFile {
  path?: string;
  size?: number;
}

/**
 * What "Include printer logs" would send, in bytes: the two logs (capped at what is fetched) and the pre-fault
 * snapshot. Null when the printer does not say.
 */
export async function logsSize (printer: PrinterRef, snap: PrefaultSnapshot | null = lastPrefault(printer.apiUrl)): Promise<number | null> {
  try {
    const response = await httpClientActions.get<{ result?: ListedFile[] }>('/server/files/list?root=logs', { baseURL: printerBase(printer), timeout: 8000 })
    const files = response.data?.result ?? []
    const size = (name: string, cap: number) => Math.min(files.find(f => f.path === name)?.size ?? 0, cap)
    const total = size('klippy.log', KLIPPY_TAIL_BYTES) + size('moonraker.log', MOONRAKER_TAIL_BYTES)
    return total + (snap ? prefaultBytes(snap) : 0)
  } catch {
    return null
  }
}

/** "about 2 MB": to the nearest MB at or above 1 MB, else KB. */
export function formatBytes (bytes: number): string {
  if (bytes >= 1024 * 1024) return `${Math.round(bytes / (1024 * 1024))} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}
