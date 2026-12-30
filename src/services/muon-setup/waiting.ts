/**
 * A printer that is new takes nothing but its set-up. It says so in every answer to anything else:
 *
 * - `nobody_pressed_yet`: nobody has pressed its knob since it was new. Also after the set-up, until the first press.
 * - `setup_not_finished`: its set-up is not through. Until then it can be looked at, and set up.
 *
 * Neither is an error. Nobody is moved off a printer's page for it: the page says so in one line, with the way to the
 * set-up. Only Control's first page, on the own address of a printer that says it is new, goes there by itself. This file
 * is where the answers come together.
 */
import type VueRouter from 'vue-router'
import type { RawLocation } from 'vue-router'
import Vue from 'vue'
import { isTransportApiUrl } from '@/services/muon-cloud/origin'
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

/** How long the fact "not set up" is held. Older than this it is not known, which is not the same as "not set up". */
export const FRESH_MS = 30_000

/** The printer that said so last. */
export const notYet = Vue.observable({
  apiUrl: '',
  /** Its full id, '' while nothing has said it. */
  id: '',
  reason: null as NotYet | null,
  /** Its own set-up state said 'new', or a search did. A refusal alone never says this. */
  brandNew: false,
  /** The last four characters of its identity, which its set-up page is named by. */
  suffix: ''
})

export function suffixOf (name: string | null | undefined): string {
  const match = /(?:^|[^0-9a-z])([0-9a-f]{4})(?:\.local)?\s*$/i.exec((name ?? '').trim())
  return match ? match[1].toLowerCase() : ''
}

/** The four characters in the name a set-up state gives its printer, '' where it gives none. */
export const statedSuffix = (state: SetupState | null | undefined): string =>
  suffixOf(state?.printer?.display) || suffixOf(state?.printer?.hostname)

/** Whether a print is under way or paused, or a heater is on, by what the open connection says of the printer's objects. */
export const atWork = (objects: Record<string, any> | null | undefined): boolean =>
  ['printing', 'paused'].includes(objects?.print_stats?.state) || Object.values(objects ?? {}).some(part => part?.target > 0)

interface Ways {
  router: VueRouter;
  /** The printer Control is on. */
  apiUrl: () => string;
  /** The full id of the printer Control is on, where `apiUrl` is its address; '' otherwise. */
  idAt?: (apiUrl: string) => string;
  /** Whether a print is known to be under way, or a heater is on. */
  printing?: () => boolean;
  /** Its set-up state, asked after a refusal that did not come with one. */
  stateAt?: (apiUrl: string) => Promise<SetupState | null | undefined>;
  /** Its four characters, asked of the printer. */
  suffixAt: (apiUrl: string) => Promise<string>;
}

/** What is known of who said it. */
export interface Who {
  id?: string | null;
  suffix?: string;
  brandNew?: boolean;
}

let ways: Ways | null = null
let expiry: ReturnType<typeof setTimeout> | null = null

const same = (a: string, b: string) => a.replace(/\/+$/, '').toLowerCase() === b.replace(/\/+$/, '').toLowerCase()

export const setupPrinterId = (apiUrl: string, id?: string | null) => (id || ways?.idAt?.(apiUrl) || '').toLowerCase()

/**
 * Whether it is the printer the fact is about. By the full id where both are known. By the address only where one is not, and
 * never by an address that several printers share.
 */
const isThat = (apiUrl: string, id: string) =>
  id && notYet.id ? id === notYet.id : !isTransportApiUrl(apiUrl) && same(notYet.apiUrl, apiUrl)

function hold () {
  if (expiry !== null) clearTimeout(expiry)
  expiry = setTimeout(forget, FRESH_MS)
}

function forget () {
  if (expiry !== null) clearTimeout(expiry)
  expiry = null
  notYet.reason = null
  notYet.brandNew = false
}

/** The printer at `apiUrl` answered that it takes only its set-up now. */
export function notePrinterNotYet (apiUrl: string, reason: NotYet, who: Who = {}) {
  const id = setupPrinterId(apiUrl, who.id)
  if (!apiUrl || (!id && isTransportApiUrl(apiUrl))) return
  const news = notYet.reason === null || !isThat(apiUrl, id)
  const brandNew = who.brandNew ?? (!news && notYet.brandNew)
  const becameNew = brandNew && (news || !notYet.brandNew)
  if (!isThat(apiUrl, id)) notYet.suffix = ''
  Object.assign(notYet, { apiUrl, id: id || (news ? '' : notYet.id), reason, brandNew, suffix: who.suffix || notYet.suffix })
  hold()
  if (!notYet.suffix) learnSuffix(apiUrl)
  // A refusal does not say whether it is new: its set-up state does, and is asked once.
  if (news && who.brandNew === undefined) readState(apiUrl, id)
  // Only when it is news that it is new: Not now stands.
  if (becameNew) goFromFirstPage()
}

function readState (apiUrl: string, id: string) {
  ways?.stateAt?.(apiUrl).then(state => {
    if (ways && same(ways.apiUrl(), apiUrl) && (!id || setupPrinterId(apiUrl) === id) && waitsForSetup(apiUrl, id)) {
      noteSetupState(apiUrl, state, { id })
    }
  }).catch(() => {})
}

function learnSuffix (apiUrl: string) {
  if (!ways || isTransportApiUrl(apiUrl)) return
  ways.suffixAt(apiUrl).then(suffix => { if (suffix && same(notYet.apiUrl, apiUrl)) notYet.suffix = suffix }).catch(() => {})
}

/** A printer that a search found, and that says it is new: its set-up page is told where it answered. */
export function noteFoundNew (apiUrl: string, suffix: string, id?: string | null) {
  Object.assign(notYet, { apiUrl, id: (id ?? '').toLowerCase(), reason: 'setup_not_finished', brandNew: true, suffix })
  hold()
}

/**
 * The set-up state of the printer at `apiUrl`, read or announced. Only a printer with `capabilities.app_setup` holds
 * everything else back; an older one can be in the middle of its set-up and is used all the same.
 */
export function noteSetupState (apiUrl: string, state: SetupState | null | undefined, who: Who = {}) {
  if (!state?.capabilities?.app_setup || isUndecidedState(state)) return
  const suffix = who.suffix || statedSuffix(state)
  const said = { ...who, suffix, brandNew: state.state === 'new' }
  if (state.state !== 'complete') notePrinterNotYet(apiUrl, state.needs_press ? 'nobody_pressed_yet' : 'setup_not_finished', said)
  else if (state.needs_press) {
    notePrinterNotYet(apiUrl, 'nobody_pressed_yet', said)
    goFromFirstPage(true)
  } else printerIsReady(apiUrl, who.id)
}

/** Its set-up is through and its knob was pressed, or it answered as any printer does: nothing is held about it. */
export function printerIsReady (apiUrl: string, id?: string | null) {
  if (!isThat(apiUrl, setupPrinterId(apiUrl, id))) return
  forget()
  notYet.suffix = ''
}

/** What a printer answers also before and during its set-up, which says nothing about whether it is set up. */
const ALWAYS_OPEN = /^\/?(server\/muon\/(identity|setup|link)|server\/info|server\/connection|access\/)/

/** A request was answered as any printer answers it. */
export function noteNormalAnswer (apiUrl: string, path: string) {
  if (notYet.reason !== null && !ALWAYS_OPEN.test(path)) printerIsReady(apiUrl)
}

/** Whether the printer at `apiUrl` is not set up, as far as was heard in the last 30 seconds. */
export const waitsForSetup = (apiUrl: string, id?: string | null): boolean =>
  !!apiUrl && notYet.reason !== null && isThat(apiUrl, setupPrinterId(apiUrl, id))

/** Whether the printer of this id itself said lately that it is not set up. By the two full ids only, never by an address. */
export const saidNotSetUp = (id: string | null | undefined): boolean =>
  !!id && notYet.reason !== null && notYet.id === id.toLowerCase()

/** Whether it is new, by its own set-up state: nothing is printing on it, and it has no pages to use. */
export const isNewPrinter = (apiUrl: string, id?: string | null): boolean => notYet.brandNew && waitsForSetup(apiUrl, id)

/**
 * Whether the first page is not to be left for this printer's own page: it says it is new, or the set-up step has taken the
 * first page already. A printer in the middle of its set-up opens its own page, where the line stands.
 */
export const holdsFirstPage = (apiUrl: string): boolean => headed || isNewPrinter(apiUrl)

/** The page of its set-up. Null where there is none to name: the website's own address is no printer's. */
export function setupPage (): RawLocation | null {
  // The device's own word goes into a path: four hex characters or nothing.
  if (/^[0-9a-f]{4}$/i.test(notYet.suffix)) return `/printers/new/${notYet.suffix.toLowerCase()}`
  return same(notYet.apiUrl, window.location.origin) ? '/setup' : null
}

/** A person opened a new printer: to its set-up, where Back leads back. */
export function openSetup () {
  const page = setupPage()
  if (ways && page) ways.router.push(page).catch(() => {})
}

let opened = false
/** The set-up step was asked for from the first page. */
let headed = false

/** Control's first page, on the own address of a printer that is new: its set-up takes the list's place. */
async function goFromFirstPage (press = false) {
  if (!ways || opened) return
  const { router, apiUrl, printing, suffixAt } = ways
  const url = notYet.apiUrl
  const stillThere = () => !opened && router.currentRoute.path === '/' && same(url, apiUrl()) &&
    waitsForSetup(apiUrl()) && (press ? notYet.reason === 'nobody_pressed_yet' : notYet.brandNew) && !printing?.()
  if (!same(url, window.location.origin) || !stillThere()) return
  if (!notYet.suffix) {
    const suffix = await suffixAt(url).catch(() => '')
    if (!stillThere()) return
    notYet.suffix = suffix
  }
  const page = setupPage()
  if (page) {
    opened = headed = true
    router.push(page).catch(() => {})
  }
}

/** From here on Control knows where the set-up of a new printer is. */
export function installSetupFirst (to: Ways) {
  ways = to
  opened = headed = false
  // The printer may have said it before there was a page.
  to.router.onReady(() => {
    opened = to.router.currentRoute.path !== '/'
    to.router.afterEach(route => { if (route.path !== '/') opened = true })
    if (notYet.reason && !notYet.brandNew) readState(notYet.apiUrl, notYet.id)
    else goFromFirstPage()
  })
}
