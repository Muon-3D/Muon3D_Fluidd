/**
 * System › Restart or stop (KAN-1726, KAN-1972, KAN-13065): the rows, what
 * each says while it runs, and when one is refused. Pure, so the page and its
 * tests share the words. Asking the printer is in `printer-restart.ts`.
 */
import { currentAccount } from '@/services/muon-cloud/account-events'
import Vue from 'vue'
import { HEATER_HOT_WARN_C } from '@/services/heater'
import { policyRefusedText } from '@/services/managed-transport/refusal'
import { isTransportApiUrl, isWebTransportApiUrl } from '@/services/muon-cloud/origin'
import { PRODUCT_FULL } from '@/services/suite/product-name'

export type RestartRowId = 'klipper' | 'boards' | 'computer' | 'shutdown'

export interface RestartRow {
  id: RestartRowId
  title: string
  line: string
  button: string
  /** Seconds it usually takes, for the progress line. */
  eta: number
  danger?: boolean
}

export const RESTART_ROWS: RestartRow[] = [
  { id: 'klipper', title: 'Restart Klipper', line: "Reloads the printer's configuration. Back in about 10 s.", button: 'Restart', eta: 10 },
  { id: 'boards', title: 'Restart Klipper and the boards', line: 'After an error that says "firmware restart". Back in about 20 s.', button: 'Restart', eta: 20 },
  { id: 'computer', title: 'Restart', line: 'The whole printer restarts. It is away for 1 to 2 minutes and comes back by itself.', button: 'Restart…', eta: 120 },
  { id: 'shutdown', title: 'Shut down', line: 'It stays off until somebody switches it off and on at the printer.', button: 'Shut down…', eta: 0, danger: true }
]

export interface RestartLayout { main: RestartRow[], advanced: RestartRow[] }

/**
 * The rows this page offers (Jack, 23 Dec 2026): Restart and Shut down, and
 * under "Advanced" the two that restart only Klipper. In a container there is
 * no computer to restart (`canControlHost`), so the Klipper rows are all there is.
 */
export function restartLayout (canControlHost: boolean): RestartLayout {
  const advanced = RESTART_ROWS.filter(row => row.id === 'klipper' || row.id === 'boards')
  if (!canControlHost) return { main: advanced, advanced: [] }
  return { main: RESTART_ROWS.filter(row => !advanced.includes(row)), advanced }
}

/** The yes takes nothing this long after its question appears: a double press must not answer it. */
export const YES_WAITS_MS = 600

/** How long a yes stays good: it is sent within this, or not at all. */
export const YES_LASTS_MS = 3000

/** How long the printer may take to say whether an update is being written, within that. It is not waited for any longer. */
export const UPDATE_LOOK_MS = 2000

/** What `asked` says within `ms`, else `otherwise`. */
export async function within<T> (asked: Promise<T> | T, ms: number, otherwise: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([asked, new Promise<T>(resolve => { timer = setTimeout(() => resolve(otherwise), ms) })])
  } catch {
    return otherwise
  } finally {
    clearTimeout(timer)
  }
}

/** Both by the clock a press is stamped with (`event.timeStamp`), which nobody can set back. */
export function yesInTime (yesAt: number, now = performance.now()): boolean {
  return now - yesAt <= YES_LASTS_MS
}

export const ANSWER_TOO_LATE = 'Nothing was sent: the answer came too late. Press it again.'

/** A restart asked for one printer, on the System page of another. */
export const ANOTHER_PRINTER = 'This is another printer now. Nothing was sent. To restart this one, choose Restart here.'

/** The System page did not open, or the way to it did not load. Here so that the typed-commands mixin can say it without loading that way. */
export const SYSTEM_NOT_OPENED = `${PRODUCT_FULL} couldn't open the System page. Try again.`

/** The stop was pressed while the System page loaded: the page stays where it is (KAN-15204). */
export const STOP_PRESSED = 'Nothing was sent. The emergency stop was pressed.'

/** Another printer or account was opened while the System page loaded. */
export const PRINTER_CHANGED = 'Not sent. The selected printer or account changed. Try again.'

/** A restart asked for longer ago than the System page waits for it: never asked about late, but said. */
export const ASKED_TOO_LATE = 'That took too long. Nothing was sent. Choose Restart again.'

/** Said instead of what is lost when it isn't known whether a print is on the printer. */
export const UNKNOWN_PRINT_WARNING = "We can't tell if it's printing. A print would stop and couldn't be resumed."

export const BUSY_WARNING = "The printer is busy. What it's doing now stops."

/** A hot printer's shut down waits for what it is doing: the cooling wait does. */
export const BUSY_COOLING_WARNING = 'The printer is busy. It shuts down once it has finished and the nozzle has cooled.'

export const HEATING_WARNING = 'The heaters are on. They turn off.'

export const UPDATE_STOPS_WARNING = 'An update is being installed. Shutting down stops it, and it has to start again later.'

/** A nozzle that is hot, or set to be: at the yes it may be, though the question was asked before. */
function hotNozzle (temp: number | null, target: number | null): string {
  if (temp !== null && needsCooling(temp)) return `The nozzle is still at ${Math.round(temp)} °C.`
  return target !== null && needsCooling(target) ? `The nozzle is heating to ${Math.round(target)} °C.` : ''
}

/** A restart's line for that nozzle: its fan stops with Klipper, whichever of them restarts. */
export function hotRestartLine (temp: number | null, what = 'the printer', target: number | null = null): string {
  const nozzle = hotNozzle(temp, target)
  return nozzle && `${nozzle} Its cooling fan can stop while ${what} restarts.`
}

/** The same for switching it off before it has cooled. */
export function hotShutdownLine (temp: number | null, target: number | null = null): string {
  const nozzle = hotNozzle(temp, target)
  return nozzle && `${nozzle} Its cooling fan can stop when the printer shuts down.`
}

/** What tells one print from another: its file, how long it has run (s), and when that was read (ms, as `performance.now`). */
export interface PrintMark { file: string | null, ran: number | null, at: number }

/** The time held can be this old before the page notices that nothing arrives any more (over Bluetooth, the slowest). */
const PRINT_LAG_S = 60

/** The same file can be started again: that print has run for less than the first would have by now. Paused or not, its time goes on. */
export function samePrint (then: PrintMark, now: PrintMark): boolean {
  if (then.file !== now.file) return false
  if (then.ran === null || now.ran === null) return true
  return now.ran >= then.ran && now.ran >= then.ran + (now.at - then.at) / 1000 - PRINT_LAG_S
}

/** What goes on at the printer, as far as a question speaks of it. */
export interface GoingOn {
  print: boolean
  /** It can't be told whether a print is on. */
  printUnknown: boolean
  mark: PrintMark
  /** Klipper is running something, a print or not. */
  busy: boolean
  /** The nozzle is hot. */
  hot: boolean
  /** A heater is set. */
  heating: boolean
  heatUnknown: boolean
}

/**
 * A yes is for what its question said. Null when that still covers what is going on, otherwise why nothing is sent.
 * A question about a print, known or only possible, said that it is lost: its heat and its motion are part of that, also
 * when it has ended since, because less is lost then.
 */
export function notSaid (said: GoingOn, now: GoingOn): 'unseen' | 'otherPrint' | 'started' | null {
  if (now.printUnknown && !said.printUnknown) return 'unseen'
  if (now.print && (said.print || (said.printUnknown && said.mark.file)) && !samePrint(said.mark, now.mark)) return 'otherPrint'
  if (said.print || said.printUnknown) return null
  const started = now.print || (now.busy && !said.busy) ||
    (!said.heatUnknown && ((now.hot && !said.hot) || (now.heating && !said.heating)))
  return started ? 'started' : null
}

/** A restart or shut down during a print stops it: what the question says. */
export function printStopWarning (file: string | null, progress: number | null): string {
  const what = file ? file.replace(/\.gcode$/i, '') : 'The print'
  const at = progress !== null && Number.isFinite(progress) ? ` at ${Math.round(progress * 100)}%` : ''
  return `${what} stops${at} and can't be resumed. The heaters turn off.`
}

export type RunPhase = 'running' | 'back' | 'failed' | 'cooling'

export interface RowRun {
  phase: RunPhase
  title: string
  line: string
  startedAt: number
}

/** "took 8 s", "took 1 min 12 s". */
export function took (ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000))
  if (s < 60) return `took ${s} s`
  return `took ${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`
}

export function clock (at: number): string {
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function runningLine (eta: number): string {
  if (eta >= 60) return `Usually ${Math.round(eta / 60)}–${Math.round(eta / 60) + 1} min. This page reconnects by itself.`
  return `Usually ${eta} s. Controls come back when it answers.`
}

/** The hotend's line in the Shut down confirm (open question 1, recommended answer). */
export function shutdownHeatLine (temp: number | null): string {
  if (temp === null || !Number.isFinite(temp)) return ''
  const t = Math.round(temp)
  // Match heater.ts: at the threshold itself the hotend is still hot.
  if (temp < HEATER_HOT_WARN_C) return `Hotend is ${t} °C: safe to shut down.`
  return `Hotend is ${t} °C: the fan cools it below ${HEATER_HOT_WARN_C} °C first, then it shuts down, so heat doesn't creep up the heatsink.`
}

export function needsCooling (temp: number | null): boolean {
  return temp !== null && Number.isFinite(temp) && temp >= HEATER_HOT_WARN_C
}

/** Moonraker has no Stop (it is this page); Muon link has none while this page reaches the printer through it. */
export function canStopService (name: string, away: boolean): boolean {
  const n = name.toLowerCase()
  if (n.includes('moonraker')) return false
  if (away && (n.includes('link') || n.includes('iroh'))) return false
  return true
}

/** The log a program writes, when there is one to download. */
export function serviceLog (name: string): string | null {
  const n = name.toLowerCase()
  if (n === 'klipper') return 'klippy.log'
  if (n === 'moonraker') return 'moonraker.log'
  if (n.includes('crowsnest')) return 'crowsnest.log'
  return null
}

/**
 * The computer was shut down from here: until it answers again, the page
 * and the printer chip say "Off", not "Offline" or "Disconnected".
 */
export const hostPower = Vue.observable({
  offAt: null as number | null,
  /** Asked for outside the System page (KAN-13065); see `askOnSystemPage`. */
  asked: null as { id: RestartRowId, printer: string | null, key: string | null, at: number } | null,
  /** The connection this printer refused a restart or shut down over (the way and the printer), or null. */
  refusedOn: null as string | null,
  /** A restart or shut down of the printer at this address is being waited for, until then at the latest; see `printerAwaited`. */
  awaited: null as { apiUrl: string, until: number, wentAway: boolean } | null,
  /** A shut down that waited for the printer to cool and was never sent; see `keepUnsent`. */
  unsent: null as { slug: string, line: string, at: number } | null
})

/** As long as somebody may still believe that the printer switches itself off. */
export const UNSENT_SAID_MS = 10 * 60_000

/**
 * The wait for a shut down is over and nothing was sent. The page that says so is put together afresh when the printer has
 * to be opened again, so it is kept here, and that printer's next System page says it as well (KAN-14142).
 */
export function keepUnsent (slug: string | null, line: string, at = Date.now()) {
  hostPower.unsent = slug ? { slug, line, at } : null
}

/** What that printer's page still has to say of it. */
export function unsentLine (isIt: (slug: string) => boolean, now = Date.now()): string | null {
  const kept = hostPower.unsent
  return kept && now - kept.at < UNSENT_SAID_MS && isIt(kept.slug) ? kept.line : null
}

/** A restart asked for from a page is waited for: the printer goes away and comes back by itself. */
export function awaitPrinter (apiUrl: string, until: number) {
  hostPower.awaited = { apiUrl, until, wentAway: hostPower.awaited?.apiUrl === apiUrl && hostPower.awaited.wentAway }
}

export function awaitPrinterOver () {
  hostPower.awaited = null
}

/**
 * Whether the printer at `apiUrl` is away because somebody asked for it. The page then waits with its own reconnecting:
 * opening the printer anew would take the notice and what has been typed from it (KAN-14142). Over once it is back.
 */
export function printerAwaited (apiUrl: string, connected: boolean, now = Date.now()): boolean {
  const plan = hostPower.awaited
  if (!plan || plan.apiUrl !== apiUrl) return false
  if (!connected) plan.wentAway = true
  if (now > plan.until || (connected && plan.wentAway)) hostPower.awaited = null
  return !!hostPower.awaited
}

/**
 * The System page opens and asks: there is one place that restarts a printer or shuts it down, with one rule. `printer`: the
 * open one's name in addresses, which this is meant for. `key`: with no name yet, what `openPrinterKey` says of it.
 */
export function askOnSystemPage (id: RestartRowId, printer: string | null, at = Date.now(), key: string | null = null) {
  hostPower.asked = { id, printer, key, at }
}

/**
 * What tells for certain which printer is open, for one with no name in addresses yet; null when nothing does. An
 * address does, with the printer's id where one is known: another printer can take the same address. Bluetooth and
 * Muon3D share one placeholder, and so do all WebTransport sessions: there the printer's id is needed.
 */
export function openPrinterKey (apiUrl: unknown, cloudId: string | null | undefined, wtId: string | null | undefined, lanId: string | null = null): string | null {
  if (typeof apiUrl !== 'string' || !apiUrl) return null
  if (!isTransportApiUrl(apiUrl)) return lanId ? `${apiUrl}|${lanId}` : apiUrl
  const id = isWebTransportApiUrl(apiUrl) ? wtId : cloudId
  return id ? `${apiUrl}|${id}` : null
}

/**
 * The same printer by `openPrinterKey`: the same key, or the same plain address where no id was known when it was asked
 * for and one has been learned since. A known id that differs is another printer.
 */
const sameOpenPrinter = (asked: string, now: string | null): boolean =>
  !!now && (asked === now || (!asked.includes('|') && now.startsWith(`${asked}|`)))

/**
 * What was asked for, once. Null when nothing was. `'late'` when the page opens later than 10 s after it: no question
 * then, it is only said. `'another'` when it was meant for another printer than the one open here.
 */
export function takeAsked (isIt: (printer: string) => boolean, now = Date.now(), key: string | null = null): RestartRowId | 'another' | 'late' | null {
  const asked = hostPower.asked
  hostPower.asked = null
  if (!asked) return null
  if (now - asked.at >= 10_000) return 'late'
  const meant = asked.printer ? isIt(asked.printer) : !!asked.key && sameOpenPrinter(asked.key, key)
  return meant ? asked.id : 'another'
}

/**
 * Said instead of Restart and Shut down when the printer does not take them over this connection.
 * Over Bluetooth or Muon3D the person is not on the printer's network, so its Wi-Fi is a way that works. Over
 * WebTransport they are on it already: what works there is the printer itself, or Control opened at its own address.
 */
export const atPrinterLine = (way: 'plain' | 'managed' | 'wt'): string =>
  way === 'wt' ? `At the printer, or open ${PRODUCT_FULL} at its own address` : 'At the printer or on its Wi-Fi'

/** The printer refused a restart or shut down over `connection`: it is not offered there again. */
export function markHostRefused (connection: string) {
  hostPower.refusedOn = connection
}

/**
 * The key a refusal is kept under: the address placeholder, the printer and the route really in use. Bluetooth and
 * Muon3D share one placeholder, so a refusal on one must not stand for the other.
 */
export const hostConnectionKey = (apiUrl: unknown, printerId: string | null | undefined, route: string): string =>
  `${apiUrl}|${printerId ?? ''}|${route}|${currentAccount().id ?? ''}`

/** The route changed: what one route refused is forgotten. */
export function syncHostRefusal (key: string) {
  if (hostPower.refusedOn !== null && hostPower.refusedOn !== key) hostPower.refusedOn = null
}

/** True for a refusal that is the printer saying no (not a printer that did not answer). */
export const isRefusal = (error: { code?: number, message?: string } | undefined): boolean =>
  error?.code === 401 || error?.code === 403 || policyRefusedText(error?.message)

export function markHostOff (at = Date.now()) {
  hostPower.offAt = at
}

export function clearHostOff () {
  hostPower.offAt = null
}
