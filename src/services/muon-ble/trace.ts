/**
 * The steps of opening a printer over Bluetooth, for a person to read in the browser's console (KAN-13413): what each step
 * was, when, how long it took, and the browser's own name for what went wrong. Off unless asked for: `?bluetooth-trace` in
 * the address, for this tab, or `muon.ble.trace` = `1` in localStorage. `muonBluetoothTrace()` in the console gives them as
 * one text. No address, key or id is ever in a line.
 */
const KEY = 'muon.ble.trace'
const KEPT = 400

const lines: string[] = []
let start = 0
let on: boolean | null = null

function enabled (): boolean {
  if (on !== null) return on
  on = false
  try {
    if (new URLSearchParams(window.location.search).has('bluetooth-trace')) sessionStorage.setItem(KEY, '1')
    on = sessionStorage.getItem(KEY) === '1' || localStorage.getItem(KEY) === '1'
  } catch { /* no storage: the address alone says so */
    on = typeof window !== 'undefined' && /[?&]bluetooth-trace\b/.test(window.location.search)
  }
  if (on) Object.assign(window, { muonBluetoothTrace: () => lines.join('\n') })
  return on
}

/** An error as a line shows it: the browser's name for it, then its words. */
export function errorWords (error: unknown): string {
  const e = error as { name?: string, message?: string, kind?: string } | null
  return [e?.name, e?.kind && `(${e.kind})`, e?.message ?? String(error)].filter(Boolean).join(' ').replace(/[0-9a-f]{16,}/gi, '…')
}

/** One step. `fresh`: a press, from which the times are counted. */
export function bluetoothStep (step: string, detail = '', fresh = false): void {
  if (!enabled()) return
  const now = performance.now()
  if (fresh || !start) start = now
  const line = `${String(Math.round(now - start)).padStart(6)} ms  ${step}${detail ? `: ${detail}` : ''}`
  lines.push(line)
  if (lines.length > KEPT) lines.shift()
  // Control's log keeps such lines from the console of a released page (consola, which leaves the browser's own as `__info`).
  // eslint-disable-next-line no-console
  const say = (console as unknown as { __info?: typeof console.info }).__info ?? console.info
  say.call(console, `[bluetooth] ${line}`)
}

/** `work`, with its start, its end and how long it took. */
export async function bluetoothTimed<T> (step: string, work: Promise<T>): Promise<T> {
  if (!enabled()) return work
  const at = performance.now()
  const took = () => `after ${Math.round(performance.now() - at)} ms`
  bluetoothStep(step, 'started')
  try {
    const value = await work
    bluetoothStep(step, `done ${took()}`)
    return value
  } catch (error) {
    bluetoothStep(step, `FAILED ${took()}: ${errorWords(error)}`)
    throw error
  }
}

/** What a request or an answer weighs on the radio, which carries a few kilobytes a second. Names only: no file, no query. */
export function bluetoothWeight (what: string, name: string, bytes: number): void {
  if (enabled()) bluetoothStep(what, `${name.split('?')[0].replace(/(\/server\/files\/\w+)\/.*/, '$1/…')}, ${bytes} bytes`)
}

/** What a message on the live connection is: the method it names, or the answer to one. */
export function bluetoothMessage (what: string, text: string): void {
  if (!enabled() || (what === 'heard' && text.length < 800)) return
  const method = /"method"\s*:\s*"([\w.]+)"/.exec(text.slice(0, 400) + text.slice(-200))?.[1]
  bluetoothStep(`live connection, ${what}`, `${method ?? `answer ${/"id"\s*:\s*(\d+)/.exec(text.slice(0, 60) + text.slice(-60))?.[1] ?? ''}`}, ${text.length} bytes`)
}

// Read as the page loads: the address loses its question mark when the page moves on.
if (typeof window !== 'undefined') enabled()

/** For tests: as a new page. */
export function resetBluetoothTrace (): void {
  lines.splice(0)
  start = 0
  on = null
}
