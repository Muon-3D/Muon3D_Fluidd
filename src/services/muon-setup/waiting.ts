/**
 * A printer that is new takes nothing but its set-up. It says so in every answer to anything else:
 *
 * - `nobody_pressed_yet`: nobody has pressed its knob since it was new. Also after the set-up, until the first press.
 * - `setup_not_finished`: its set-up is not through. Until then it can be looked at, and set up.
 *
 * Neither is an error. Control goes to the printer's set-up by itself, and says nothing in red: this file is where the
 * answers come together and where the way there starts. Nothing is asked of the printer for it.
 */
import type VueRouter from 'vue-router'
import type { RawLocation } from 'vue-router'
import Vue from 'vue'
import { isUndecidedState, type SetupState } from './types'

export type NotYet = 'nobody_pressed_yet' | 'setup_not_finished'

const REASONS: readonly string[] = ['nobody_pressed_yet', 'setup_not_finished']

/** The reason in a refusal: beside `error` in an HTTP answer, in the error's `data` over the WebSocket. */
export function notYetReason (answer: unknown): NotYet | null {
  if (!answer || typeof answer !== 'object') return null
  const { reason, data, error } = answer as { reason?: unknown, data?: unknown, error?: unknown }
  if (typeof reason === 'string' && REASONS.includes(reason)) return reason as NotYet
  return notYetReason(data) ?? (error && error !== answer ? notYetReason((error as { data?: unknown }).data) : null)
}

/** The printer that said so last. */
export const notYet = Vue.observable({
  apiUrl: '',
  reason: null as NotYet | null,
  /** The last four characters of its identity, which its set-up page is named by. */
  suffix: ''
})

interface Ways {
  router: VueRouter;
  /** The printer Control is on. */
  apiUrl: () => string;
  /** Whether a page is one of that printer's. */
  isItsPage: (slug: string) => boolean;
  /** Its four characters, asked of the printer. */
  suffixAt: (apiUrl: string) => Promise<string>;
}

let ways: Ways | null = null

const same = (a: string, b: string) => a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase()

/** The printer at `apiUrl` answered that it takes only its set-up now. */
export function notePrinterNotYet (apiUrl: string, reason: NotYet) {
  const news = !same(notYet.apiUrl, apiUrl) || notYet.reason === null
  notYet.apiUrl = apiUrl
  notYet.reason = reason
  if (news) notYet.suffix = ''
  // Said again: its page may have come up meanwhile. `news` alone takes the list's place, so that Not now stands.
  goToSetup(news)
}

/** A printer that a search found, and that says it is new: its set-up page is told where it answered. */
export function noteFoundNew (apiUrl: string, suffix: string) {
  Object.assign(notYet, { apiUrl, reason: 'setup_not_finished', suffix })
}

/**
 * The set-up state of the printer at `apiUrl`, read or announced. Only a printer with `capabilities.app_setup` holds
 * everything else back; an older one can be in the middle of its set-up and is used all the same.
 */
export function noteSetupState (apiUrl: string, state: SetupState | null | undefined) {
  if (!state?.capabilities?.app_setup || isUndecidedState(state)) return
  if (state.state !== 'complete') notePrinterNotYet(apiUrl, state.needs_press ? 'nobody_pressed_yet' : 'setup_not_finished')
  else if (state.needs_press) notePrinterNotYet(apiUrl, 'nobody_pressed_yet')
  else printerIsReady(apiUrl)
}

/** Its set-up is through and its knob was pressed: it is a printer like any other. */
export function printerIsReady (apiUrl: string) {
  if (same(notYet.apiUrl, apiUrl)) { notYet.reason = null; notYet.suffix = '' }
}

/** Whether the printer at `apiUrl` takes only its set-up. */
export const waitsForSetup = (apiUrl: string): boolean => !!apiUrl && notYet.reason !== null && same(notYet.apiUrl, apiUrl)

const setupPage = (suffix: string): RawLocation => suffix ? `/printers/new/${suffix.toLowerCase()}` : '/setup'

/** Whether `slug` is the printer Control is on. Before it has answered, only its four characters tell. */
const isIts = (slug: string): boolean => !!ways && (ways.isItsPage(slug) || (!!notYet.suffix && slug.toLowerCase().endsWith(`-${notYet.suffix.toLowerCase()}`)))

let asking: Promise<string> | null = null

/** `first`: the page came up on this printer just now, so also the list of printers makes way. */
async function goToSetup (first = false) {
  if (!ways) return
  const { router, apiUrl, suffixAt } = ways
  const url = notYet.apiUrl
  const { path, params } = router.currentRoute
  const ownList = first && path === '/' && url.startsWith(window.location.origin)
  if (!waitsForSetup(apiUrl()) || !(params?.printer || ownList)) return
  if (!notYet.suffix) {
    asking ??= suffixAt(url).finally(() => { asking = null })
    const suffix = await asking
    if (!waitsForSetup(url)) return
    notYet.suffix = suffix
  }
  const slug = router.currentRoute.params?.printer
  if (waitsForSetup(apiUrl()) && (slug ? isIts(slug) : ownList && router.currentRoute.path === '/')) {
    router.replace(setupPage(notYet.suffix)).catch(() => {})
  }
}

/** Where a page of this printer leads instead: to its set-up, while it takes nothing else. Null for any other page. */
export function setupInstead (slug: string | undefined): RawLocation | null {
  return ways && slug && waitsForSetup(ways.apiUrl()) && isIts(slug) ? setupPage(notYet.suffix) : null
}

/** From here on Control goes to the set-up of a printer that says it takes nothing else. */
export function installSetupFirst (to: Ways) {
  ways = to
  // The printer may have said it before there was a page.
  to.router.onReady(() => goToSetup(true))
}
