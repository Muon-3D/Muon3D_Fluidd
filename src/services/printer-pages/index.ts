/**
 * A page per printer (U1): /boxwood-367a, /boxwood-367a/jobs.
 *
 * The address names the printer and Fluidd shows that printer. Fluidd still
 * talks to one printer at a time (the store, the socket, the transport), so
 * an address for another printer opens it: a saved printer on this network
 * (`activateLocalPrinter`) or an account printer through Muon3D
 * (`activateCloudPrinter`). Opening a printer some other way moves the
 * address to its page.
 *
 * Slugs come from `./slug`. The printer Fluidd is on learns its own from
 * `/server/muon/identity` once it answers, so an address made before that
 * (from a saved IP, say) is corrected to the printer's real one.
 */
import { afterFirstPaint } from '@/services/startup/idle'
import { normalId } from '@/services/muon-cloud/ids'
import Vue from 'vue'
import { gateRefusal, permissionRefused, requestRefused } from '@/services/managed-transport/refusal'
import { currentOpenGeneration, noteOpenStarted, noteAllPrinters, noteBackOnOpen } from './generation'
import type VueRouter from 'vue-router'
import { isNavigationFailure, NavigationFailureType, type Route } from 'vue-router'
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import { httpClientActions } from '@/api/httpClientActions'
import { noteSetupState, notYet, printerIsReady } from '@/services/muon-setup/waiting'
import type { SetupState } from '@/services/muon-setup/types'
import { accountKnown, cloudState, reachablePrinters } from '@/services/muon-cloud/state'
import { isManagedApiUrl, isTransportApiUrl, isWebTransportApiUrl } from '@/services/muon-cloud/origin'
import { localSession } from '@/services/muon-cloud/local-session'
import { connectedByAddress, directAddressState } from '@/services/muon-cloud/direct-address-state'
import { HEAD_START_MS, type SecureReach } from '@/services/muon-cloud/secure-head-start'
import { plainWays } from '@/services/muon-cloud/known-addresses'
import { lnaSupported, mdnsHostFromName, noWayHereLine, secureNameOnlyBrowser, stillTryingLine, weakLine, otherWaysLine } from '@/services/muon-cloud/ways-in'
import { beginOpen, endOpen, RELAY_HOLD_MS, relayLostAt, routeMode } from '@/services/muon-cloud/route-choice'
import { hasSession } from '@/services/muon-cloud/api'
import { sessionUnknown } from '@/services/muon-cloud/centralLogin'
import { discoveryState, instanceFor, localNetworkPermission, mdnsHostFor, NEARBY_WAIT_MS, nearbyKnown, refreshCloudNearby, type CloudNearbyPrinter } from '@/services/muon-cloud/discovery'
import { mayTrySecureName, relayChosen, secureNameOf } from '@/services/secure-origin/hosted'
import { printerName } from '@/services/secure-origin'
import { mayTakeKey, savedSecureName } from '@/services/muon-cloud/saved-address'
import { addedNow, byNetworkName, mayBe, noteAnswered, savedBefore } from '@/services/muon-cloud/same-printer'
import { wantsBluetoothFor } from '@/services/muon-ble/link'
import { lanUntried, wtTargetById } from '@/services/muon-cloud/wt-route'
import { allowPlain, forgetPlain, hostName, plainChosen, plainKey, resumePlain } from '@/services/muon-cloud/plain-choice'
import { insecureLine, whyNotSecure } from '@/services/muon-cloud/why-not-secure'
import { noteHere, PAGE_AFTER_MS, triesOf } from '@/services/muon-cloud/secure-tries'
import { cancelSetupLook, holdForSetup, setupHolds } from '@/services/muon-setup/connection'
import { switchBusy } from '@/services/muon-cloud/switch-busy'
import { setActiveSlugSource, setForeignSlugSource, setPageWaitsSource } from '@/router/printerSlugSource'
import { foreignRegistry, foreignSlug } from '@/services/foreign-printers/registry'
import type { ForeignPrinterRecord } from '@/services/foreign-printers/types'
import {
  isPrinterSlug,
  slugForAddress,
  slugForCloudPrinter,
  slugForIdentity,
  slugForMdnsHost,
  slugSuffix,
  slugify
} from './slug'

export type PrinterTarget =
  | { kind: 'local', slug: string, instance: InstanceConfig }
  | { kind: 'cloud', slug: string, printerId: string }
  | { kind: 'foreign', slug: string, id: string }

function foreignTargets (): PrinterTarget[] {
  return knownPrinters().filter(target => target.kind === 'foreign')
}

export function foreignSlugForId (id: string): string | undefined {
  return foreignTargets().find(target => target.kind === 'foreign' && target.id === id)?.slug
}

export function isForeignSlug (slug: string | undefined): boolean {
  return !!slug && foreignTargets().some(target => target.slug === slug)
}

export function foreignRecordForSlug (slug: string | undefined): ForeignPrinterRecord | undefined {
  if (!slug) return undefined
  const target = foreignTargets().find(item => item.slug === slug)
  return target?.kind === 'foreign' ? foreignRegistry.records.find(record => record.id === target.id) : undefined
}

/** "Connect anyway" on the printer's page (KAN-13413): why there is no secure connection, and what the plain way is. */
export interface PlainOffer {
  id: string | null;
  label: string;
  /** Where it would be connected to. */
  hosts: string[];
  /** Whether it answers there: read, never assumed. `asking`: the browser's own question is open. */
  reach: 'checking' | 'asking' | 'unanswered' | 'yes' | 'no';
  /** Why it does not answer there. */
  said: { line: string, detail?: string } | null;
  /** The secure ways are still being tried. */
  looking: boolean;
  /** They were, and their time is over: only "Try again" starts them anew. */
  gaveUp: boolean;
  /** The very entry it is for (`signOf`), where no id says which printer that is. */
  entry?: string;
}

export interface NotOpened { slug: string, line: string, ask: boolean, trying?: boolean, link?: string | null, muonLocal?: boolean, action?: string, plain?: PlainOffer }

export const printerPagesState = Vue.observable({
  /** Local-printer slugs learned from `/server/muon/identity`, by API address. */
  learned: {} as Record<string, string>,
  /**
   * The address a printer had before its identity was known (from its IP:
   * 192-168-1-153-hzia), to the slug it learned (boxwood-367a). A page
   * opened in that moment keeps working, and is corrected to the real one.
   */
  aliases: {} as Record<string, string>,
  /** An address whose printer Fluidd could not find, to say so. */
  missing: null as string | null,
  /** An address nobody here knows, while the service's list of this network is waited for. */
  looking: null as string | null,
  /** Several printers on this network go by the address's name: the person says which. */
  choices: null as { slug: string, rows: Array<{ printerId: string, label: string, locked: boolean }> } | null,
  refused: null as { slug: string, printerId: string | null } | null,
  /** Why the last local open failed or is waiting, in one line, for the connecting screen (KAN-9478). */
  reason: null as string | null,
  /**
   * The printer an address names was not opened: why (KAN-12442). `ask` when nothing is wrong and it
   * only waits for the person's click.
   */
  notOpened: null as NotOpened | null,
  /** A printer the person typed the address of, on its way to its page: nothing has saved it yet. */
  typed: null as InstanceConfig | null
})

const addressKey = (apiUrl: string) => (typeof apiUrl === 'string' ? apiUrl : '').replace(/\/+$/, '').toLowerCase()

/** The slug of a saved printer: learned, else from its .local name, its account entry, or its address. */
export function slugForInstance (instance: InstanceConfig): string {
  // A slug learned at an address is the open printer's: another printer saved at the same address (KAN-9809) keeps its own.
  const learned = !instance.temporary && !isWebTransportApiUrl(instance.apiUrl) && printerPagesState.learned[addressKey(instance.apiUrl)]
  if (learned && ownsAddress(instance)) return learned
  const fromName = slugForMdnsHost(instance.mdnsHost)
  if (fromName) return fromName
  const account = instance.endpointId ? cloudState.printers.find(p => p.id === instance.endpointId) : undefined
  if (account) return slugForCloudPrinter(account)
  // Saved before the `.local` name was kept: its own name implies it, so /ferret-80ed still finds it (KAN-12442).
  return slugForMdnsHost(mdnsHostFromName(instance.name)) ?? slugForAddress(instance.name, instance.apiUrl)
}

/** Whether `instance` is the one saved entry at its address that the learned slug belongs to: the open one, or the only one. */
function ownsAddress (instance: InstanceConfig): boolean {
  const here = (store.state.config.instances as InstanceConfig[]).filter(i => addressKey(i.apiUrl) === addressKey(instance.apiUrl))
  return here.length < 2 || openAmong(here) === instance
}

/** The open printer among entries saved at one address: the active one, else the first. */
const openAmong = (here: InstanceConfig[]): InstanceConfig | undefined => here.find(i => i.active) ?? here[0]

function savedInstances (): InstanceConfig[] {
  return (store.state.config.instances as InstanceConfig[]).filter(i => !!i && !isTransportApiUrl(i.apiUrl))
}

/** Every printer this browser knows: saved ones, then account ones. */
export function knownPrinters (): PrinterTarget[] {
  const local: PrinterTarget[] = savedInstances().map(instance => ({ kind: 'local', slug: slugForInstance(instance), instance }))
  const cloud: PrinterTarget[] = reachablePrinters().map(p => ({
    kind: 'cloud',
    slug: slugForCloudPrinter(p),
    printerId: p.id
  }))
  const targets = [...local, ...cloud]
  const used = new Set(targets.map(target => target.slug))
  // A printer the network search found is listed and can be opened, so its
  // own address must open it too. On control.muon3d.com Boxwood showed when
  // it was on, but /boxwood-367a said "No printer called boxwood-367a here":
  // only saved and account printers had addresses. One in the account is
  // that printer, under the name it gives itself.
  for (const lan of discoveryState.found) {
    const slug = slugForMdnsHost(lan.mdnsHost)
    if (!slug || used.has(slug)) continue
    const account = lan.endpointId ? cloudState.printers.find(p => p.id === lan.endpointId) : undefined
    targets.push(account
      ? { kind: 'cloud', slug, printerId: account.id }
      : { kind: 'local', slug, instance: { ...instanceFor(lan), temporary: true } })
    used.add(slug)
  }
  const typed = printerPagesState.typed
  if (typed && !used.has(slugForInstance(typed))) {
    used.add(slugForInstance(typed))
    targets.push({ kind: 'local', slug: slugForInstance(typed), instance: typed })
  }
  const foreign = foreignRegistry.records.map(record => {
    let slug = foreignSlug(record)
    let suffix = 1
    while (used.has(slug)) slug = slugForAddress(`${record.name} ${suffix++}`, `http://${record.host}`)
    used.add(slug)
    return { kind: 'foreign' as const, slug, id: record.id }
  })
  return [...targets, ...foreign]
}

/**
 * The printer an address names. An exact slug first; then, since a rename
 * changes only the words, the one printer whose slug has the same suffix.
 * A printer saved here wins over the same printer in the account when this
 * page may reach it (served by a printer, or plain http); an https page
 * (the console) opens it through Muon3D.
 */
export function resolveSlug (slug: string, printers: PrinterTarget[] = pickedAmong(slug, knownPrinters())): PrinterTarget | null {
  let matches = printers.filter(p => p.slug === slug)
  if (!matches.length) {
    const bySuffix = printers.filter(p => slugSuffix(p.slug) === slugSuffix(slug))
    // Saved and account entries with the same slug are one printer; two
    // slugs that share a suffix are two printers, and neither is guessed.
    if (new Set(bySuffix.map(p => p.slug)).size === 1) matches = bySuffix
  }
  if (!matches.length) return null
  return pickTarget(matches, typeof window !== 'undefined' && window.location.protocol === 'https:')
}

/** The printer `id` picked for `slug`, where only the network search or its typed address knows it. */
function pickedHere (slug: string, id: string): PrinterTarget | null {
  const { typed } = printerPagesState
  if (typed && keyText(typed.endpointId) === id) return { kind: 'local', slug, instance: typed }
  const lan = discoveryState.found.find(l => keyText(l.endpointId) === id)
  return lan ? { kind: 'local', slug, instance: { ...instanceFor(lan), temporary: true } } : null
}

/**
 * Which of the entries that share an address opens it. A foreign one first; on an https page an account printer
 * goes through Muon3D. KAN-5972: a printer held here but not on the account (an Open one) has no Muon3D route, so
 * the page's own secure route to it wins over that entry.
 */
export function pickTarget (matches: PrinterTarget[], https: boolean): PrinterTarget | null {
  const foreign = matches.find(target => target.kind === 'foreign')
  if (foreign) return foreign
  const cloud = matches.find(m => m.kind === 'cloud')
  const local = matches.find(m => m.kind === 'local')
  if (!https) return local ?? cloud ?? null
  const onAccount = cloud?.kind === 'cloud' && cloudState.printers.some(p => p.id === cloud.printerId)
  const reachableHere = local?.kind === 'local' && /^https:/i.test(local.instance.apiUrl)
  if (cloud && !onAccount && reachableHere) return local ?? null
  return cloud ?? local ?? null
}

interface ListedPrinter { id: string, name: string, secureName: string | null }

/**
 * Which printer the page shown was last known to be (KAN-13412). While a page waits, its printer's entry can get its key, and
 * another address with it, or be forgotten: the page's address then names nobody, or somebody else, and a stop pressed there
 * went nowhere, or to that one. The page keeps its printer instead, and follows its entry wherever that goes.
 * `saved`: it was in this browser's list. `gone`: it is no more, so an address it had is nobody's word any longer.
 * `others`: every other entry there was, so that none of them is taken for it.
 */
const onPage = {
  slug: '',
  target: null as PrinterTarget | null,
  listed: null as ListedPrinter | null,
  saved: false,
  gone: false,
  others: [] as string[]
}

const keyText = (id: unknown): string => typeof id === 'string' ? id.toLowerCase() : ''
const targetId = (t: PrinterTarget): string => t.kind === 'cloud' ? keyText(t.printerId) : t.kind === 'local' ? keyText(t.instance.endpointId) : ''

/** The saved list for a stop: a damaged entry in it costs the others nothing. */
function entriesNow (): InstanceConfig[] {
  const all: unknown = store.state.config.instances
  return Array.isArray(all) ? all.filter(i => !!i && typeof i === 'object' && typeof i.apiUrl === 'string') : []
}

const signOf = (i: InstanceConfig) => JSON.stringify([i.savedAt, i.name, i.ownName, i.apiUrl, keyText(i.endpointId)])

function noteOthers () {
  const { target } = onPage
  const own = target?.kind === 'local' ? target.instance : null
  onPage.others = entriesNow().filter(i => i !== own).map(signOf)
}

function keepOnPage (slug: string, target: PrinterTarget | null, listed: ListedPrinter | null = null) {
  onPage.slug = slug
  onPage.target = target
  onPage.listed = listed
  onPage.gone = false
  onPage.saved = target?.kind === 'local' && entriesNow().includes(target.instance)
  noteOthers()
}

/** The person said that these are the old and the new key of one printer: whom an address stood for is read afresh, for it alone. */
export function forgetPageTarget (...ids: string[]) {
  if (ids.includes(onPage.target ? targetId(onPage.target) : keyText(onPage.listed?.id))) keepOnPage('', null)
  for (const [slug, id] of [...chosen]) if (ids.includes(keyText(id))) chosen.delete(slug)
  ids.forEach(forgetPagePicks)
}

/** One change to the saved list, as the store tells of it. */
interface ListChange { type: string, payload?: { entry?: InstanceConfig, apiUrl?: string, changes?: Partial<InstanceConfig> } }

/**
 * Where the entry `was` is in the list now, by what a change leaves it: its key; or the time it was saved, with its name or its
 * address. An open writes a new time to it, and leaves the one before (`savedBefore`). Its name and address alone never: an
 * entry that came with a list read anew may have both.
 * Undefined once it is gone, or where two could be meant.
 */
function entryNow (was: InstanceConfig, change?: ListChange): InstanceConfig | undefined {
  const list = entriesNow()
  if (list.includes(was)) return was
  const byKey = (id: string) => {
    const own = list.filter(i => keyText(i.endpointId) === id)
    return own.find(i => i.apiUrl === was.apiUrl) ?? own[0]
  }
  if (was.endpointId) return byKey(keyText(was.endpointId))
  // Each of the others stands for one entry: a second one just like it is not among them.
  const others = [...onPage.others]
  const left = list.filter(i => {
    const at = others.indexOf(signOf(i))
    if (at >= 0) others.splice(at, 1)
    return at < 0
  })
  const names = (i: InstanceConfig) => [i.ownName, i.name].filter(Boolean)
  const named = (i: InstanceConfig) => names(i).some(n => names(was).includes(n))
  const one = (fits: (i: InstanceConfig) => boolean) => {
    const found = left.filter(fits)
    return found.length === 1 ? found[0] : undefined
  }
  const same = one(i => [i.savedAt, savedBefore(i)].includes(was.savedAt) && (named(i) || i.apiUrl === was.apiUrl))
  if (same) return same
  // It moved to an address that was saved already for this same printer, and the two are one entry now.
  const { entry, changes } = change?.payload ?? {}
  if (change?.type !== 'config/setRelocateInstance' || !entry || !changes?.apiUrl || signOf(entry) !== signOf(was)) return undefined
  if (changes.endpointId) return byKey(keyText(changes.endpointId))
  const there = list.filter(i => !i.endpointId && i.apiUrl === changes.apiUrl)
  return there.length === 1 ? there[0] : undefined
}

/** Keeps the page's printer with its entry. Once that is gone, none that comes later is it, however alike. */
function followEntry (change?: ListChange) {
  const { target } = onPage
  if (target?.kind !== 'local' || !onPage.saved || onPage.gone) return
  const now = entryNow(target.instance, change)
  if (now) onPage.target = { ...target, instance: now }
  else onPage.gone = true
  noteOthers()
}

/** Whether `now`, which the page's address names, is the printer `kept` that the page has been showing. */
function isKept (now: PrinterTarget, kept: PrinterTarget): boolean {
  if (now.kind === 'foreign' || kept.kind === 'foreign') return now.kind === kept.kind
  const id = targetId(kept)
  // Always by the key where it has one: an entry without a key is never taken for it, whatever it is called.
  if (id) return targetId(now) === id
  if (now.kind !== 'local' || kept.kind !== 'local') return false
  if (onPage.saved) return !onPage.gone && now.instance === kept.instance
  // Not saved here when the page took it, only found or typed: it is read anew each time, and may have been saved since.
  return now.instance.apiUrl === kept.instance.apiUrl && now.instance.name === kept.instance.name
}

/**
 * The printer the page at `slug` is for, for its name and for its emergency stop: always one and the same. Once the page has taken one it stays that one, until the page
 * itself opens another: never whoever has come to go by its address meanwhile, with a key or without.
 * `lost`: it is not saved or listed at its address any more, so that has to say it is this printer before anything goes there.
 */
function readPage (slug: string): { target: PrinterTarget | null, lost: boolean, named?: true } {
  let now: PrinterTarget | null = null
  // From damaged saved data nothing may be read, and the page still has its printer.
  try { now = resolveSlug(slug) } catch { /* the one it has */ }
  if (onPage.slug === slug && onPage.target) {
    try { followEntry() } catch { onPage.gone = true }
    const kept = onPage.target
    if (!now || !isKept(now, kept)) return { target: kept, lost: kept.kind === 'local' && (onPage.gone || !onPage.saved) }
  } else if (onPage.slug === slug && onPage.listed && (!now || targetId(now) !== keyText(onPage.listed.id))) {
    return { target: null, lost: false }
  }
  if (now) return { target: now, lost: false, named: true }
  const alias = printerPagesState.aliases[slug]
  return { target: alias ? resolveSlug(alias) : null, lost: false }
}

/** For the stop, which the page then stays with. */
export function pageTarget (slug: string): { target: PrinterTarget | null, lost: boolean } {
  const { named, ...page } = readPage(slug)
  if (named) keepOnPage(slug, page.target)
  return page
}

/** The printer the page at `slug` shows, for what else is offered there of it: the one it names, never whoever has its address now. */
export const printerOnPage = (slug: string): PrinterTarget | null => readPage(slug).target

/** What the page at `slug` calls its printer while that is not open: the one its stop goes to, never whoever has its address now. */
export function nameOnPage (slug: string): string {
  const { target } = readPage(slug)
  if (target?.kind === 'cloud') return reachablePrinters().find(p => p.id === target.printerId)?.name ?? slug
  if (target?.kind === 'local') return target.instance.name || slug
  return unsavedFor(slug)?.name ?? nearbyNamed(slug)[0]?.name ?? slug
}

/** The slug of the printer Fluidd is on now, or null with none. */
export function activeSlug (): string | null {
  const apiUrl: string = store.state.config.apiUrl
  if (!apiUrl) return null
  if (isTransportApiUrl(apiUrl)) {
    // Over WebTransport (KAN-9628) the printer may be on no account: it is then named as a saved one is.
    const lan = isWebTransportApiUrl(apiUrl) ? localSession.instance : null
    const id = lan ? lan.endpointId : cloudState.activePrinterId
    if (!id) return null
    const printer = reachablePrinters().find(p => p.id === id)
    if (printer) return slugForCloudPrinter(printer)
    return lan ? lan.learnedSlug ?? slugForInstance(lan) : null
  }
  const live = localSession.instance
  if (live?.temporary && addressKey(live.apiUrl) === addressKey(apiUrl)) return live.learnedSlug ?? slugForInstance(live)
  const instance = openAmong(savedInstances().filter(i => addressKey(i.apiUrl) === addressKey(apiUrl)))
  return instance ? slugForInstance(instance) : printerPagesState.learned[addressKey(apiUrl)] ?? slugForAddress('', apiUrl)
}

/** Whether `slug` is an address for the printer Fluidd is on now. */
export function isActiveSlug (slug: string): boolean {
  const active = activeSlug()
  if (!active) return false
  if (active === slug) return true
  // An address made before the printer's identity was known.
  if (printerPagesState.aliases[slug] === active) return true
  // A rename.
  return slugSuffix(active) === slugSuffix(slug) && resolveSlug(slug)?.slug === active
}

/**
 * The printer before or after `current`, for [ and ]: each printer once, in
 * the switcher's order, round from the last to the first. Null with fewer
 * than two.
 */
export function stepPrinter (current: string | null, direction: 1 | -1, printers: PrinterTarget[] = knownPrinters()): string | null {
  // The switcher lists the account's printers first (a linked one among
  // them), then those saved only in this browser.
  const ordered = [...printers.filter(p => p.kind === 'cloud'), ...printers.filter(p => p.kind !== 'cloud')]
  const slugs = [...new Set(ordered.map(p => p.slug))]
  if (slugs.length < 2) return null
  const at = current ? slugs.indexOf(current) : -1
  if (at === -1) return slugs[direction === 1 ? 0 : slugs.length - 1]
  return slugs[(at + direction + slugs.length) % slugs.length]
}

/** The printer's own page, or one of its pages (`jobs`, `settings`). */
export function printerPath (slug: string, page = ''): string {
  return page ? `/${slug}/${page.replace(/^\/+/, '')}` : `/${slug}`
}

/** The same page for another printer: /boxwood-367a/jobs → /walnut-8987/jobs. */
export function samePageFor (route: Pick<Route, 'params' | 'fullPath'>, slug: string): string {
  const current = route.params.printer
  if (!current) return printerPath(slug)
  return `/${slug}${route.fullPath.slice(current.length + 1)}`
}

/** Which printer Fluidd is on: its address, and for a cloud one its id. */
function printerOnNow (): string {
  const apiUrl: string = store.state.config.apiUrl ?? ''
  if (isWebTransportApiUrl(apiUrl)) return `wt:${localSession.instance?.endpointId ?? ''}`
  return isManagedApiUrl(apiUrl) ? `cloud:${cloudState.activePrinterId}` : addressKey(apiUrl)
}

/**
 * Asks the printer Fluidd is on for its identity and remembers its slug. A
 * printer that isn't a Muon3D one has none, and keeps its address-based slug.
 *
 * An answer that comes after a switch to another printer is dropped. It used
 * to be filed under the printer on by then: Boxwood's slug became another
 * name for Walnut, and Boxwood's address then opened Walnut's page.
 */
export async function learnActiveIdentity (timeout = 3000): Promise<string | null> {
  const apiUrl: string = store.state.config.apiUrl
  if (!apiUrl) return null
  const asked = printerOnNow()
  const live = localSession.instance
  const before = activeSlug()
  try {
    const response = await httpClientActions.get<{ result: Record<string, unknown> }>('/server/muon/identity', { timeout })
    if (printerOnNow() !== asked || live !== localSession.instance) return null
    const identity = response.data?.result
    // Which printer this session is with, by its own word. The first answer stands: a later one can be another printer's,
    // which has taken the address, and an entry saved at the address can name one that was there before (KAN-12607).
    if (live && !live.endpointId && !live.learnedId && addressKey(live.apiUrl) === addressKey(apiUrl) && typeof identity?.endpoint_id === 'string' && identity.endpoint_id) {
      Vue.set(live, 'learnedId', normalId(identity.endpoint_id))
    }
    // In the middle of its set-up it answers a look, and nothing else: its state says whether it is one of those.
    // A set-up that is through says nothing of the knob: where the printer said nobody has pressed it, its state is read.
    const unpressed = identity?.setup === 'complete' && notYet.reason === 'nobody_pressed_yet'
    if (identity?.setup === 'complete' && !unpressed) printerIsReady(apiUrl, typeof identity.endpoint_id === 'string' ? identity.endpoint_id : null)
    if (identity?.setup === 'new' || identity?.setup === 'in_progress' || unpressed) {
      const who = { id: typeof identity.endpoint_id === 'string' ? identity.endpoint_id : '', suffix: typeof identity.suffix === 'string' ? identity.suffix : '' }
      const read = httpClientActions.get<{ result: SetupState }>('/server/muon/setup', { timeout })
        .then(r => { if (printerOnNow() === asked) noteSetupState(apiUrl, r.data?.result, who) })
        .catch(() => {})
      // The first page is decided by this answer for a new printer, and for one that waits for its press.
      if (identity.setup !== 'in_progress') {
        await read
        if (printerOnNow() !== asked || live !== localSession.instance) return null
      }
    }
    const slug = slugForIdentity(identity as any)
    if (!slug) return null
    // A hosted route is the complete account ID, never identity/display text.
    // Learning a name must not change what printer that route identifies,
    // but the printer's own address is another name for it while it is open,
    // so a link to /boxwood-367a doesn't try to open it again.
    if (isTransportApiUrl(apiUrl)) {
      const active = activeSlug()
      if (active && active !== slug) Vue.set(printerPagesState.aliases, slug, active)
      return active
    }
    rememberAlias(before, slug)
    // A temporary open must not rename a saved printer sharing this address.
    if (live?.temporary && addressKey(live.apiUrl) === addressKey(apiUrl)) {
      Vue.set(live, 'learnedSlug', slug)
      return slug
    }
    Vue.set(printerPagesState.learned, addressKey(apiUrl), slug)
    // Kept with the saved printer, so the next visit knows its slug at once.
    const mdnsHost = mdnsHostFor(identity)
    const endpointId = typeof identity?.endpoint_id === 'string' && identity.endpoint_id ? normalId(identity.endpoint_id) : undefined
    // KAN-9809: two printers can be saved at one address. It is the entry already holding this printer's id, else one with
    // no id yet; never an entry that names another printer (its id is not ours to overwrite).
    const here = savedInstances().filter(i => addressKey(i.apiUrl) === addressKey(apiUrl))
    // Of two without one, only the one that is open: the first at the address may be the other.
    const keyless = here.filter(i => !i.endpointId)
    const saved = here.find(i => endpointId && i.endpointId?.toLowerCase() === endpointId.toLowerCase()) ?? (keyless.length > 1 ? keyless.find(i => i.active) : keyless[0])
    // An entry saved without a key takes it only from the printer it names (KAN-13412): the address may be another's now. Else the
    // person is asked on the printers page, and the open session, the emergency stop with it, knows who answered. A secure name is
    // one printer's for good.
    const told = identity as { name?: string, display?: string } | undefined
    const may = !saved || !endpointId || !!saved.endpointId || addedNow(saved.apiUrl) || !!savedSecureName([saved]) || mayTakeKey(saved, endpointId, [told?.name, told?.display, mdnsHost])
    if (saved) noteAnswered(saved.apiUrl)
    if (saved && !may) {
      // Only for its emergency stop: after a reload on another network the address says nothing, and this key still reaches it.
      // Whoever is here now takes the place of a printer met here before.
      const stopId = mayBe(saved, endpointId!, [told?.name, told?.display, mdnsHost]) ? endpointId : undefined
      const stopOwn = stopId && byNetworkName(saved, [mdnsHost]) ? true as const : undefined
      if (stopId !== saved.stopId || saved.stopGuess || stopOwn !== saved.stopOwn) {
        store.commit('config/setUpdateInstanceName', { apiUrl: saved.apiUrl, sameAs: '', entry: saved, stopId, stopGuess: undefined, stopOwn })
      }
      if (!localSession.instance) localSession.instance = { ...saved, active: true, endpointId }
      return slug
    }
    if (saved && ((mdnsHost && saved.mdnsHost !== mdnsHost) || (endpointId && saved.endpointId !== endpointId))) {
      store.commit('config/setUpdateInstanceName', {
        apiUrl: saved.apiUrl,
        sameAs: saved.endpointId ?? '',
        entry: saved,
        ...(mdnsHost ? { mdnsHost } : {}),
        ...(endpointId ? { endpointId } : {})
      })
    }
    return slug
  } catch {
    return null
  }
}

/**
 * Keeps the address a printer had before it said who it is, as another name
 * for it. Never another printer's own address: that would make one
 * printer's page open the other.
 */
export function rememberAlias (before: string | null, learned: string) {
  if (!before || before === learned) return
  if (knownPrinters().some(t => t.slug === before && t.kind === 'cloud' && `cloud:${t.printerId}` !== printerOnNow())) return
  Vue.set(printerPagesState.aliases, before, learned)
}

/** The first path segment when it is a printer slug: what the address asks for. */
export function slugInPath (pathname: string): string | null {
  const first = pathname.split('/')[1] ?? ''
  return isPrinterSlug(first) ? first : null
}

/**
 * Before the first load: when the address names a saved printer, make it the
 * one Fluidd starts on, as if it had been the last one used.
 */
export function preferSavedPrinterFor (pathname: string, storageKey: string): void {
  const slug = slugInPath(pathname)
  if (!slug) return
  try {
    const raw = localStorage.getItem(storageKey)
    if (!raw) return
    const instances: InstanceConfig[] = JSON.parse(raw)
    const targets: PrinterTarget[] = instances
      .filter(i => !isTransportApiUrl(i.apiUrl))
      .map(instance => ({ kind: 'local', slug: slugForInstance(instance), instance }))
    // A reload of a page that was picked starts on no other printer of its address.
    const target = resolveSlug(slug, pickedAmong(slug, targets))
    if (target?.kind !== 'local') return
    // Only the matched entry: two printers saved at one address (KAN-9809) are two entries.
    for (const i of instances) i.active = i === target.instance
    localStorage.setItem(storageKey, JSON.stringify(instances))
  } catch { /* no storage, or not ours to parse */ }
}

let opening: string | null = null
/** Which open set it: a press takes over from one still waiting, whose end must not clear the new one's. */
let openingBy = 0

/**
 * The secure name of a printer: the one the service gives it beside this browser, else its account's, else the one it
 * was saved at here. Null when it has none. Matched by id only.
 */
function besideSecureName (id: string | null | undefined): string | null {
  const want = id?.toLowerCase()
  if (!want) return null
  const beside = discoveryState.cloud.find(c => c.printerId.toLowerCase() === want)
  return secureNameOf({ secure_name: beside?.secureName }) ??
    secureNameOf(cloudState.printers.find(p => p.id.toLowerCase() === want)) ??
    savedSecureName((store.state.config.instances as InstanceConfig[]).filter(i => i.endpointId?.toLowerCase() === want))
}

export { NEARBY_WAIT_MS, nearbyKnown }
const watcher = new Vue()

/**
 * Counts opens: every `openPrinterAt` and every open the person starts from the list (printer-entries bumps it). A
 * watcher fires only when nothing has started since it was registered.
 */
export { noteOpenStarted } from './generation'

let pageRouter: VueRouter | null = null
const nearbyWatchers: Map<string, () => void> = new Map()

/** How many late-list retries are pending: one per slug at most (for tests). */
export function pendingNearbyRetries (): number {
  return nearbyWatchers.size
}

/** Drops the pending late-list retry for `slug`, if any (a printer removed, or one opened since). */
export function cancelNearbyRetry (slug: string): void {
  cancelSetupLook(`nearby:${slug}`)
  const stop = nearbyWatchers.get(slug)
  if (stop) stop()
}

/**
 * The nearby list landed late with a secure name for a printer the page is stuck on: open it over that, once. One
 * watcher per slug; it fires only while the page is still on that slug and no other open has started since.
 */
function retryWhenNearbyLands (slug: string, id: string | null | undefined, label: string, generation: number): void {
  cancelNearbyRetry(slug)
  if (!id || generation !== currentOpenGeneration()) return
  let unwatch: (() => void) | null = null
  let waiting: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    unwatch?.()
    clearTimeout(waiting)
    clearTimeout(timer)
    if (nearbyWatchers.get(slug) === stop) nearbyWatchers.delete(slug)
  }
  nearbyWatchers.set(slug, stop)
  // This watcher replaces the WebTransport-only one for the same slug. Keep both ways.
  const before = printerOnNow()
  const original = besideSecureName(id)
  // A router can hide a saved name. A replacement name or newly listed pinned route can still work.
  const isCurrent = () => generation === currentOpenGeneration() && pageRouter?.currentRoute?.params?.printer === slug
  const open = () => {
    if (!isCurrent() || isActiveSlug(slug) || printerOnNow() !== before) return stop()
    // The list arrived in time. Keep its answer past the watch timeout while set-up is open.
    if (holdForSetup(`nearby:${slug}`, open)) return stop()
    // A stop, an upload or a command is under way, and not all of that can be watched: look again shortly.
    if (switchBusy()) {
      waiting = setTimeout(open, 500)
      return
    }
    stop()
    const standing = printerPagesState.notOpened
    const mayTakeOver = () => isCurrent() && printerOnNow() === before && !switchBusy()
    beginOpen()
    openOverSecureName(id, label, isCurrent, { mayTakeOver })
      // Held on "Connect locally": it stays on this network and says so, never moved onto Muon3D by a late list.
      .then(opened => opened === 'refused' ? (heldLocal(id) ? (isCurrent() ? stayedLocal(label, slug) : false) : openViaAccount(id, isCurrent)) : opened)
      .then(opened => {
        if (opened === true && isCurrent()) tookOff(true)
        else if (opened === false && mayTakeOver() && standing && standing === printerPagesState.notOpened &&
          !standing.plain && besideSecureName(id) && secureNameOnlyBrowser() && unlinkedId(id)) {
          // The late name was tried. Don't leave the old "hasn't answered yet" message on screen.
          standing.line = printerPagesState.reason = noWayHereLine(label)
          standing.muonLocal = asksMuonLocal(id)
        }
      })
      .catch(error => {
        if (isCurrent() && permissionRefused(error)) printerPagesState.refused = { slug, printerId: id }
      })
      .finally(endOpen)
  }
  unwatch = watcher.$watch(() => {
    const name = besideSecureName(id)
    return (name && name !== original) || !!wtTargetById(id)
  }, available => {
    if (!available) return
    unwatch?.()
    unwatch = null
    open()
  })
  const timer = setTimeout(stop, 60_000)
}

/**
 * Retry on the connecting screen: the secure name first for a saved printer held at an http address, waiting for the
 * service's list as the deep link does, then wherever else it is known to be. False when none answered; 'stale' when another open or a
 * removal came while it waited. A refusal also ends the retry and stays on the connecting screen.
 */
export async function retryOverSecureName (instance: InstanceConfig | null | undefined): Promise<boolean | 'stale' | 'refused'> {
  if (!instance?.endpointId || !mayTrySecureName() || !/^http:/i.test(instance.apiUrl)) return false
  const generation = noteOpenStarted()
  const isCurrent = () => generation === currentOpenGeneration()
  try {
    // Open at this address in this page already, by the person's own choice: "Try again" goes back to it (KAN-13413).
    const host = hostName(instance.apiUrl)
    if (host && directAddressState.host === host) resumePlain(choiceKey(instance), host)
    return await openSavedPlain(instance, isCurrent, { plain: true })
  } catch (error) {
    if (!isCurrent()) return 'stale'
    if (!permissionRefused(error)) throw error
    localSession.refused = { apiUrl: instance.apiUrl, printerId: instance.endpointId }
    return 'refused'
  }
}

/** How long the service's nearby list gets to name a secure name for a printer never opened here by one. */
export const NEARBY_WAIT_PLAIN_MS = 1500

/** The page's line for a printer held on "Connect locally" that this network's printer would not open for (no session was carried). */
function stayedLocal (label: string, slug: string): false {
  printerPagesState.reason = `${label} did not accept this browser on your own network. It stays on this network, as you chose; choose Auto or Cloud to reach it through your account.`
  printerPagesState.notOpened = { slug, line: printerPagesState.reason, ask: false }
  return false
}

/** Whether the person picked "Connect locally" for this printer in this tab. */
function heldLocal (id: string | null | undefined): boolean {
  return !!id && routeMode(id) === 'lan'
}

/**
 * On the https page, a saved printer held at a plain http address: its best way in, in Jack's order (23 Nov). Its secure
 * name, then Muon3D where the account holds it online, and only then its plain address, and that only when `plain`: the
 * person chose it, just now (`pressed`) or a short while ago. Whoever can block the secure name must not choose the plain
 * one, so this is asked afresh on every reload (KAN-12442). With no choice its page says why there is no secure connection
 * and asks (KAN-13413), after five seconds at the latest, while the secure ways go on. A refusal of the Muon3D route
 * throws: it carried the person's session.
 */
async function openSavedPlain (instance: InstanceConfig, isCurrent: () => boolean, o: { plain: boolean, pressed?: boolean, slug?: string }): Promise<boolean | 'stale'> {
  const slug = o.slug ?? slugForInstance(instance)
  plainHostsFor(instance)
  // Start only the missing read, alongside the existing bounded wait. A known name never waits for it.
  if (o.slug && !instance.temporary && !discoveryState.cloudChecked) {
    afterFirstPaint(() => {
      if (isCurrent() && !isActiveSlug(slug)) refreshCloudNearby({ ifUnknown: true }).catch(() => {})
    })
  }
  if (o.pressed) {
    const byAddress = await openByAddress(instance, isCurrent, slug)
    if (byAddress !== false || printerPagesState.notOpened) return byAddress
  }
  const hide = o.plain ? () => {} : offerAfter(instance, slug, isCurrent)
  try {
    return tookOff(await openByWays(instance, isCurrent, o.plain, slug))
  } finally {
    hide()
  }
}

/** What the page says of a connection without encryption goes once the printer is open. */
function tookOff<T extends boolean | 'stale'> (opened: T): T {
  if (opened === true) {
    printerPagesState.notOpened = null
    printerPagesState.missing = null
  }
  return opened
}

async function openByWays (instance: InstanceConfig, isCurrent: () => boolean, plain: boolean, slug: string): Promise<boolean | 'stale'> {
  const id = instance.endpointId
  // The account is read while the service's list is: an unlinked printer has only the plain way, and must not wait twice.
  // Signed out there is no account to wait for. A printer never seen here at a secure name waits a moment for the list to
  // name one; a service that is slow or blocked then no longer holds up the only way in.
  const account = hasSession() || sessionUnknown() ? accountKnown() : Promise.resolve()
  const known = !!besideSecureName(id)
  if (!known) {
    await nearbyKnown(plain ? NEARBY_WAIT_PLAIN_MS : NEARBY_WAIT_MS,
      () => discoveryState.cloudFailed || !!besideSecureName(id) || !!wtTargetById(id))
  }
  if (!isCurrent()) return 'stale'
  const firstName = besideSecureName(id)
  let viaName = await openOverSecureName(id, instance.name, isCurrent, { headStart: true, temporary: instance.temporary })
  // KAN-14760: the list can replace the saved name while its probe is out. No watcher is installed yet.
  if (viaName === false && firstName && besideSecureName(id) !== firstName && isCurrent() && !switchBusy()) {
    viaName = await openOverSecureName(id, instance.name, isCurrent, { headStart: true, temporary: instance.temporary, mayTakeOver: () => isCurrent() && !switchBusy() })
  }
  if (viaName === true || viaName === 'stale') return viaName
  // Still unanswered after its head start: the next routes start beside it (KAN-9748).
  const slow = typeof viaName === 'object' ? viaName : null
  // Said from the end of the head start, unless Muon3D is about to carry it.
  const stillTrying = () => { if (slow && isCurrent()) sayStillTrying(instance.name, slug, id) }
  if (!cloudState.printers.some(p => p.id === id && p.online)) stillTrying()
  await account
  if (!isCurrent()) return 'stale'
  try {
    // "Connect locally" is the person's own choice, and it is held: never moved onto Muon3D by a reload.
    if (!heldLocal(id) && await openViaAccount(id, isCurrent)) return true
  } catch (error) {
    // Refused with the person's own session: that is the answer. Anything else is a route that did not work.
    if (permissionRefused(error) || requestRefused(error)) throw error
  }
  if (!isCurrent()) return 'stale'
  // The printer refused the sessionless request over its secure name: it would refuse a plain one the same.
  if (viaName === 'refused' && heldLocal(id)) return stayedLocal(instance.name, slug)
  if (viaName === 'refused') return false
  const name = besideSecureName(id)
  // No plain way in this browser and not on the account: said at once, while the name is still being asked (KAN-9748).
  const stuck = !!name && secureNameOnlyBrowser() && !lanUntried(id) && !cloudState.printers.some(p => p.id === id)
  // A name that answered too late has been said to be slow, with Try again: that stands (KAN-14060).
  if (stuck && !slow && printerPagesState.reason !== weakLine(instance.name)) sayNoWayHere(instance)
  // Why the plain address did not open it, kept if the name does not either.
  let said: string | null = null
  if (plain && lnaSupported()) {
    // A secure name that answered by the time the address did is taken instead.
    let answered = false
    slow?.slow.then(reach => { answered = reach === 'reached' }, () => {})
    // Its addresses on this network are in the service's list, where that was not waited for above.
    if (known) await nearbyKnown(NEARBY_WAIT_PLAIN_MS)
    if (!isCurrent()) return 'stale'
    const byAddress = await openByAddress(instance, () => isCurrent() && !answered, slug)
    if (byAddress === true || !isCurrent() || (byAddress === 'stale' && !answered)) return byAddress
    if (byAddress === false) said = printerPagesState.reason
  }
  if (!slow) {
    if (!plain) await sayWhy(instance, slug, isCurrent)
    listedLater(instance)
    return false
  }
  // Nothing else opened it: the name gets the rest of its time.
  stillTrying()
  // KAN-14760: a saved name can stay silent through both network answers. Wait only for
  // that probe OR a replacement route. Never use the old name's answer to open a new name.
  const replacement = () => besideSecureName(id) !== slow.name || (!slow.hadPins && !!wtTargetById(id))
  if (!replacement()) {
    let off: () => void
    const changed = new Promise<void>(resolve => {
      off = watcher.$watch(replacement, ready => { if (ready) resolve() })
    })
    await Promise.race([slow.slow, changed]).finally(() => off())
  }
  if (!isCurrent()) return 'stale'
  const late = await openOverSecureName(id, instance.name, isCurrent, replacement()
    ? { pinnedOnly: besideSecureName(id) === slow.name, temporary: instance.temporary, mayTakeOver: () => isCurrent() && !switchBusy() }
    : { probe: slow.slow, temporary: instance.temporary })
  if (late === 'stale') return late
  if (late !== true && printerPagesState.reason !== weakLine(instance.name)) {
    // The wait is over: its line goes.
    if (printerPagesState.notOpened?.trying && !printerPagesState.notOpened.plain) printerPagesState.notOpened = null
    if (stuck) sayNoWayHere(instance)
    else if (said) printerPagesState.reason = said
  }
  if (late !== true && !plain && !stuck) await sayWhy(instance, slug, isCurrent)
  if (late !== true) listedLater(instance)
  return late === true
}

/** Whether this page cannot yet tell if the secure way is offered for it, and the person has not chosen the plain one. */
const unknownWhetherOffered = (id: string | null | undefined, key = plainKey(id, null)): boolean =>
  currentWtPage() && !discoveryState.cloudChecked && !plainChosen(key)

/** A saved printer nothing opened before the service's list was read (KAN-9628). */
function listedLater (instance: InstanceConfig): void {
  const id = instance.endpointId
  if (id) whenRouteListed(slugForInstance(instance), () => wtTargetById(id) ? { printerId: id, name: instance.name } : null)
}

/** Nothing has opened the printer and its name is slow: said at once, with Try again and linking (KAN-9748). */
function sayStillTrying (label: string, slug: string, id: string | null | undefined): void {
  // The page says more than that already.
  if (printerPagesState.notOpened?.plain) return
  const line = stillTryingLine(label)
  printerPagesState.reason = line
  const link = unlinkedId(id)
  printerPagesState.notOpened = { slug, line, ask: false, trying: true, link }
}

/** The printer to offer linking for: null where the account already holds it. */
const unlinkedId = (id: string | null | undefined): string | null => cloudState.printers.some(p => p.id === id) ? null : id ?? null

/** As otherWaysLine takes it: null for a printer with no identity, which neither the account nor the app can take. */
const linkedAs = (id: string | null | undefined): boolean | null => id ? !unlinkedId(id) : null

/**
 * The page's last way where the browser has none left to a printer on this network that the account does not hold:
 * whether to open muon3d.local, always asked and never gone to (Jack, 23 Nov).
 */
const asksMuonLocal = (id: string | null | undefined): boolean =>
  secureNameOnlyBrowser() && !!unlinkedId(id) && whyNotSecure(id) !== 'elsewhere'

/**
 * The stop from a page that could not open its printer also goes to the addresses read on that page
 * (plainHostsOnPage). Every way of opening reads them first, and a press reads them afresh. This read matters only when
 * the service's list gains an address during the open, access is refused, the address leaves the list again and access
 * is allowed later. Keep it.
 */
const keepStopAddresses = (instance: InstanceConfig): void => { plainHostsFor(instance) }

/** What the person's "Connect anyway" is kept under for this printer (plain-choice.ts). */
const choiceKey = (instance: InstanceConfig): string => plainKey(instance.endpointId, hostName(instance.apiUrl))

const besideOf = (id: string | null | undefined): CloudNearbyPrinter | undefined =>
  id ? discoveryState.cloud.find(p => p.printerId.toLowerCase() === id.toLowerCase()) : undefined

/** Where the printer on the page would be connected to without encryption. */
const pageHosts = { id: '', hosts: [] as string[] }

/**
 * The same, for an emergency stop (stop-ways.ts): it goes there at once, whatever the page still asks (KAN-13413). Never
 * another printer's.
 */
export const plainHostsOnPage = (id: string): string[] => pageHosts.id === id.toLowerCase() ? pageHosts.hosts : []

function plainHostsFor (instance: InstanceConfig): string[] {
  const id = instance.endpointId ?? null
  const hosts = plainWays({ id, saved: [instance], beside: besideOf(id) })
  if (!id) return hosts
  // A stop loses no address because the list could not be read again, or names another one now.
  const all = [...new Set([...hosts, ...plainHostsOnPage(id)])]
  Object.assign(pageHosts, { id: id.toLowerCase(), hosts: all })
  return discoveryState.cloudAt ? hosts : all
}

/** Not opened securely, and the person has not chosen to go without: why, and the choice, where this browser has one. */
async function sayWhy (instance: InstanceConfig, slug: string, isCurrent: () => boolean): Promise<void> {
  if (lnaSupported()) return offerPlain(instance, slug, isCurrent)
  if (printerPagesState.notOpened || !isCurrent()) return
  const id = instance.endpointId ?? null
  const line = () => `${insecureLine(id, instance.name, false)} This browser can't connect without one from ${location.host}. ${otherWaysLine(linkedAs(id))}`
  const held = { slug, line: line(), ask: false, link: unlinkedId(id), muonLocal: asksMuonLocal(id) }
  printerPagesState.reason ??= held.line
  keepStopAddresses(instance)
  printerPagesState.notOpened = held
  // A late list can change the explanation even when it offers no route. Leave a newer answer alone.
  if (id && !discoveryState.cloudChecked && !discoveryState.cloudFailed) {
    nearbyKnown(60_000, () => discoveryState.cloudFailed).then(() => {
      if (!isCurrent() || printerPagesState.notOpened !== held) return
      const previous = held.line
      held.line = line()
      if (printerPagesState.reason === previous) printerPagesState.reason = held.line
    })
  }
}

/** Between two looks at whether a printer is on this network, where the service's list has not named it yet. */
const LISTED_YET_MS = 1000

/**
 * The page after five seconds without an answer, while the secure ways go on. Returns the way to call it off.
 * `here`: whether it may be offered; read when it is due and, the service's list being late, every second after.
 */
function offerAfter (instance: InstanceConfig, slug: string, isCurrent: () => boolean, ms = PAGE_AFTER_MS, here: () => boolean = () => true): () => void {
  if (!lnaSupported()) return () => {}
  let timer: ReturnType<typeof setTimeout>
  const say = () => {
    // It has answered: what loads now is its own page.
    if (isActiveSlug(slug)) return
    if (here()) offerPlain(instance, slug, isCurrent, true).catch(() => {})
    else timer = setTimeout(say, LISTED_YET_MS)
  }
  timer = setTimeout(say, ms)
  return () => clearTimeout(timer)
}

/**
 * Why there is no secure connection, and "Connect anyway" (KAN-12763, KAN-13413). Nothing plain is opened before that press.
 * `trying`: the secure ways are still at work in this open.
 */
async function offerPlain (instance: InstanceConfig, slug: string, isCurrent: () => boolean, trying = false): Promise<void> {
  const id = instance.endpointId ?? null
  const label = instance.name
  const reason = printerPagesState.reason
  const permission = await localNetworkPermission()
  if (!isCurrent()) return
  // The browser keeps this page off the network: a button could not work, and that is the reason to give.
  if (permission === 'denied') {
    if (!trying) sayBlocked(instance, slug, reason)
    return
  }
  const standing = printerPagesState.notOpened
  const entry = id ? undefined : signOf(instance)
  if (standing?.plain && standing.slug === slug && standing.plain.id === id && standing.plain.entry === entry) {
    standing.trying = trying
    return
  }
  const hosts = plainHostsFor(instance)
  if (!hosts.length && trying) return
  const line = insecureLine(id, label, false)
  printerPagesState.reason = line
  const link = unlinkedId(id)
  const held: NotOpened = hosts.length
    ? { slug, line, ask: true, action: PLAIN_ACTION, link, trying, plain: { id, label, hosts, reach: 'checking', said: null, looking: !!id, gaveUp: false, ...(entry ? { entry } : {}) } }
    : { slug, line, ask: false, link }
  printerPagesState.notOpened = held
  if (held.plain) readPlain(held, instance, isCurrent).catch(() => {})
  keepLooking(held, instance, isCurrent).catch(() => {})
}

function sayBlocked (instance: InstanceConfig, slug: string, reason: string | null) {
  keepStopAddresses(instance)
  const said = openers?.secure?.directFailure?.(instance.name, { why: 'blocked' })
  const line = reason ?? (said ? [said.line, said.detail].filter(Boolean).join(' ') : insecureLine(instance.endpointId, instance.name, false))
  printerPagesState.reason = line
  printerPagesState.notOpened = { slug, line, ask: false }
}

/** Silence says something of where the printer is; a question put away, or another printer's answer, does not. */
function noteAnswer (id: string | null, read: { ok: true } | { ok: false, why: string }) {
  if (id && (read.ok || read.why === 'unreachable')) noteHere(id, read.ok ? 'yes' : 'no')
}

/**
 * Whether the printer answers at its address, so that the page says "can be opened" only where that is so. It raises the
 * browser's local network question too: until that is answered, no stop can go that way either.
 */
async function readPlain (held: NotOpened, instance: InstanceConfig, isCurrent: () => boolean): Promise<void> {
  const ask = openers?.secure?.answersPlain
  const plain = held.plain!
  if (!ask) return
  const id = plain.id
  if (id && triesOf(id).here !== 'no') noteHere(id, 'asking')
  const read = await ask({
    addrs: plain.hosts,
    label: plain.label,
    printerId: id,
    endpointId: id,
    names: [besideOf(id)?.name, instance.mdnsHost?.replace(/\.local$/i, '')],
    onAsking: () => { plain.reach = 'asking' }
  }).catch(() => ({ ok: false as const, why: 'unreachable' }))
  noteAnswer(id, read)
  if (printerPagesState.notOpened !== held || !isCurrent()) return
  if (read.ok) {
    plain.said = null
    plain.reach = 'yes'
    return
  }
  if (read.why === 'blocked') return sayBlocked(instance, held.slug, null)
  plain.said = openers?.secure?.directFailure?.(plain.label, read) ?? null
  plain.reach = read.why === 'asking' ? 'unanswered' : 'no'
}

/** Between two tries of the secure ways while the page waits. A printer limits how often it is dialled. */
export const SECURE_AGAIN_MS = 10_000
/** The longest the page goes on, the time it waited for work under way included. */
export const LOOK_AT_MOST_MS = 30 * 60_000

/** Muon3D is asked for the printer's status all the time (state.ts): whether it has just carried an answer. */
function answersOverMuon3d (id: string): boolean {
  const status = cloudState.status[id]
  return !heldLocal(id) && !!status?.reachable && status.via === 'relay' && Date.now() - (status.lastContactAt ?? 0) < SECURE_AGAIN_MS
}

/**
 * While the page says that there is no secure connection, the secure ways go on being tried, and the first that answers
 * opens the printer (KAN-13413). Not while the connection that is open is at work (switchBusy: an upload, a print start, a
 * stop, which needs the printer's few places itself): it is tried again once that is over.
 */
async function keepLooking (held: NotOpened, instance: InstanceConfig, isCurrent: () => boolean): Promise<void> {
  const id = instance.endpointId
  if (!id) return
  const stands = () => printerPagesState.notOpened === held && isCurrent()
  // Not for ever: the page then says so, and "Try again" starts anew.
  const last = Date.now() + LOOK_AT_MOST_MS
  let until = Date.now() + LIST_FOR_MS
  const mayTakeOver = () => !switchBusy()
  while (Date.now() < until) {
    await new Promise(resolve => setTimeout(resolve, SECURE_AGAIN_MS))
    if (!stands()) return
    if (switchBusy()) {
      // Waiting is not trying: its time is left as it was, up to the longest.
      until = Math.min(until + SECURE_AGAIN_MS, last)
      continue
    }
    if (held.trying || document.visibilityState === 'hidden') continue
    // Muon3D is a secure way too, and needs no permission for this network.
    if (answersOverMuon3d(id)) {
      beginOpen()
      try {
        if (await openViaAccount(id, stands, () => stands() && mayTakeOver())) {
          tookOff(true)
          return
        }
      } catch (error) {
        // The account's own answer: no way in would change it.
        if (permissionRefused(error) && stands()) {
          printerPagesState.notOpened = null
          printerPagesState.refused = { slug: held.slug, printerId: id }
          return
        }
      } finally {
        endOpen()
      }
      if (!stands()) return
    }
    // The browser's question was put away: it is not raised again by itself.
    if (await localNetworkPermission() === 'prompt') continue
    await refreshCloudNearby().catch(() => {})
    if (!stands()) return
    beginOpen()
    try {
      let opened = await openOverSecureName(id, instance.name, stands, { headStart: true, temporary: instance.temporary, quiet: true, mayTakeOver })
      if (typeof opened === 'object') opened = await openOverSecureName(id, instance.name, stands, { probe: opened.slow, temporary: instance.temporary, quiet: true, mayTakeOver })
      if (opened === true) {
        tookOff(true)
        return
      }
    } catch { /* the next try */ } finally {
      endOpen()
    }
    if (!stands()) return
    if (held.plain && held.plain.reach !== 'yes') {
      held.plain.hosts = plainHostsFor(instance)
      await readPlain(held, instance, isCurrent)
    }
  }
  if (held.plain) Object.assign(held.plain, { looking: false, gaveUp: true })
}

function sayNoWayHere (instance: InstanceConfig): void {
  const id = instance.endpointId ?? null
  const line = noWayHereLine(instance.name)
  printerPagesState.reason = line
  printerPagesState.notOpened = { slug: slugForInstance(instance), line, ask: false, link: unlinkedId(id), muonLocal: asksMuonLocal(id) }
}

/**
 * The printer's entry at its secure name, when the https page should open it by every way in (KAN-12763): one saved
 * here by that name, not also at a plain address this browser used (plainTwin's case), and not held on the relay or
 * Bluetooth. Its name, then Muon3D where the account holds it online, then its address.
 */
function savedByName (target: PrinterTarget): InstanceConfig | undefined {
  if (location.protocol !== 'https:' || target.kind === 'foreign') return undefined
  const id = (target.kind === 'cloud' ? target.printerId : target.instance.endpointId)?.toLowerCase()
  if (!id || relayChosen(id) || wantsBluetoothFor(id) || ['cloud', 'ble'].includes(routeMode(id))) return undefined
  const entry = savedInstances().find(i => i.endpointId?.toLowerCase() === id && !!printerName(hostnameOf(i.apiUrl)) && /^https:/i.test(i.apiUrl))
  if (!entry || hostnameOf(entry.apiUrl) === location.hostname || plainTwin(entry)) return undefined
  return entry
}

/**
 * The same printer's entry at a plain address this browser opened it by, when it is also saved at a secure name (KAN-6283:
 * a router that drops the name). Opened as that one, so the secure name is asked first and the plain way is not lost.
 */
function plainTwin (instance: InstanceConfig): InstanceConfig | undefined {
  const id = instance.endpointId?.toLowerCase()
  if (!id || !/^https:/i.test(instance.apiUrl)) return undefined
  return savedInstances().find(i => i.endpointId?.toLowerCase() === id && /^http:/i.test(i.apiUrl) && connectedByAddress(id, hostnameOf(i.apiUrl)))
}

let reasonOwner = 0

/** The button that is consent to connect without encryption; no other press is (KAN-12763, KAN-13413). */
const PLAIN_ACTION = 'Connect anyway'

/**
 * Whether the page's offer is for this very printer. The page's address is not enough: it may name another entry by the time
 * of the press, and that one would be opened without encryption though nobody was asked about it (KAN-13412). `entry`: for one
 * without an id, which is only itself, not whatever else is called the same.
 */
function isOffered (offer: NotOpened | null, id: string, entry?: InstanceConfig): boolean {
  if (!offer?.action || !offer.plain) return false
  const offered = keyText(offer.plain.id)
  return offered || id ? offered === id : !!entry && offer.plain.entry === signOf(entry)
}

/** The secure name's probe, still running after its head start (connect-in-place's 'slow'). */
interface SlowName { slow: Promise<SecureReach>, name: string | null, hadPins: boolean }

interface SecureOpenOptions {
  headStart?: boolean
  probe?: Promise<SecureReach>
  pinnedOnly?: boolean
  temporary?: boolean
  quiet?: boolean
  mayTakeOver?: () => boolean
}

/**
 * On the https page, a printer the service puts beside this browser opens in place over its secure name (KAN-9478).
 * False when it has none, or the name did not answer: `printerPagesState.reason` then says why where the browser can tell.
 * 'stale' when another open or a removal came while it waited: it then touches nothing, and takes back only a line it set.
 */
async function openOverSecureName (id: string | null | undefined, label: string, isCurrent?: () => boolean): Promise<boolean | 'stale' | 'refused'>
async function openOverSecureName (id: string | null | undefined, label: string, isCurrent: (() => boolean) | undefined, o: SecureOpenOptions): Promise<boolean | 'stale' | 'refused' | SlowName>
async function openOverSecureName (id: string | null | undefined, label: string, isCurrent?: () => boolean, o: SecureOpenOptions = {}): Promise<boolean | 'stale' | 'refused' | SlowName> {
  const owner = ++reasonOwner
  const current = () => !isCurrent || isCurrent()
  const say = (line: string | null) => {
    // The page's own words stand (KAN-13413).
    if (o.quiet) return
    printerPagesState.reason = line
    reasonOwner = owner
  }
  const name = o.pinnedOnly ? null : besideSecureName(id)
  // KAN-9628: with no name, this network's WebTransport way, through the same shared open.
  const nameless = !name && !o.probe && !!wtTargetById(id)
  if (!current()) return 'stale'
  // The wait for a slow name keeps the line that says so (KAN-9748).
  const show = (line: string | null) => {
    if (o.probe) reasonOwner = owner
    else say(line)
  }
  show(null)
  if (!id || (!name && !nameless) || name === window.location.hostname) return false
  // Handed in (main.ts): connect-in-place imports activate, which imports init, which imports this module.
  const c = openers?.secure
  if (!c) return false
  const permission = c.permissionLine(await localNetworkPermission())
  if (!current()) return 'stale'
  show(permission)
  let result: Awaited<ReturnType<SecureNameOpener['connectInPlace']>>
  try {
    result = await c.connectInPlace({ name, label, endpointId: id, printerId: id, isCurrent, headStart: o.headStart && !o.probe, probe: o.probe, stillShown: isCurrent, temporary: o.temporary, ...(o.mayTakeOver ? { mayTakeOver: o.mayTakeOver } : {}) })
  } catch (error) {
    // Opening on this network sends no Muon3D session (KAN-12490), so the printer refusing it has not refused this
    // person, and the account may still hold the printer. Only the caller's account route can say "no access".
    if (!localRefusal(error)) throw error
    if (!current()) {
      if (reasonOwner === owner) printerPagesState.reason = null
      return 'stale'
    }
    say(null)
    return 'refused'
  }
  if (result.ok) {
    say(null)
    return true
  }
  if (result.why === 'stale' || !current()) {
    // Clear only the line this open set; a newer open's own line stays.
    if (reasonOwner === owner) printerPagesState.reason = null
    return 'stale'
  }
  if (result.why === 'slow' && result.probe) {
    say(null)
    return { slow: result.probe, name, hadPins: !!wtTargetById(id) }
  }
  const line = name ? c.openFailureLine({ why: result.why, printerId: id, label, secureName: name }) : null
  say(line)
  // A slow printer: the page says so, with Try again (KAN-9748).
  const page = pageRouter?.currentRoute?.params?.printer
  if (line === weakLine(label) && page && !printerPagesState.notOpened?.plain) {
    printerPagesState.notOpened = { slug: page, line: `${line} ${otherWaysLine(linkedAs(id))}`, ask: false, link: unlinkedId(id), muonLocal: asksMuonLocal(id) }
  }
  return false
}

/**
 * On the https page, a saved printer with no secure name to use: found and opened in place at whichever of its known
 * ways it answers at (KAN-12442). KAN-9478 moves a stale address to the nearby secure name; a printer that holds no
 * certificate has none, and the address it was saved at was the only one ever tried. Says why it failed in `reason`.
 */
async function openByAddress (instance: InstanceConfig, isCurrent: () => boolean, slug: string): Promise<boolean | 'stale'> {
  const c = openers?.secure
  if (!c?.connectByAddress) return false
  const id = instance.endpointId ?? null
  const beside = besideOf(id)
  const addrs = plainHostsFor(instance)
  // The list that says whether the secure way is offered is not in yet: a remembered address is asked about too.
  if (unknownWhetherOffered(id, choiceKey(instance))) {
    await sayWhy(instance, slug, isCurrent)
    listedLater(instance)
    return false
  }
  const wasOpen = isActiveSlug(slug)
  let result: Awaited<ReturnType<NonNullable<SecureNameOpener['connectByAddress']>>>
  try {
    result = await c.connectByAddress({
      addrs,
      label: instance.name,
      printerId: id,
      endpointId: id,
      key: choiceKey(instance),
      temporary: instance.temporary,
      names: [beside?.name, instance.mdnsHost?.replace(/\.local$/i, '')],
      // Opened by a secure way meanwhile: that one stays.
      isCurrent: () => isCurrent() && (wasOpen || !isActiveSlug(slug))
    })
  } catch (error) {
    // As over the secure name: that request carried no Muon3D session, and the account may still hold it (KAN-12490).
    if (!localRefusal(error)) throw error
    // Held on "Connect locally": it stays on this network, and says so. That refusal carried no session: not "no access".
    if (heldLocal(id)) return isCurrent() ? stayedLocal(instance.name, slug) : 'stale'
    return await openViaAccount(id, isCurrent)
  }
  if (result.ok) {
    printerPagesState.reason = null
    printerPagesState.notOpened = null
    return true
  }
  if (result.why === 'stale' || !isCurrent()) return 'stale'
  // Its secure name answered while this waited: the caller opens that.
  if (result.why === 'named') return false
  // Not the person's choice, or no longer: its page says why, and asks (KAN-13413).
  if (result.why === 'unencrypted') {
    await sayWhy(instance, slug, isCurrent)
    return false
  }
  // It is not where the person chose to go without encryption, and may be elsewhere: that is asked anew.
  if ((result.why === 'unreachable' || result.why === 'mismatch') && addrs.some(a => !plainChosen(choiceKey(instance), a))) {
    forgetPlain(choiceKey(instance))
    await sayWhy(instance, slug, isCurrent)
    return false
  }
  const said = c.directFailure?.(instance.name, result, linkedAs(id))
  if (said) {
    printerPagesState.reason = [said.line, said.detail].filter(Boolean).join(' ')
    const held: NotOpened = { slug, line: printerPagesState.reason, ask: false }
    printerPagesState.notOpened = held
    keepLooking(held, instance, isCurrent).catch(() => {})
  }
  return false
}

/**
 * A refusal of a request to the printer on its own network. That request carries no Muon3D session, so it says nothing
 * about this person's access, and neither do the gate's origin_not_allowed and claim_rejected 403s (KAN-12490).
 */
function localRefusal (error: unknown): boolean {
  return permissionRefused(error) || gateRefusal(error)
}

/**
 * After a refusal on the printer's own network, which carries no Muon3D session: opens the printer through the account
 * when the account holds it online. False when it does not (or another open came meanwhile), so nothing says "no
 * access". A refusal of this route carried the session: it throws, and the caller shows "no access" (KAN-12490).
 */
async function openViaAccount (id: string | null | undefined, isCurrent: () => boolean, mayTakeOver = isCurrent): Promise<boolean> {
  if (!id || !openers || !isCurrent() || !cloudState.printers.some(p => p.id === id && p.online)) return false
  await openers.activateCloudPrinter(id, mayTakeOver)
  return true
}

function hostnameOf (url: string): string | null {
  try { return new URL(url).hostname } catch { return null }
}

/** How a printer is opened: `services/muon-cloud/activate`, handed in by main.ts. */
export interface PrinterOpeners {
  activateLocalPrinter: (instance: InstanceConfig) => Promise<boolean>
  /** `mayTakeOver`: asked before the printer that is open is let go of. */
  activateCloudPrinter: (printerId: string, mayTakeOver?: () => boolean) => Promise<void>
  /** Ends an open that is still on its way. */
  cancelActivation?: () => void
  /** `services/muon-cloud/connect-in-place`: opening over a printer's secure name (KAN-9478). */
  secure?: SecureNameOpener
}

export interface SecureNameOpener {
  connectInPlace: (o: { name: string | null, label: string, endpointId?: string | null, printerId?: string | null, isCurrent?: () => boolean, headStart?: boolean, probe?: Promise<SecureReach>, stillShown?: () => boolean, temporary?: boolean, mayTakeOver?: () => boolean }) =>
    Promise<{ ok: true } | { ok: false, why: string, probe?: Promise<SecureReach> }>
  permissionLine: (permission: string) => string | null
  openFailureLine: (o: { why: string, printerId: string | null | undefined, label: string, secureName: string }) => string | null
  /** `services/muon-cloud/direct-address`: a printer with no secure name, at the address it answers at (KAN-12442). */
  connectByAddress?: (o: {
    addrs: ReadonlyArray<unknown>, label: string, printerId?: string | null, endpointId?: string | null, temporary?: boolean, names?: ReadonlyArray<string | null | undefined>, isCurrent?: () => boolean, key?: string
  }) => Promise<{ ok: true } | { ok: false, why: string, tried?: string[] }>
  /** The same module: whether it answers there, with nothing opened (KAN-13413). */
  answersPlain?: (o: {
    addrs: ReadonlyArray<unknown>, label: string, printerId?: string | null, endpointId?: string | null, names?: ReadonlyArray<string | null | undefined>, onAsking?: () => void
  }) => Promise<{ ok: true } | { ok: false, why: string, tried?: string[] }>
  directFailure?: (label: string, result: { why: string, tried?: string[] }, linked?: boolean | null) => { line: string, detail?: string } | null
}

// Handed in rather than imported: activate.ts imports init.ts, which imports
// this module.
let openers: PrinterOpeners | null = null

/**
 * Opens the printer an address names, unless Fluidd is on it already.
 * Resolves false when no printer this browser knows has that slug. `clicked`: the person pressed Open for it here.
 * `anyway`: the press was on "Connect anyway", the only consent to go without encryption (KAN-13413).
 */
export async function openPrinterAt (slug: string, clicked = false, anyway = false): Promise<boolean> {
  if (!clicked && holdForSetup('navigation', () => {
    if (pageRouter?.currentRoute.params.printer === slug && !isActiveSlug(slug)) openPrinterAt(slug).catch(() => {})
  })) return false
  // Picked on its own page: that is reached already, and no later one is this pick's.
  if (pageRouter?.currentRoute?.params?.printer === slug) {
    if (justPicked === slug) justPicked = null
    pressed = null
  }
  if (isActiveSlug(slug)) {
    printerPagesState.missing = null
    backToOpen(slug)
    noteBackOnOpen()
    return true
  }
  stopListed()
  printerPagesState.choices = null
  const target = resolveSlug(slug)
  // One load asks for its address twice: as the page is reached, and once the account is restored, which can be in the
  // very same tick. The second ask joins the search that is under way (openUnsaved), so it must leave its line standing:
  // taken down, the page never said that it looked, and went on to "No printer called" (KAN-13770).
  if (target || !searching(slug)) printerPagesState.looking = null
  if (!target) {
    // A printer this browser never saved and the account does not hold: the service's list of this network may name it.
    if (mayTrySecureName()) return await openUnsaved(slug, clicked, anyway)
    printerPagesState.missing = slug
    return false
  }
  printerPagesState.missing = null
  // Consent to connect without encryption is only the press on a button that said so (KAN-12763): "Try again" is not.
  // The offer must be this printer's.
  const offer = printerPagesState.notOpened
  const accepted = anyway && isOffered(offer, targetId(target), target.kind === 'local' ? target.instance : undefined) &&
    (offer!.slug === slug || offer!.slug === target.slug || resolveSlug(offer!.slug)?.slug === target.slug)
  // The person has chosen: a secure way still on its way is not waited for, and does not take the page back.
  if (accepted) openers?.cancelActivation?.()
  // Try again while the slow name is still being waited for starts afresh.
  if (opening === target.slug && (onPage.target ? isKept(target, onPage.target) : !onPage.listed) && !(clicked && printerPagesState.notOpened?.trying)) return true
  keepOnPage(slug, target)
  printerPagesState.refused = null
  printerPagesState.notOpened = null
  opening = target.slug
  const generation = openingBy = noteOpenStarted()
  const routeAtStart = pageRouter?.currentRoute?.params?.printer
  // A move to this same printer's page, from "/" or an old name of it, is no change of mind (KAN-12763).
  const isCurrent = () => {
    const here = pageRouter?.currentRoute?.params?.printer
    return (clicked || !setupHolds()) && generation === currentOpenGeneration() && (here === routeAtStart || here === slug || here === target.slug)
  }
  beginOpen()
  let hide = () => {}
  try {
    if (target.kind === 'foreign') return true
    if (!openers) return false
    // KAN-12763: a printer saved by its secure name takes the same ways in as any other. A network that hides the name
    // leaves Muon3D and, where the person opened it that way before or clicks, its plain address.
    const named = savedByName(target)
    if (named) {
      if (accepted) allowPlain(choiceKey(named))
      const opened = await openSavedPlain(named, isCurrent, { plain: plainChosen(choiceKey(named)), pressed: accepted, slug: target.slug })
      if (!opened && isCurrent() && !discoveryState.cloudChecked && pageRouter?.currentRoute?.params?.printer === target.slug) {
        retryWhenNearbyLands(target.slug, named.endpointId, named.name, generation)
      }
      return opened === true
    }
    if (target.kind === 'local') {
      // A saved http address is never connected by itself from the https site (the address in the bar, a reload, a
      // saved route): even the probe is an http request, and the tab loses its lock ("Not secure"). It is opened by
      // the person's own choice, asked for on its page (KAN-13413); a reload soon after goes back the same way.
      if (location.protocol === 'https:') target.instance = plainTwin(target.instance) ?? target.instance
      if (location.protocol === 'https:' && /^http:/i.test(target.instance.apiUrl)) {
        const id = target.instance.endpointId
        const key = choiceKey(target.instance)
        if (accepted) allowPlain(key)
        const opened = await openSavedPlain(target.instance, isCurrent, { plain: plainChosen(key), pressed: accepted, slug: target.slug })
        if (opened) return opened === true
        // KAN-9478: the list may still land with a secure name.
        if (!besideSecureName(id) && isCurrent()) retryWhenNearbyLands(target.slug, id, target.instance.name, generation)
        return false
      }
      try {
        return await openers.activateLocalPrinter(target.instance)
      } catch (error) {
        // The printer's own refusal sends no Muon3D session (KAN-12490): the account may still hold it.
        if (!localRefusal(error)) throw error
        return await openViaAccount(target.instance.endpointId, isCurrent)
      }
    }
    // An account printer beside this browser: its secure name first, Muon3D's relay only if that fails. Never when
    // the person chose the relay or Bluetooth for it.
    let slow: SlowName | null = null
    const label = reachablePrinters().find(p => p.id === target.printerId)?.name ?? target.slug
    // Its address on this network, for the person who presses "Connect anyway" and for a stop.
    const entry: InstanceConfig = savedInstances().find(i => i.endpointId?.toLowerCase() === target.printerId.toLowerCase() && /^http:/i.test(i.apiUrl)) ??
      { name: label, apiUrl: '', socketUrl: '', active: false, endpointId: target.printerId }
    plainHostsFor(entry)
    if (accepted) {
      allowPlain(choiceKey(entry))
      return tookOff(await openByAddress(entry, isCurrent, target.slug)) === true
    }
    // Muon3D is a secure way in: it has longer before the page speaks. Only for a printer the service sees on this network.
    const here = () => mayTrySecureName() && ['auto', 'lan'].includes(routeMode(target.printerId)) && !relayChosen(target.printerId) && !wantsBluetoothFor(target.printerId) && !!besideOf(target.printerId)?.localAddrs.length
    // Muon3D has just failed for it (the click on the list tried it): the page does not wait as long again.
    const justLost = Date.now() - (relayLostAt(target.printerId) ?? 0) < RELAY_HOLD_MS
    // From the start of the open: the name's own time counts too.
    if (!heldLocal(target.printerId)) hide = offerAfter(entry, target.slug, isCurrent, justLost ? PAGE_AFTER_MS : MUON3D_FIRST_MS, here)
    if (mayTrySecureName() && !relayChosen(target.printerId) && !wantsBluetoothFor(target.printerId)) {
      let viaName = await openOverSecureName(target.printerId, label, isCurrent, { headStart: true })
      if (viaName === 'stale') return false
      if (viaName === true) return tookOff(true)
      // Held on "Connect locally" there is no relay to start beside it; a plain address is asked as for a failed name.
      if (typeof viaName === 'object' && heldLocal(target.printerId)) {
        const off = plainChosen(choiceKey(entry)) ? () => {} : offerAfter(entry, target.slug, isCurrent, PAGE_AFTER_MS - HEAD_START_MS)
        viaName = await openOverSecureName(target.printerId, label, isCurrent, { probe: viaName.slow }).finally(off)
        if (viaName === 'stale') return false
        if (viaName === true) return tookOff(true)
      }
      if (typeof viaName === 'object') slow = viaName
      // Held on "Connect locally": this network's other ways in, or it says why not. Not Muon3D (KAN-12442).
      if (heldLocal(target.printerId) && isCurrent()) {
        // The printer refused the sessionless request over its secure name: it would refuse a plain one the same.
        if (viaName === 'refused') return stayedLocal(label, target.slug)
        // Its address is unencrypted: only by the person's own choice (KAN-13413).
        if (!plainChosen(choiceKey(entry))) {
          await sayWhy(entry, target.slug, isCurrent)
          return false
        }
        return tookOff(await openByAddress(entry, isCurrent, target.slug)) === true
      }
    }
    if (!isCurrent()) return false
    try {
      await openers.activateCloudPrinter(target.printerId, isCurrent)
    } catch (error) {
      if (permissionRefused(error)) throw error
      if (slow && isCurrent()) {
        // Muon3D did not carry it: the secure name, still being asked, gets the rest of its time (KAN-9748).
        sayStillTrying(label, target.slug, target.printerId)
        if (await openOverSecureName(target.printerId, label, isCurrent, { probe: slow.slow }) === true) return tookOff(true)
      }
      if (!here() || !lnaSupported() || !isCurrent()) throw error
      // Nothing secure carried it, and it is on this network: by its address if the person chose that, else its page asks.
      if (plainChosen(choiceKey(entry))) return tookOff(await openByAddress(entry, isCurrent, target.slug)) === true
      await sayWhy(entry, target.slug, isCurrent)
      throw error
    }
    return tookOff(true)
  } catch (error) {
    if (!permissionRefused(error)) throw error
    if (isCurrent() && target.kind !== 'foreign') {
      const printerId = target.kind === 'cloud' ? target.printerId : target.instance.endpointId ?? null
      printerPagesState.refused = { slug, printerId }
    }
    return false
  } finally {
    hide()
    endOpen()
    if (openingBy === generation) opening = null
    settle(generation)
  }
}

/** Muon3D has this long to carry a printer that is on this network before its page says why it is not open yet. */
const MUON3D_FIRST_MS = 15_000

/** This open is over: what its page still waits for is keepLooking's. */
function settle (generation: number) {
  if (generation === currentOpenGeneration() && printerPagesState.notOpened?.plain) printerPagesState.notOpened.trying = false
}

/** Whether this page could open a printer over WebTransport at all: the hosted page, in a browser that has it. */
const currentWtPage = (): boolean => typeof window !== 'undefined' && window.location.protocol === 'https:' && 'WebTransport' in window

/**
 * The service's list can land after a page has tried every other way (KAN-9628). Nothing waits for it; when it brings
 * the way without the name, the page takes it, unless something else was opened meanwhile.
 */
function whenRouteListed (slug: string, find: () => { printerId: string, name: string } | null): void {
  if (!currentWtPage() || discoveryState.cloudChecked) return
  cancelNearbyRetry(slug)
  const generation = currentOpenGeneration()
  const routeAtStart = pageRouter?.currentRoute?.params?.printer
  // Nor once anything else has been opened by any way: the list landing must not take a printer off the screen.
  const openAtStart = printerOnNow()
  const isCurrent = () => generation === currentOpenGeneration() && pageRouter?.currentRoute?.params?.printer === routeAtStart &&
    printerOnNow() === openAtStart && !setupHolds()
  let unwatch: (() => void) | null = null
  const stop = () => {
    unwatch?.()
    clearTimeout(timer)
    if (nearbyWatchers.get(slug) === stop) nearbyWatchers.delete(slug)
  }
  nearbyWatchers.set(slug, stop)
  const look = () => {
    const found = find()
    if (!found || !isCurrent() || isActiveSlug(slug)) return
    beginOpen()
    openOverSecureName(found.printerId, found.name, isCurrent)
      .then(opened => {
        if (opened !== true) return
        printerPagesState.missing = null
        printerPagesState.notOpened = null
      })
      .catch(() => {})
      .finally(endOpen)
  }
  unwatch = watcher.$watch(() => find()?.printerId ?? null, id => {
    if (!id) return
    stop()
    if (!holdForSetup(`nearby:${slug}`, look)) look()
  })
  const timer = setTimeout(stop, 60_000)
}

/**
 * The printers on this network that go by `slug`: every row of that name counts, locked ones and those with no secure
 * name too, so one that borrows another's name opens nothing by itself.
 */
export function nearbyNamed (slug: string): CloudNearbyPrinter[] {
  // A name of several words ("Living Room e5ca") has no `.local` name of its own: its words make the address.
  return discoveryState.cloud.filter(p => slugForMdnsHost(mdnsHostFromName(p.name)) === slug || slugify(p.name) === slug)
}

/** Signed in, or perhaps, and the account's printers not known yet: one of them may be the printer an address names. */
// A request for it that failed leaves no account or no list: that is unknown too.
const accountUnknown = (): boolean => sessionUnknown() || (hasSession() && (!cloudState.ready || !cloudState.account || !cloudState.printersAsOf))

/**
 * The one listed printer an address that nobody knows stands for, for a stop: the one the person chose, listed or not;
 * else the only one of that name. Null while it could be one of the account's own, and with two of a name.
 */
export function unsavedFor (slug: string): ListedPrinter | null {
  const named = nearbyNamed(slug)
  const pick = chosen.get(slug)
  if (pick) {
    const p = named.find(n => n.printerId === pick)
    return { id: pick, name: p?.name ?? slug, secureName: secureNameOf({ secure_name: p?.secureName }) }
  }
  const last = onPage.slug === slug ? onPage.listed : null
  // The one this page has begun to open stays its printer, whoever leaves the list or comes to it.
  const again = last && named.find(n => n.printerId === last.id)
  if (last) return again ? listedPrinter(again) : last
  if (accountUnknown() || named.length !== 1) return null
  return listedPrinter(named[0])
}

const listedPrinter = (p: CloudNearbyPrinter): ListedPrinter =>
  ({ id: p.printerId, name: p.name, secureName: secureNameOf({ secure_name: p.secureName }) })

/** Which of several the person picked for an address, kept while its page is shown (`landedOn`). */
const chosen = new Map<string, string>()
/** The address picked since the last page change: the page that comes next is that pick's. */
let justPicked: string | null = null
// A restored pick is not a press. Only a page taken by hand can open through a window.
let pressed: string | null = null
/** Counts the picks, so that a page that was not reached takes back its own and no later one. */
let pickTurn = 0

/** The page at `slug` is of the printer with this key; null: of whoever goes by that address. */
function holdPick (slug: string, key: string | null): void {
  if (key) chosen.set(slug, key)
  else chosen.delete(slug)
  storePick(slug, key)
}

function pickPrinter (slug: string, key: string | null): void {
  holdPick(slug, key)
  justPicked = key ? slug : null
  pickTurn += 1
  // On the page of another printer with this address already: from the press on it is this one's, and so is its stop.
  if (key && onPage.slug === slug && (onPage.target ? targetId(onPage.target) : keyText(onPage.listed?.id)) !== keyText(key)) {
    const p = nearbyNamed(slug).find(n => keyText(n.printerId) === keyText(key))
    keepOnPage(slug, null, p ? listedPrinter(p) : { id: key, name: slug, secureName: null })
  }
}

/** The sign-ins, a printer's own and the account's: what a press on a printer may lead through before its page comes. */
const SIGN_INS = ['Login', 'Sign in']

/**
 * A page was reached. A pick counts for the page it was made for: reached any other way (the switcher, a print's list of
 * printers, a link), an address stands for whom it did before anyone was picked, not for an earlier pick (KAN-13806). A sign-in
 * on the way to that page is not another way (KAN-13809).
 */
function landedOn (to: Pick<Route, 'params' | 'name'>, before: string | undefined): void {
  const slug: string | undefined = to.params.printer
  if (!slug && SIGN_INS.includes(to.name ?? '')) return
  if (slug && slug !== before && slug !== justPicked) chosen.delete(slug)
  justPicked = null
  storeOnly(slug)
}

/**
 * The known printers an address may stand for. Where one was picked by its key, only that one: another that goes by the same
 * address, saved here or the account's own and arriving with its list later, takes neither the page nor its stop (KAN-13799).
 */
function pickedAmong (slug: string, printers: PrinterTarget[]): PrinterTarget[] {
  const pick = keyText(chosen.get(slug))
  if (!pick) return printers
  const own = printers.filter(p => targetId(p) === pick)
  // Hidden from the known ones by an older entry with its address (KAN-13412).
  const here = own.length ? null : pickedHere(slug, pick)
  return here ? [here] : own
}

/**
 * The pick of the page shown, for a reload of it, where a saved printer with another key goes by its address too: a printer that
 * was set up again, while nobody has said so (KAN-13412). The reload would show the older entry, and send its stop to a printer
 * that is no more. Kept until that is answered, that other printer (`from`) answers, or the page is left.
 */
const PICKS = 'muon.pagePicks'
type Picks = Record<string, { to: string, from: string }>
function pagePicks (): Picks {
  try {
    const all = JSON.parse(sessionStorage.getItem(PICKS) ?? '{}')
    return Object.fromEntries(Object.entries(all as Picks).filter(([, p]) => typeof p?.to === 'string' && typeof p.from === 'string'))
  } catch {
    return {}
  }
}
function keepPicks (all: Picks) {
  try {
    if (Object.keys(all).length) sessionStorage.setItem(PICKS, JSON.stringify(all))
    else sessionStorage.removeItem(PICKS)
  } catch { /* no storage: a reload shows the older entry, and its stop says that another printer is there */ }
}

function storePick (slug: string, key: string | null) {
  const picks = pagePicks()
  const other = key && knownPrinters().find(p => p.slug === slug && !!targetId(p) && targetId(p) !== keyText(key))
  delete picks[slug]
  if (key && other) picks[slug] = { to: key, from: targetId(other) }
  keepPicks(picks)
}

/** Of what is stored, only the pick of the page at `slug`, while it counts there. */
function storeOnly (slug: string | null | undefined) {
  const kept = slug && chosen.has(slug) ? pagePicks()[slug] : undefined
  keepPicks(slug && kept ? { [slug]: kept } : {})
}

// A reload: the first page reached is the one that was shown, and its pick is still the one made for it.
const reloaded = typeof window === 'undefined' ? null : slugInPath(window.location.pathname)
const pickBefore = reloaded ? pagePicks()[reloaded] : undefined
if (reloaded && pickBefore) {
  chosen.set(reloaded, pickBefore.to)
  justPicked = reloaded
}
storeOnly(reloaded)

/** The question about the printer with this key is answered, or it answers itself: a reload goes by the address alone again. */
export function forgetPagePicks (key: string) {
  keepPicks(Object.fromEntries(Object.entries(pagePicks()).filter(([, p]) => keyText(p.from) !== key.toLowerCase())))
}

/** The open printer's page is its own too where an older entry has the same address, however it was opened. */
function takeOpenPage () {
  const slug = activeSlug()
  // What the person picked for this address stays.
  if (!slug || chosen.has(slug)) return
  const apiUrl: string = store.state.config.apiUrl
  const live = localSession.instance
  const here = (i: InstanceConfig | null) => !!i && addressKey(i.apiUrl) === addressKey(apiUrl)
  // The same printer that `activeSlug` names.
  const id = keyText(isTransportApiUrl(apiUrl) && !isWebTransportApiUrl(apiUrl)
    ? cloudState.activePrinterId
    : (isWebTransportApiUrl(apiUrl) || (live?.temporary && here(live)) ? live : openAmong(savedInstances().filter(here)))?.endpointId)
  if (!id) return
  if (knownPrinters().some(p => p.slug === slug && !!targetId(p) && targetId(p) !== id)) holdPick(slug, id)
}

/** Whether another printer than `id` that goes by this page address is on this network now, for the words of a stop. */
export function anotherHere (slug: string, id: string): boolean {
  const other = (key: string | null | undefined) => !!key && keyText(key) !== keyText(id)
  return nearbyNamed(slug).some(p => other(p.printerId)) ||
    discoveryState.found.some(l => other(l.endpointId) && slugForMdnsHost(l.mdnsHost) === slug)
}

let stopListed: () => void = () => {}

/**
 * The list did not name it: the page says so, and opens it if a later answer does, while it is still the page shown.
 * The list is asked again meanwhile.
 */
function whenListed (slug: string): void {
  const generation = currentOpenGeneration()
  const stillHere = () => generation === currentOpenGeneration() && pageRouter?.currentRoute?.params?.printer === slug
  // What would change the answer: a row for this address (the chosen one, where there was a choice), or the account.
  const news = () => [
    nearbyNamed(slug).some(p => !chosen.has(slug) || p.printerId === chosen.get(slug)),
    cloudState.ready && !!resolveSlug(slug)
  ].join()
  const unwatch = watcher.$watch(news, now => {
    if (!now.includes('true')) return
    stopListed()
    const look = () => {
      if (stillHere()) openPrinterAt(slug).catch(() => {})
    }
    if (!holdForSetup('listed', () => news().includes('true') && look())) look()
  })
  const until = Date.now() + LIST_FOR_MS
  const again = setInterval(() => {
    if (!stillHere()) return stopListed()
    // Not for ever: a later answer to anyone's question still opens it.
    if (Date.now() > until) return clearInterval(again)
    if (document.visibilityState !== 'hidden') refreshCloudNearby().catch(() => {})
  }, LIST_AGAIN_MS)
  stopListed = () => {
    stopListed = () => {}
    unwatch()
    clearInterval(again)
  }
}

export const LIST_AGAIN_MS = 10_000
export const LIST_FOR_MS = 10 * 60_000

/** The address being looked up in the list. Its own mark: the account's answer must still be able to open it. */
let seeking: string | null = null
let seekingBy = 0
/** Whether this address is being searched for now. A search that another open has replaced will not open anything any more. */
const searching = (slug: string): boolean => seeking === slug && seekingBy === currentOpenGeneration()

/** An address for a printer only the service's list can name (a reload of one opened from the list, or a link). */
async function openUnsaved (slug: string, clicked: boolean, anyway: boolean): Promise<boolean> {
  const offer = printerPagesState.notOpened
  if (searching(slug) && !(clicked && offer?.trying)) return true
  /** Which printer the address names is only known below: the offer must be for that one. */
  const accepted = (id: string) => anyway && offer?.slug === slug && isOffered(offer, keyText(id))
  printerPagesState.notOpened = null
  printerPagesState.refused = null
  printerPagesState.missing = null
  seeking = slug
  const generation = seekingBy = noteOpenStarted()
  const routeAtStart = pageRouter?.currentRoute?.params?.printer
  const isCurrent = () => {
    const here = pageRouter?.currentRoute?.params?.printer
    return (clicked || !setupHolds()) && generation === currentOpenGeneration() && (here === routeAtStart || here === slug)
  }
  beginOpen()
  try {
    // One that was picked, and is in the list, is known by its key: neither the list nor the account has more to say.
    const pickedOne = chosen.get(slug)
    const here = !!pickedOne && nearbyNamed(slug).some(p => p.printerId === pickedOne)
    if (!here && (!discoveryState.cloudChecked || accountUnknown())) {
      printerPagesState.looking = slug
      if (!discoveryState.cloudChecked) refreshCloudNearby().catch(() => {})
      // Both: a printer of the account's own must never lose to a namesake the list happened to bring first.
      await Promise.all([nearbyKnown(NEARBY_WAIT_MS), accountUnknown() ? accountKnown() : Promise.resolve()])
    }
    if (!isCurrent()) return false
    printerPagesState.looking = null
    if (resolveSlug(slug)) {
      seeking = null
      return await openPrinterAt(slug, clicked, anyway)
    }
    const named = nearbyNamed(slug)
    const pick = chosen.get(slug)
    // Once chosen, only that one: another left alone under the name is not it.
    const picked = pick ? named.find(p => p.printerId === pick) : named.length === 1 && !accountUnknown() ? named[0] : undefined
    if (!named.length || (pick && !picked)) {
      printerPagesState.missing = slug
      whenListed(slug)
      return false
    }
    if (!picked) {
      // The person says which: until then it is none of them.
      if (onPage.slug === slug) onPage.listed = null
      whenListed(slug)
      printerPagesState.choices = {
        slug,
        rows: named.map(p => ({ printerId: p.printerId, locked: p.access === 'locked', label: [p.name, p.localAddrs[0]].filter(Boolean).join(' at ') }))
      }
      return false
    }
    keepOnPage(slug, null, listedPrinter(picked))
    const opened = await openListed(picked, slug, isCurrent, accepted(picked.printerId))
    // Never "Opening" for ever: where nothing opened and nothing was said, that is said.
    if (!opened && isCurrent() && !printerPagesState.notOpened) {
      printerPagesState.notOpened = { slug, line: printerPagesState.reason ?? `${picked.name} didn't open`, ask: false }
    }
    return opened
  } catch (error) {
    if (!isCurrent()) return false
    if (permissionRefused(error)) printerPagesState.refused = { slug, printerId: chosen.get(slug) ?? nearbyNamed(slug)[0]?.printerId ?? null }
    // Anything else that stopped it, a printer that wants a sign-in among them, is said too (KAN-12801).
    else printerPagesState.notOpened = { slug, line: `${nearbyNamed(slug)[0]?.name ?? slug} didn't open`, ask: false }
    return false
  } finally {
    endOpen()
    settle(generation)
    if (seekingBy === generation) {
      if (seeking === slug) seeking = null
      // Not the line of a later search for the same address.
      if (printerPagesState.looking === slug) printerPagesState.looking = null
    }
  }
}

/** Opens a listed printer by the shared ways, without saving it: its name, Muon3D, then its address with consent. */
async function openListed (p: CloudNearbyPrinter, slug: string, isCurrent: () => boolean, accepted: boolean): Promise<boolean> {
  if (p.access === 'locked') {
    printerPagesState.notOpened = { slug, line: `${p.name} is locked: only people its owner has let in can open it.`, ask: false }
    return false
  }
  const name = secureNameOf({ secure_name: p.secureName })
  const entry: InstanceConfig = {
    name: p.name,
    apiUrl: name ? `https://${name}` : '',
    socketUrl: '',
    active: false,
    temporary: true,
    endpointId: p.printerId,
    mdnsHost: mdnsHostFromName(p.name) ?? `muon-${slug}.local`
  }
  const key = choiceKey(entry)
  if (accepted) allowPlain(key)
  return await openSavedPlain(entry, isCurrent, { plain: plainChosen(key), pressed: accepted, slug }) === true
}

interface PickedPrinter { id: string | null, name: string, instance: InstanceConfig | null }

/** The page of a printer, before it is gone to. */
export interface PrinterPage {
  slug: string;
  /** The person goes there now: from here on the address is this printer's. */
  take: () => void;
  /** For a push that failed: the page was not reached, and its pick goes with it (KAN-13809). */
  missed: (error: unknown) => void;
}

export function pageOf (o: PickedPrinter): PrinterPage {
  const page = (slug: string, pick: () => void, mine = 0): PrinterPage => ({
    slug,
    take: () => {
      const before = pickTurn
      pick()
      mine = pickTurn === before ? 0 : pickTurn
      if (setupHolds()) pressed = slug
    },
    missed: error => {
      if (pressed === slug && (!mine || mine === pickTurn)) pressed = null
      // Sent on to a sign-in, the person is still on the way; and what was picked since is not this one's to take back.
      if (!mine || mine !== pickTurn || isNavigationFailure(error, NavigationFailureType.redirected)) return
      holdPick(slug, null)
      justPicked = null
    }
  })
  const id = o.id?.toLowerCase()
  const known = knownPrinters().find(t => t.kind === 'cloud'
    ? t.printerId.toLowerCase() === id
    : t.kind === 'local' && (id ? t.instance.endpointId?.toLowerCase() === id : !!o.instance && t.instance.apiUrl === o.instance.apiUrl))
  // Pressed by its own key: any other that goes by the same address, picked earlier or not, gives way.
  if (known) return page(known.slug, () => pickPrinter(known.slug, targetId(known) || null))
  const slug = slugForMdnsHost(mdnsHostFromName(o.name)) ?? slugify(o.name)
  const listed = nearbyNamed(slug).find(p => p.printerId.toLowerCase() === id)
  if (listed) return page(slug, () => pickPrinter(slug, listed.printerId))
  const { instance } = o
  if (!instance) return page(slug, () => {})
  const own = slugForInstance(instance)
  return page(own, () => {
    printerPagesState.typed = instance
    // An older entry with another key may have this address already (KAN-13412).
    pickPrinter(own, id ?? null)
  })
}

/**
 * The page of a printer picked from a list, for `openPrinterAt` to open (KAN-13413): the one place that says why there is
 * no secure connection, and where a stop is for exactly this printer. `instance`: how it would be saved, where it is not.
 */
export function pageForPrinter (o: PickedPrinter): string {
  const page = pageOf(o)
  page.take()
  return page.slug
}

/** The person picked one of several printers of a name. */
export function openChosen (slug: string, printerId: string): Promise<boolean> {
  pickPrinter(slug, printerId)
  return openPrinterAt(slug, setupHolds())
}

/**
 * Keeps the address and the printer together:
 * - an address for another printer opens that printer;
 * - an old address without a printer goes to the printer Fluidd is on;
 * - once the printer's identity is known, an address made before it is
 *   corrected to the real one.
 */
/** The name of the page's printer while it is not the open one (printerSlugSource.ts). */
function pageWaits (route: { params?: { printer?: string } } | null | undefined = pageRouter?.currentRoute): string | null {
  const slug = route?.params?.printer
  if (!slug || isForeignSlug(slug) || isActiveSlug(slug)) return null
  return nameOnPage(slug)
}

/** The person is back on the page of the printer that is open: an open of another one, still on its way, is over. */
function backToOpen (slug: string): void {
  if (!opening || opening === slug || isActiveSlug(opening)) return
  noteOpenStarted(true)
  opening = null
  printerPagesState.notOpened = null
  openers?.cancelActivation?.()
}

let unfollow: (() => void) | null = null

export function installPrinterPages (router: VueRouter, how: PrinterOpeners): void {
  openers = how
  pageRouter = router
  setActiveSlugSource(activeSlug)
  setForeignSlugSource(isForeignSlug)
  setPageWaitsSource(pageWaits)
  // At each change, not at the press: an entry can move and be opened there in one go, and only between the two is it known by
  // what it kept.
  unfollow?.()
  unfollow = store.subscribe?.(({ type, payload }) => {
    if (!type.startsWith('config/')) return
    try { followEntry({ type, payload }) } catch (error) { console.error('The page could not follow its printer', error) }
  }) ?? null

  // KAN-13834: `reason` is one line for the whole app. What was said on the page of a printer that is not open is not said
  // over the open one on the way back to it, where it stood under "Connecting to" that one.
  let saidElsewhere: string | null = null

  router.afterEach((to, from) => {
    const slug = to.params.printer
    // From another page to All printers, by the rail, the header, the switcher or Back: no open takes the person away again.
    if (to.path === '/' && from?.path && from.path !== '/') noteAllPrinters()
    const clicked = pressed === slug && setupHolds()
    pressed = null
    landedOn(to, from?.params?.printer)
    if (onPage.slug !== slug) keepOnPage('', null)
    const left = from?.params?.printer
    if (left && left !== slug && !isActiveSlug(left)) saidElsewhere = printerPagesState.reason
    if (slug && saidElsewhere && isActiveSlug(slug)) {
      // Only those very words: what was said of the open printer since then stays.
      if (printerPagesState.reason === saidElsewhere) printerPagesState.reason = null
      saidElsewhere = null
    }
    if (slug && slug !== from?.params?.printer && isActiveSlug(slug)) backToOpen(slug)
    if (slug && !isActiveSlug(slug)) openPrinterAt(slug, clicked).catch(() => {})
    // A page that landed on the address made before the printer said who it
    // is (a bare /slice redirected while the identity was in flight) is
    // corrected as soon as it lands, or when the identity arrives (init.ts).
    else correctAddress(router)
  })
}

export interface LoginCheck {
  apiConnected: boolean;
  authenticated: boolean;
  /** The printer is reached through Muon3D, which never has Moonraker's login. */
  managed?: boolean;
  /** The printer the route names, if any. */
  routePrinter: string | undefined;
  routeName: string | null | undefined;
  printerIndependent: boolean;
}

/**
 * Whether the page on screen needs its printer's login. The route guard
 * lets a page for another printer in before that printer is on (it opens
 * after, in installPrinterPages), so the guard never asks that printer for
 * its password. Once it is on: connected, not signed in, and on its page.
 */
export function printerPageNeedsLogin (c: LoginCheck, isActive: (slug: string) => boolean = isActiveSlug): boolean {
  if (c.managed || !c.apiConnected || c.authenticated || c.printerIndependent) return false
  if (!c.routePrinter || c.routeName === 'Login') return false
  return isActive(c.routePrinter)
}

/** Replaces the address with the active printer's real slug, keeping the page. */
export function correctAddress (router: VueRouter): void {
  const route = router.currentRoute
  const slug = route.params.printer
  const active = activeSlug()
  takeOpenPage()
  if (!slug || !active || slug === active || !isActiveSlug(slug)) return
  router.replace(samePageFor(route, active)).catch(() => {})
}

/** Names a printer's page shares with every printer, so they open Printers (U2). */
const SHARED_HOSTS = new Set(['muon3d.local'])

/**
 * Whether this page is the printer's own page: served by the printer Fluidd
 * is on, at an address of its own. Its `/` opens that printer (U2).
 */
export function isPrintersOwnPage (apiUrl: string, location: Pick<Location, 'origin' | 'hostname'> = window.location): boolean {
  if (!apiUrl || isTransportApiUrl(apiUrl) || SHARED_HOSTS.has(location.hostname.toLowerCase())) return false
  try {
    return new URL(apiUrl).origin === location.origin
  } catch {
    return false
  }
}

/**
 * Where `/` goes on a printer's own page, known before the first frame: the
 * printer's page, so the list of every printer never draws first (KAN-2008).
 * It used to wait for the account to restore (a call to the console) and for
 * the printer's identity, and the page showed every saved, found and account
 * printer by name for that long, then jumped to this one. Null when `/` is
 * right: not the root, not the printer's own page, or no printer slug yet.
 */
export function ownPageHome (
  pathname: string,
  apiUrl: string,
  slug: string | null,
  location: Pick<Location, 'origin' | 'hostname'> = window.location
): string | null {
  if (pathname !== '/' || !slug || !isPrintersOwnPage(apiUrl, location)) return null
  return printerPath(slug)
}

/** The page of the printer Fluidd is on, or Printers with none. */
export function printerHomePath (): string {
  const slug = activeSlug()
  return slug ? printerPath(slug) : '/'
}
