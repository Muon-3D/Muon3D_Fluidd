/**
 * Whether a Klipper restart would stop anything (KAN-15328). The System page asks its Klipper question by this, and the
 * config editor's "Save and restart" sends by it without that page, so there is one copy of it.
 */
import type { Heater } from '@/store/printer/types'
import { heatersHot, printerAtWork } from '@/services/updates/after-print'

/** A halted Klipper (error or shutdown). */
export const klipperHalted = (klippyState: unknown): boolean =>
  ['error', 'shutdown'].includes(String(klippyState ?? '').toLowerCase())

/** Nothing arrives from the printer any more, and the connection isn't given up yet: what is sent now may get there much later. */
export const silentIn = (state: any): boolean => !!state?.socket?.stalled

/**
 * The printer is connected and heard, so what is sent now arrives now: the System page sends nothing otherwise, and
 * neither does the config editor, which would leave a restart waiting in a silent connection (KAN-15328).
 */
export function heardIn (store: { state: any, getters: any }): boolean {
  return !!store.getters['socket/getConnectionState'] && !silentIn(store.state)
}

/** The printer doesn't report by itself yet: what is held is a first picture, or from before. */
export const notReportingIn = (state: any): boolean => state?.socket?.acceptingNotifications === false

/**
 * It isn't known whether a print is on the printer: what is held of it is missing, or from before the connection dropped.
 * A Klipper that has halted runs no print: what it was printing is lost already, so that is known, and the restart that
 * clears it asks nothing about a print.
 */
export function printUnknownOf (klippyReady: boolean, halted: boolean, notReporting: boolean, printer: any): boolean {
  if (!klippyReady) return !halted
  return notReporting || !!printer?.readingsStale || !printer?.print_stats?.state
}

/** A print is known to be running or paused. A halted Klipper's page still holds one; it runs no more. */
export const printNowOf = (klippyReady: boolean, printUnknown: boolean, printingOrPaused: boolean): boolean =>
  klippyReady && !printUnknown && printingOrPaused

/** Klipper is running something, a print or not: the rule updates use. Only a Klipper that is ready says so. */
export const atWorkOf = (klippyReady: boolean, printerState: string, printer: any): boolean =>
  klippyReady && printerAtWork(printerState, printer?.print_stats?.state ?? '', printer?.idle_timeout?.state ?? '')

/** A heater is on or still hot, by the same rule. */
export const hotNowOf = (klippyReady: boolean, heaters: Heater[] | undefined): boolean =>
  klippyReady && heatersHot(heaters ?? [])

/**
 * Klipper was ready at the press and is halted at the sending: somebody else's stop, or a fault, came in between, and
 * nothing is sent by itself. One that was halted already at the press is what the restart is there to clear.
 */
export function haltedSincePress (readyAtPress: boolean, store: { state: any }): boolean {
  const info = store.state.server?.info
  const halted = klipperHalted(info?.klippy_state) || info?.klippy_state === 'disconnected' || info?.klippy_connected === false
  return readyAtPress && halted
}

export interface RestFacts {
  /** A print would be lost, or might be. */
  printAtStake: boolean
  atWork: boolean
  hotNow: boolean
}

/** Nothing would be stopped: a Klipper restart needs no question of its own. */
export const klipperRestartAtRest = (facts: RestFacts): boolean => !facts.printAtStake && !facts.atWork && !facts.hotNow

/** The facts as the store holds them now, read the way the System page reads them. */
export function restFactsFrom (store: { state: any, getters: any }): RestFacts {
  const klippyReady = !!store.getters['printer/getKlippyReady']
  const printerState = String(store.getters['printer/getPrinterState'] ?? '')
  const printer = store.state.printer?.printer
  const printUnknown = printUnknownOf(klippyReady, klipperHalted(store.state.server?.info?.klippy_state), notReportingIn(store.state), printer)
  const printing = ['printing', 'paused'].includes(printerState.toLowerCase())
  return {
    printAtStake: printUnknown || printNowOf(klippyReady, printUnknown, printing),
    atWork: atWorkOf(klippyReady, printerState, printer),
    hotNow: hotNowOf(klippyReady, store.getters['printer/getHeaters'])
  }
}
