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
import { normalId } from '@/services/muon-cloud/ids'
import Vue from 'vue'
import { gateRefusal, permissionRefused, requestRefused } from '@/services/managed-transport/refusal'
import { currentOpenGeneration, noteOpenStarted } from './generation'
import type VueRouter from 'vue-router'
import type { Route } from 'vue-router'
import store from '@/store'
import type { InstanceConfig } from '@/store/config/types'
import { httpClientActions } from '@/api/httpClientActions'
import { accountKnown, cloudState, reachablePrinters } from '@/services/muon-cloud/state'
import { isManagedApiUrl, isTransportApiUrl, isWebTransportApiUrl } from '@/services/muon-cloud/origin'
import { localSession } from '@/services/muon-cloud/local-session'
import { connectedByAddress, connectedByAnyAddress } from '@/services/muon-cloud/direct-address-state'
import type { SecureReach } from '@/services/muon-cloud/secure-head-start'
import { plainPage, plainWays } from '@/services/muon-cloud/known-addresses'
import { isLateLine, lnaSupported, mdnsHostFromName, noWayHereLine, secureNameOnlyBrowser, stillTryingLine } from '@/services/muon-cloud/ways-in'
import { beginOpen, endOpen, routeMode } from '@/services/muon-cloud/route-choice'
import { hasSession } from '@/services/muon-cloud/api'
import { discoveryState, instanceFor, lanAddresses, localNetworkPermission, mdnsHostFor, NEARBY_WAIT_MS, nearbyKnown, refreshCloudNearby, type CloudNearbyPrinter } from '@/services/muon-cloud/discovery'
import { mayTrySecureName, relayChosen, secureNameOf } from '@/services/secure-origin/hosted'
import { printerName } from '@/services/secure-origin'
import { savedSecureName } from '@/services/muon-cloud/saved-address'
import { wantsBluetoothFor } from '@/services/muon-ble/link'
import { allowPlain, lanUntried, plainChosen, wtTargetById } from '@/services/muon-cloud/wt-route'
import { setActiveSlugSource, setForeignSlugSource } from '@/router/printerSlugSource'
import { foreignRegistry, foreignSlug } from '@/services/foreign-printers/registry'
import type { ForeignPrinterRecord } from '@/services/foreign-printers/types'
import {
  isPrinterSlug,
  slugForAddress,
  slugForCloudPrinter,
  slugForIdentity,
  slugForMdnsHost,
  slugForNearby,
  slugSuffix,
  slugify,
  plainName
} from './slug'
import { freshNearby } from '@/services/muon-cloud/local-presence'
import { namesakesOf } from '@/services/muon-cloud/directory'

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
  choices: null as { slug: string, lead?: string, rows: Array<{ printerId: string, label: string, locked: boolean }> } | null,
  refused: null as { slug: string, printerId: string | null } | null,
  /** Why the last local open failed or is waiting, in one line, for the connecting screen (KAN-9478). */
  reason: null as string | null,
  /**
   * The printer an address names was not opened: why, and its own page (KAN-12442). `ask` when nothing is wrong and it
   * only waits for the person's click.
   */
  notOpened: null as { slug: string, line: string, page: string | null, ask: boolean, trying?: boolean, link?: string | null, action?: string } | null
})

const addressKey = (apiUrl: string) => apiUrl.replace(/\/+$/, '').toLowerCase()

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
  return (store.state.config.instances as InstanceConfig[]).filter(i => !isTransportApiUrl(i.apiUrl))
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
    // A printer the Wi-Fi search heard is opened by its address only once the person said so (KAN-12770).
    if (lan.searched && !account && !plainChosen(`${lan.endpointId ?? 'host'} ${lan.host}`)) continue
    targets.push(account
      ? { kind: 'cloud', slug, printerId: account.id }
      : { kind: 'local', slug, instance: { ...instanceFor(lan), temporary: true } })
    used.add(slug)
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
export function resolveSlug (slug: string, printers: PrinterTarget[] = knownPrinters()): PrinterTarget | null {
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

const OPENED_KEY = 'muon.openedBySlug'

/** The printer the person had open at an address in this tab, by id: a reload must reopen that one, not whichever saved entry shares the slug. */
export function openedAs (slug: string): string | null {
  try {
    const id = JSON.parse(sessionStorage.getItem(OPENED_KEY) ?? '{}')?.[slug]
    return typeof id === 'string' && id ? id.toLowerCase() : null
  } catch {
    return null
  }
}

/** Remembers which printer is open at `slug` (null: none is held against it). Kept for this tab only. */
export function rememberOpenedAs (slug: string, id: string | null | undefined): void {
  try {
    const map = JSON.parse(sessionStorage.getItem(OPENED_KEY) ?? '{}') ?? {}
    if (id) map[slug] = id.toLowerCase()
    else delete map[slug]
    sessionStorage.setItem(OPENED_KEY, JSON.stringify(map))
  } catch { /* no storage: a reload then goes by the address alone, as it did */ }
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
      // KAN-11383: not a saved printer, though it shares the saved one's address: a reload must come back to this one.
      rememberOpenedAs(slug, live.endpointId ?? live.learnedId ?? (typeof identity?.endpoint_id === 'string' ? identity.endpoint_id : null))
      return slug
    }
    rememberOpenedAs(slug, null)
    Vue.set(printerPagesState.learned, addressKey(apiUrl), slug)
    // Kept with the saved printer, so the next visit knows its slug at once.
    const mdnsHost = mdnsHostFor(identity)
    const endpointId = typeof identity?.endpoint_id === 'string' && identity.endpoint_id ? normalId(identity.endpoint_id) : undefined
    // KAN-9809: two printers can be saved at one address. It is the entry already holding this printer's id, else one with
    // no id yet; never an entry that names another printer (its id is not ours to overwrite).
    const here = savedInstances().filter(i => addressKey(i.apiUrl) === addressKey(apiUrl))
    const saved = here.find(i => endpointId && i.endpointId?.toLowerCase() === endpointId.toLowerCase()) ?? here.find(i => !i.endpointId)
    if (saved && ((mdnsHost && saved.mdnsHost !== mdnsHost) || (endpointId && saved.endpointId !== endpointId))) {
      store.commit('config/setUpdateInstanceName', {
        apiUrl: saved.apiUrl,
        sameAs: saved.endpointId ?? '',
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
    const target = resolveSlug(slug, targets)
    if (target?.kind !== 'local') return
    // KAN-11383: another printer than this saved one was open at this address: it is not made the one to start on.
    const back = openedAs(slug)
    if (back && target.instance.endpointId?.toLowerCase() !== back) return
    // Only the matched entry: two printers saved at one address (KAN-9809) are two entries.
    for (const i of instances) i.active = i === target.instance
    localStorage.setItem(storageKey, JSON.stringify(instances))
  } catch { /* no storage, or not ours to parse */ }
}

let opening: string | null = null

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
  const stop = () => {
    unwatch?.()
    clearTimeout(timer)
    if (nearbyWatchers.get(slug) === stop) nearbyWatchers.delete(slug)
  }
  nearbyWatchers.set(slug, stop)
  unwatch = watcher.$watch(() => besideSecureName(id), name => {
    if (!name) return
    stop()
    const isCurrent = () => generation === currentOpenGeneration() && pageRouter?.currentRoute?.params?.printer === slug
    if (!isCurrent() || isActiveSlug(slug)) return
    openOverSecureName(id, label, isCurrent)
      // Held on "Connect locally": it stays on this network and says so, never moved onto Muon3D by a late list.
      .then(opened => opened === 'refused' ? (heldLocal(id) ? (isCurrent() ? stayedLocal(label, slug) : false) : openViaAccount(id, isCurrent)) : opened)
      .catch(error => {
        if (isCurrent() && permissionRefused(error)) printerPagesState.refused = { slug, printerId: id }
      })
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
    // Its saved address is plain already: the person used it that way, so "Try again" may too.
    return await openSavedPlain(instance, isCurrent, true)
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
  printerPagesState.reason = `${label} did not accept this browser on your own network. It stays on this network, as you chose; choose Auto or Muon3D to reach it through your account.`
  printerPagesState.notOpened = { slug, line: printerPagesState.reason, page: null, ask: false }
  return false
}

/** Whether the person picked "Connect locally" for this printer in this tab. */
function heldLocal (id: string | null | undefined): boolean {
  return !!id && routeMode(id) === 'lan'
}

/**
 * On the https page, a saved printer held at a plain http address: its best way in, in Jack's order (23 Nov). Its secure
 * name, then Muon3D where the account holds it online, and only then its plain address, and that only when `plain`: the
 * person clicked, or opened it that way before. Whoever can block the secure name must not choose the plain one, so this
 * is asked afresh on every reload (KAN-12442). A refusal of the Muon3D route throws: it carried the person's session.
 */
async function openSavedPlain (instance: InstanceConfig, isCurrent: () => boolean, plain: boolean): Promise<boolean | 'stale'> {
  const id = instance.endpointId
  // The account is read while the service's list is: an unlinked printer has only the plain way, and must not wait twice.
  // Signed out there is no account to wait for. A printer never seen here at a secure name waits a moment for the list to
  // name one; a service that is slow or blocked then no longer holds up the only way in.
  const account = hasSession() ? accountKnown() : Promise.resolve()
  const known = !!besideSecureName(id)
  if (!known) await nearbyKnown(plain ? NEARBY_WAIT_PLAIN_MS : NEARBY_WAIT_MS)
  if (!isCurrent()) return 'stale'
  const viaName = await openOverSecureName(id, instance.name, isCurrent, { headStart: true, temporary: instance.temporary })
  if (viaName === true || viaName === 'stale') return viaName
  // Still unanswered after its head start: the next routes start beside it (KAN-9748).
  const slow = typeof viaName === 'object' ? viaName : null
  const secureAgain = () => openOverSecureName(id, instance.name, isCurrent, { probe: slow?.slow, temporary: instance.temporary })
  // Said from the end of the head start, unless Muon3D is about to carry it.
  const stillTrying = () => { if (slow && isCurrent()) sayStillTrying(instance.name, slugForInstance(instance), id) }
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
  if (viaName === 'refused' && heldLocal(id)) return stayedLocal(instance.name, slugForInstance(instance))
  if (viaName === 'refused') return false
  const name = besideSecureName(id)
  // No plain way in this browser and not on the account: said at once, while the name is still being asked (KAN-9748).
  const stuck = !!name && secureNameOnlyBrowser() && !lanUntried(id) && !cloudState.printers.some(p => p.id === id)
  if (stuck && !slow) sayNoWayHere(instance)
  // Why the plain address did not open it, kept if the name does not either.
  let said: string | null = null
  if (plain && lnaSupported()) {
    // A secure name that answered by the time the address did is taken instead.
    let answered = false
    slow?.slow.then(reach => { answered = reach === 'reached' }, () => {})
    // Its addresses on this network are in the service's list, where that was not waited for above.
    if (known) await nearbyKnown(NEARBY_WAIT_PLAIN_MS)
    if (!isCurrent()) return 'stale'
    const byAddress = await openByAddress(instance, () => isCurrent() && !answered)
    if (byAddress === true || !isCurrent() || (byAddress === 'stale' && !answered)) return byAddress
    if (byAddress === false) said = printerPagesState.reason
  }
  if (!slow) {
    if (!plain && lnaSupported() && besideSecureName(id)) await offerPlain(instance, printerPagesState.reason)
    listedLater(instance)
    return false
  }
  // Nothing else opened it: the name gets the rest of its time.
  stillTrying()
  const late = await secureAgain()
  if (late === 'stale') return late
  if (late === true) printerPagesState.notOpened = null
  else if (!isLateLine(printerPagesState.reason, instance.name)) {
    // The wait is over: its line goes.
    if (printerPagesState.notOpened?.trying) printerPagesState.notOpened = null
    if (stuck) sayNoWayHere(instance)
    else if (said) printerPagesState.reason = said
  }
  // KAN-12763: a printer saved by its name, never opened without encryption: one true line and the person's choice.
  if (late !== true && !plain && lnaSupported() && name) await offerPlain(instance, printerPagesState.reason)
  if (late !== true) listedLater(instance)
  return late === true
}

/** Whether this page cannot yet tell if the secure way is offered for it, and the person has not chosen the plain one. */
const unknownWhetherOffered = (id: string | null | undefined): boolean =>
  currentWtPage() && !discoveryState.cloudChecked && !(!!id && plainChosen(id))

/** A saved printer nothing opened before the service's list was read (KAN-9628). */
function listedLater (instance: InstanceConfig): void {
  const id = instance.endpointId
  if (id) whenRouteListed(slugForInstance(instance), () => wtTargetById(id) ? { printerId: id, name: instance.name } : null)
}

/** Nothing has opened the printer and its name is slow: said at once, with Try again and linking (KAN-9748). */
function sayStillTrying (label: string, slug: string, id: string | null | undefined): void {
  const line = stillTryingLine(label)
  printerPagesState.reason = line
  const link = cloudState.printers.some(p => p.id === id) ? null : id ?? null
  printerPagesState.notOpened = { slug, line, page: null, ask: false, trying: true, link }
}

/** Warn, don't block (KAN-12763): why it did not open, and one button to connect without encryption. */
async function offerPlain (instance: InstanceConfig, reason: string | null): Promise<void> {
  const id = instance.endpointId ?? null
  // The browser keeps this page off the network: a button could not work, and that is the reason to give.
  if (await localNetworkPermission() === 'denied') {
    if (reason) printerPagesState.notOpened = { slug: slugForInstance(instance), line: reason, page: null, ask: false }
    return
  }
  const line = isLateLine(reason, instance.name) && reason ? reason : `${instance.name}'s secure address isn't answering on this network.`
  printerPagesState.reason = line
  const link = cloudState.printers.some(p => p.id === id) ? null : id
  printerPagesState.notOpened = { slug: slugForInstance(instance), line, page: null, ask: true, action: PLAIN_ACTION, link }
}

function sayNoWayHere (instance: InstanceConfig): void {
  const id = instance.endpointId ?? null
  const beside = discoveryState.cloud.find(p => !!id && p.printerId.toLowerCase() === id.toLowerCase())
  const line = noWayHereLine(instance.name)
  printerPagesState.reason = line
  // Its own page stays offered, as a link the person may open.
  printerPagesState.notOpened = { slug: slugForInstance(instance), line, page: plainPage(plainWays({ id, saved: [instance], beside }), beside, true), ask: false }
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

/** The button that is consent to connect without encryption; no other press is (KAN-12763). */
const PLAIN_ACTION = 'Connect without encryption'

/** The button that opens the printer with the saved one's name and a new identity (KAN-11383). */
const OPEN_IT_ACTION = 'Open it'

/**
 * The printers listed beside this browser that go by a saved printer's name with another identity, while the saved one
 * is not here itself (KAN-11383). A name is no identity: these are offered to the person and never opened or joined.
 */
export function namesakesFor (instance: InstanceConfig): CloudNearbyPrinter[] {
  const id = instance.endpointId?.toLowerCase()
  if (!id || instance.temporary || isTransportApiUrl(instance.apiUrl)) return []
  const listed = freshNearby({ cloudNearby: discoveryState.cloud, cloudNearbyAt: discoveryState.cloudAt })
  const here = listed.some(c => c.printerId.toLowerCase() === id) ||
    discoveryState.found.some(l => !l.searched && l.endpointId?.toLowerCase() === id) ||
    cloudState.printers.some(p => p.id.toLowerCase() === id && p.online)
  if (here) return []
  const taken = new Set([...cloudState.printers.map(p => p.id), ...savedInstances().map(i => i.endpointId)]
    .filter((v): v is string => !!v).map(v => v.toLowerCase()))
  return namesakesOf(instance, listed, taken)
}

/** The listed printer that was open under `slug` before a reload, when it is not the saved printer the slug names. */
async function reopenedFor (slug: string, instance: InstanceConfig): Promise<CloudNearbyPrinter | null> {
  const id = openedAs(slug)
  if (!id || instance.endpointId?.toLowerCase() === id) return null
  if (!discoveryState.cloudChecked) {
    refreshCloudNearby().catch(() => {})
    await nearbyKnown(NEARBY_WAIT_MS)
  }
  return discoveryState.cloud.find(c => c.printerId.toLowerCase() === id) ?? null
}

/** The ids of those printers for the saved printer an address names, joined: what changes when one appears or goes. */
export function namesakeKeyFor (slug: string): string {
  const target = resolveSlug(slug)
  return target?.kind === 'local' ? namesakesFor(target.instance).map(p => p.printerId).sort().join() : ''
}

/**
 * What the page of a saved printer that is not here says when printers here go by its name: that they are not it, and
 * what the person may do. One: "Open it", which opens exactly that printer, the secure way first, only on the press.
 * Several: none is guessed, the person picks. Nothing is joined, saved or removed by this.
 */
async function holdForNamesake (slug: string, instance: InstanceConfig, namesakes: CloudNearbyPrinter[], clicked: boolean): Promise<boolean> {
  // An open of the saved printer that is still waiting must not write over what this says.
  noteOpenStarted()
  // The one the person chose in this tab, if it is still here; else the only one; with several, none.
  const chosenOne = namesakes.find(p => p.printerId === chosen.get(slug))
  const picked = chosenOne ?? (namesakes.length === 1 ? namesakes[0] : undefined)
  if (!picked) {
    printerPagesState.notOpened = null
    printerPagesState.choices = {
      slug,
      lead: `${instance.name} isn't on this network, and more than one printer here has its name. Choose the one you want.`,
      rows: namesakes.map(p => ({ printerId: p.printerId, locked: p.access === 'locked', label: [p.name, p.localAddrs[0]].filter(Boolean).join(' at ') || p.name }))
    }
    return false
  }
  if (!clicked && !chosenOne) {
    printerPagesState.choices = null
    printerPagesState.notOpened = picked.access === 'locked'
      ? { slug, line: `${instance.name} isn't on this network. A printer with the same name and a new identity is, and it is locked: only people its owner has let in can open it.`, page: null, ask: false }
      : {
          slug,
          line: `${instance.name} isn't on this network. A printer with the same name and a new identity is. This is probably your ${plainName(instance.name)} after a factory reset.`,
          page: null,
          ask: true,
          action: OPEN_IT_ACTION
        }
    return false
  }
  if (seeking === slug) return true
  chosen.set(slug, picked.printerId)
  const offer = printerPagesState.notOpened
  // Only the button that said so is consent to connect without encryption.
  const accepted = clicked && offer?.action === PLAIN_ACTION && offer.slug === slug
  printerPagesState.notOpened = null
  printerPagesState.choices = null
  printerPagesState.refused = null
  if (accepted) allowPlain(picked.printerId)
  seeking = slug
  const generation = noteOpenStarted()
  const routeAtStart = pageRouter?.currentRoute?.params?.printer
  const isCurrent = () => {
    const here = pageRouter?.currentRoute?.params?.printer
    return generation === currentOpenGeneration() && (here === routeAtStart || here === slug)
  }
  beginOpen()
  try {
    const opened = await openListed(picked, slug, isCurrent, accepted)
    if (!opened && isCurrent() && !printerPagesState.notOpened) {
      printerPagesState.notOpened = { slug, line: printerPagesState.reason ?? `${picked.name} didn't open`, page: null, ask: false }
    }
    return opened
  } catch (error) {
    if (!isCurrent()) return false
    if (permissionRefused(error)) printerPagesState.refused = { slug, printerId: picked.printerId }
    else printerPagesState.notOpened = { slug, line: `${picked.name} didn't open`, page: null, ask: false }
    return false
  } finally {
    endOpen()
    if (seeking === slug) seeking = null
  }
}

/** The secure name's probe, still running after its head start (connect-in-place's 'slow'). */
interface SlowName { slow: Promise<SecureReach> }

/**
 * On the https page, a printer the service puts beside this browser opens in place over its secure name (KAN-9478).
 * False when it has none, or the name did not answer: `printerPagesState.reason` then says why where the browser can tell.
 * 'stale' when another open or a removal came while it waited: it then touches nothing, and takes back only a line it set.
 */
async function openOverSecureName (id: string | null | undefined, label: string, isCurrent?: () => boolean): Promise<boolean | 'stale' | 'refused'>
async function openOverSecureName (id: string | null | undefined, label: string, isCurrent: (() => boolean) | undefined, o: { headStart?: boolean, probe?: Promise<SecureReach>, temporary?: boolean }): Promise<boolean | 'stale' | 'refused' | SlowName>
async function openOverSecureName (id: string | null | undefined, label: string, isCurrent?: () => boolean, o: { headStart?: boolean, probe?: Promise<SecureReach>, temporary?: boolean } = {}): Promise<boolean | 'stale' | 'refused' | SlowName> {
  const owner = ++reasonOwner
  const current = () => !isCurrent || isCurrent()
  const say = (line: string | null) => {
    printerPagesState.reason = line
    reasonOwner = owner
  }
  const name = besideSecureName(id)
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
    result = await c.connectInPlace({ name, label, endpointId: id, printerId: id, isCurrent, headStart: o.headStart && !o.probe, probe: o.probe, stillShown: isCurrent, temporary: o.temporary })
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
    return { slow: result.probe }
  }
  const line = name ? c.openFailureLine({ why: result.why, printerId: id, label, secureName: name }) : null
  say(line)
  // A slow printer: the page says so, with Try again (KAN-9748).
  const page = pageRouter?.currentRoute?.params?.printer
  if (isLateLine(line, label) && line && page) printerPagesState.notOpened = { slug: page, line, page: null, ask: false }
  return false
}

/**
 * On the https page, a saved printer with no secure name to use: found and opened in place at whichever of its known
 * ways it answers at (KAN-12442). KAN-9478 moves a stale address to the nearby secure name; a printer that holds no
 * certificate has none, and the address it was saved at was the only one ever tried. Says why it failed in `reason`.
 */
async function openByAddress (instance: InstanceConfig, isCurrent: () => boolean, slug = slugForInstance(instance)): Promise<boolean | 'stale'> {
  const c = openers?.secure
  if (!c?.connectByAddress) return false
  const id = instance.endpointId ?? null
  const beside = discoveryState.cloud.find(p => !!id && p.printerId.toLowerCase() === id.toLowerCase())
  // Where this page's own search heard the printer say it is this one: a claim, so it is only asked, and the answer's own id decides.
  const heard = id ? discoveryState.found.find(l => !l.searched && l.endpointId?.toLowerCase() === id.toLowerCase()) : undefined
  const addrs = plainWays({ id, saved: [instance], beside, hosts: heard ? lanAddresses(heard) : [] })
  // The list that says whether the secure way is offered is not in yet: a remembered address is asked about too.
  if (unknownWhetherOffered(id)) {
    await offerPlain(instance, printerPagesState.reason)
    listedLater(instance)
    return false
  }
  let result: Awaited<ReturnType<NonNullable<SecureNameOpener['connectByAddress']>>>
  try {
    result = await c.connectByAddress({
      addrs, label: instance.name, printerId: id, endpointId: id, temporary: instance.temporary, names: [beside?.name, instance.mdnsHost?.replace(/\.local$/i, '')], isCurrent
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
  const page = plainPage(addrs, beside, result.why === 'unreachable' || result.why === 'mismatch')
  const said = c.directFailure?.(instance.name, result, page)
  if (said) {
    printerPagesState.reason = [said.line, said.detail].filter(Boolean).join(' ')
    // The secure way without the name failed: the unencrypted one takes the button that says so (KAN-12763, KAN-12770).
    const offer = result.why === 'unencrypted'
    printerPagesState.notOpened = { slug, line: printerPagesState.reason, page, ask: offer, ...(offer ? { action: PLAIN_ACTION } : {}) }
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
async function openViaAccount (id: string | null | undefined, isCurrent: () => boolean): Promise<boolean> {
  if (!id || !openers || !isCurrent() || !cloudState.printers.some(p => p.id === id && p.online)) return false
  await openers.activateCloudPrinter(id)
  return true
}

function hostnameOf (url: string): string | null {
  try { return new URL(url).hostname } catch { return null }
}

/** How a printer is opened: `services/muon-cloud/activate`, handed in by main.ts. */
export interface PrinterOpeners {
  activateLocalPrinter: (instance: InstanceConfig) => Promise<boolean>
  activateCloudPrinter: (printerId: string) => Promise<void>
  /** `services/muon-cloud/connect-in-place`: opening over a printer's secure name (KAN-9478). */
  secure?: SecureNameOpener
}

export interface SecureNameOpener {
  connectInPlace: (o: { name: string | null, label: string, endpointId?: string | null, printerId?: string | null, isCurrent?: () => boolean, headStart?: boolean, probe?: Promise<SecureReach>, stillShown?: () => boolean, temporary?: boolean }) =>
    Promise<{ ok: true } | { ok: false, why: string, probe?: Promise<SecureReach> }>
  permissionLine: (permission: string) => string | null
  openFailureLine: (o: { why: string, printerId: string | null | undefined, label: string, secureName: string }) => string | null
  /** `services/muon-cloud/direct-address`: a printer with no secure name, at the address it answers at (KAN-12442). */
  connectByAddress?: (o: {
    addrs: ReadonlyArray<unknown>, label: string, printerId?: string | null, endpointId?: string | null, temporary?: boolean, names?: ReadonlyArray<string | null | undefined>, isCurrent?: () => boolean
  }) => Promise<{ ok: true } | { ok: false, why: string, tried?: string[] }>
  directFailure?: (label: string, result: { why: string, tried?: string[] }, page: string | null) => { line: string, detail?: string } | null
}

// Handed in rather than imported: activate.ts imports init.ts, which imports
// this module.
let openers: PrinterOpeners | null = null

/**
 * Opens the printer an address names, unless Fluidd is on it already.
 * Resolves false when no printer this browser knows has that slug. `clicked`: the person pressed Open for it here.
 */
export async function openPrinterAt (slug: string, clicked = false): Promise<boolean> {
  if (isActiveSlug(slug)) {
    printerPagesState.missing = null
    return true
  }
  stopListed()
  printerPagesState.looking = null
  printerPagesState.choices = null
  const target = resolveSlug(slug)
  if (!target) {
    // A printer this browser never saved and the account does not hold: the service's list of this network may name it.
    if (mayTrySecureName()) return await openUnsaved(slug, clicked)
    printerPagesState.missing = slug
    return false
  }
  printerPagesState.missing = null
  // KAN-11383: a saved printer that is not here, while printers that are here go by its name with another identity.
  if (target.kind === 'local') {
    const namesakes = namesakesFor(target.instance)
    // A reload: the printer that was open under this address, told apart by its id, comes back, not the saved one.
    const back = await reopenedFor(slug, target.instance)
    if (back) {
      chosen.set(slug, back.printerId)
      if (!namesakes.some(p => p.printerId === back.printerId)) namesakes.unshift(back)
    }
    if (namesakes.length) return await holdForNamesake(slug, target.instance, namesakes, clicked)
  }
  // Try again while the slow name is still being waited for starts afresh.
  if (opening === target.slug && !(clicked && printerPagesState.notOpened?.trying)) return true
  printerPagesState.refused = null
  // Consent to connect without encryption is only the press on a button that said so (KAN-12763): "Try again" is not.
  // The offer must be this printer's.
  const offer = printerPagesState.notOpened
  const accepted = clicked && !!offer?.action && (offer.slug === slug || offer.slug === target.slug || resolveSlug(offer.slug)?.slug === target.slug)
  // That press is the choice the `ws://` gate asks for too (KAN-12770).
  const acceptedFor = target.kind === 'local' ? target.instance.endpointId : target.kind === 'cloud' ? target.printerId : null
  if (accepted && acceptedFor) allowPlain(acceptedFor)
  printerPagesState.notOpened = null
  opening = target.slug
  const generation = noteOpenStarted()
  const routeAtStart = pageRouter?.currentRoute?.params?.printer
  // A move to this same printer's page, from "/" or an old name of it, is no change of mind (KAN-12763).
  const isCurrent = () => {
    const here = pageRouter?.currentRoute?.params?.printer
    return generation === currentOpenGeneration() && (here === routeAtStart || here === slug || here === target.slug)
  }
  beginOpen()
  try {
    if (target.kind === 'foreign') return true
    if (!openers) return false
    // KAN-12763: a printer saved by its secure name takes the same ways in as any other. A network that hides the name
    // leaves Muon3D and, where the person opened it that way before or clicks, its plain address.
    const named = savedByName(target)
    if (named) {
      const before = connectedByAnyAddress(named.endpointId)
      const opened = await openSavedPlain(named, isCurrent, accepted || before)
      return opened === true
    }
    if (target.kind === 'local') {
      // A saved http address is never connected by itself from the https site (the address in the bar, a reload, a
      // saved route): even the probe is an http request, and the tab loses its lock ("Not secure"). It is opened by
      // the person, from the printer's tile, which tries the secure name first. The one exception: this browser
      // connected this printer by this very address (its secure name did not resolve), so a reload or a deep link
      // reconnects the same way.
      if (location.protocol === 'https:') target.instance = plainTwin(target.instance) ?? target.instance
      if (location.protocol === 'https:' && /^http:/i.test(target.instance.apiUrl)) {
        const id = target.instance.endpointId
        const before = connectedByAddress(id, hostnameOf(target.instance.apiUrl))
        const opened = await openSavedPlain(target.instance, isCurrent, accepted || before)
        if (opened) return opened === true
        // A browser that cannot reach it from here says so itself, unless the page already says what to do (KAN-9748).
        const told = !!printerPagesState.notOpened
        if ((clicked || before) && !lnaSupported() && !told && !unknownWhetherOffered(id)) return await openers.activateLocalPrinter(target.instance)
        if (!besideSecureName(id) && isCurrent()) {
          // KAN-9478: the list may still land with a secure name.
          retryWhenNearbyLands(target.slug, id, target.instance.name, generation)
          // KAN-12442: it has only a plain address, so it waits for a click. It used to say "Opening" for ever.
          if (!accepted && !before) {
            printerPagesState.notOpened = {
              slug: target.slug,
              line: `${target.instance.name} connects over your own network, without encryption, so ${location.host} opens it when you choose to.`,
              page: null,
              ask: true,
              action: PLAIN_ACTION
            }
          }
        }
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
    if (mayTrySecureName() && !relayChosen(target.printerId) && !wantsBluetoothFor(target.printerId)) {
      let viaName = await openOverSecureName(target.printerId, label, isCurrent, { headStart: true })
      if (viaName === 'stale') return false
      if (viaName === true) return true
      // Held on "Connect locally" there is no relay to start beside it; a plain address is asked as for a failed name.
      if (typeof viaName === 'object' && heldLocal(target.printerId)) {
        viaName = await openOverSecureName(target.printerId, label, isCurrent, { probe: viaName.slow })
        if (viaName === 'stale') return false
        if (viaName === true) return true
      }
      if (typeof viaName === 'object') slow = viaName
      // Held on "Connect locally": this network's other ways in, or it says why not. Not Muon3D (KAN-12442).
      if (heldLocal(target.printerId) && isCurrent()) {
        // The printer refused the sessionless request over its secure name: it would refuse a plain one the same.
        if (viaName === 'refused') return stayedLocal(label, target.slug)
        // The plain address is unencrypted: only on a click, or where this browser opened the printer that way before.
        // A choice that only ever used the secure name waits for the click, as a saved plain printer does.
        if (!accepted && !connectedByAnyAddress(target.printerId)) {
          printerPagesState.notOpened = {
            slug: target.slug,
            line: `${label} connects over your own network, without encryption, so ${location.host} opens it when you choose to.`,
            page: null,
            ask: true,
            action: PLAIN_ACTION
          }
          return false
        }
        const saved = savedInstances().find(i => i.endpointId?.toLowerCase() === target.printerId.toLowerCase() && /^http:/i.test(i.apiUrl))
        return await openByAddress(saved ?? { name: label, apiUrl: '', socketUrl: '', active: false, endpointId: target.printerId }, isCurrent, target.slug) === true
      }
    }
    if (!isCurrent()) return false
    try {
      await openers.activateCloudPrinter(target.printerId)
    } catch (error) {
      if (!slow || permissionRefused(error)) throw error
      // Muon3D did not carry it: the secure name, still being asked, gets the rest of its time (KAN-9748).
      sayStillTrying(label, target.slug, target.printerId)
      if (await openOverSecureName(target.printerId, label, isCurrent, { probe: slow.slow }) !== true) throw error
    }
    return true
  } catch (error) {
    if (!permissionRefused(error)) throw error
    if (isCurrent() && target.kind !== 'foreign') {
      const printerId = target.kind === 'cloud' ? target.printerId : target.instance.endpointId ?? null
      printerPagesState.refused = { slug, printerId }
    }
    return false
  } finally {
    endOpen()
    opening = null
  }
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
    printerOnNow() === openAtStart
  let unwatch: (() => void) | null = null
  const stop = () => {
    unwatch?.()
    clearTimeout(timer)
    if (nearbyWatchers.get(slug) === stop) nearbyWatchers.delete(slug)
  }
  nearbyWatchers.set(slug, stop)
  unwatch = watcher.$watch(() => find()?.printerId ?? null, () => {
    const found = find()
    if (!found) return
    stop()
    if (!isCurrent() || isActiveSlug(slug)) return
    beginOpen()
    openOverSecureName(found.printerId, found.name, isCurrent)
      .then(opened => {
        if (opened !== true) return
        printerPagesState.missing = null
        printerPagesState.notOpened = null
      })
      .catch(() => {})
      .finally(endOpen)
  })
  const timer = setTimeout(stop, 60_000)
}

/**
 * The printers on this network that go by `slug`: every row of that name counts, locked ones and those with no secure
 * name too, so one that borrows another's name opens nothing by itself.
 */
export function nearbyNamed (slug: string): CloudNearbyPrinter[] {
  // A name of several words ("Living Room e5ca") has no `.local` name of its own: its words make the address.
  return discoveryState.cloud.filter(p => slugForMdnsHost(mdnsHostFromName(p.name)) === slug || slugify(p.name) === slug ||
    slugForNearby({ id: p.printerId, name: p.name }) === slug)
}

/** Signed in, and the account's printers not known yet: one of them may be the printer an address names. */
// A request for it that failed leaves no account or no list: that is unknown too.
const accountUnknown = (): boolean => hasSession() && (!cloudState.ready || !cloudState.account || !cloudState.printersAsOf)

/**
 * The one listed printer an address that nobody knows stands for, for a stop: the one the person chose, listed or not;
 * else the only one of that name. Null while it could be one of the account's own, and with two of a name.
 */
export function unsavedFor (slug: string): { id: string, name: string, secureName: string | null } | null {
  const named = nearbyNamed(slug)
  const pick = chosen.get(slug)
  if (pick) {
    const p = named.find(n => n.printerId === pick)
    return { id: pick, name: p?.name ?? slug, secureName: secureNameOf({ secure_name: p?.secureName }) }
  }
  if (accountUnknown() || named.length !== 1) return null
  return { id: named[0].printerId, name: named[0].name, secureName: secureNameOf({ secure_name: named[0].secureName }) }
}

/** Which of several the person picked for an address, kept for this tab. */
const chosen = new Map<string, string>()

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
    if (stillHere()) openPrinterAt(slug).catch(() => {})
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

/** An address for a printer only the service's list can name (a reload of one opened from the list, or a link). */
async function openUnsaved (slug: string, clicked: boolean): Promise<boolean> {
  if (seeking === slug) return true
  const offer = printerPagesState.notOpened
  const accepted = clicked && !!offer?.action && offer.slug === slug
  printerPagesState.notOpened = null
  printerPagesState.refused = null
  printerPagesState.missing = null
  seeking = slug
  const generation = noteOpenStarted()
  const routeAtStart = pageRouter?.currentRoute?.params?.printer
  const isCurrent = () => {
    const here = pageRouter?.currentRoute?.params?.printer
    return generation === currentOpenGeneration() && (here === routeAtStart || here === slug)
  }
  beginOpen()
  try {
    if (!discoveryState.cloudChecked || accountUnknown()) {
      printerPagesState.looking = slug
      if (!discoveryState.cloudChecked) refreshCloudNearby().catch(() => {})
      // Both: a printer of the account's own must never lose to a namesake the list happened to bring first.
      await Promise.all([nearbyKnown(NEARBY_WAIT_MS), accountUnknown() ? accountKnown() : Promise.resolve()])
    }
    if (!isCurrent()) return false
    printerPagesState.looking = null
    if (resolveSlug(slug)) {
      seeking = null
      return await openPrinterAt(slug, clicked)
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
      whenListed(slug)
      printerPagesState.choices = {
        slug,
        rows: named.map(p => ({ printerId: p.printerId, locked: p.access === 'locked', label: [p.name, p.localAddrs[0]].filter(Boolean).join(' at ') }))
      }
      return false
    }
    // That press is the choice the `ws://` gate asks for too (KAN-12770).
    if (accepted) allowPlain(picked.printerId)
    const opened = await openListed(picked, slug, isCurrent, accepted)
    // Never "Opening" for ever: where nothing opened and nothing was said, that is said.
    if (!opened && isCurrent() && !printerPagesState.notOpened) {
      printerPagesState.notOpened = { slug, line: printerPagesState.reason ?? `${picked.name} didn't open`, page: null, ask: false }
    }
    return opened
  } catch (error) {
    if (!isCurrent()) return false
    if (permissionRefused(error)) printerPagesState.refused = { slug, printerId: chosen.get(slug) ?? nearbyNamed(slug)[0]?.printerId ?? null }
    // Anything else that stopped it, a printer that wants a sign-in among them, is said too (KAN-12801).
    else printerPagesState.notOpened = { slug, line: `${nearbyNamed(slug)[0]?.name ?? slug} didn't open`, page: null, ask: false }
    return false
  } finally {
    endOpen()
    if (seeking === slug) seeking = null
    if (printerPagesState.looking === slug) printerPagesState.looking = null
  }
}

/** Opens a listed printer by the shared ways, without saving it: its name, Muon3D, then its address with consent. */
async function openListed (p: CloudNearbyPrinter, slug: string, isCurrent: () => boolean, accepted: boolean): Promise<boolean> {
  if (p.access === 'locked') {
    printerPagesState.notOpened = { slug, line: `${p.name} is locked: only people its owner has let in can open it.`, page: null, ask: false }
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
  const before = connectedByAnyAddress(p.printerId)
  const opened = await openSavedPlain(entry, isCurrent, accepted || before)
  // With no secure name there is only the address, and that waits for the button as ever.
  if (opened === false && !name && !before && !accepted && lnaSupported() && isCurrent()) {
    printerPagesState.notOpened = {
      slug,
      line: `${p.name} connects over your own network, without encryption, so ${location.host} opens it when you choose to.`,
      page: null,
      ask: true,
      action: PLAIN_ACTION
    }
  }
  return opened === true
}

/** The person picked one of several printers of a name. */
export function openChosen (slug: string, printerId: string): Promise<boolean> {
  chosen.set(slug, printerId)
  return openPrinterAt(slug)
}

/**
 * Keeps the address and the printer together:
 * - an address for another printer opens that printer;
 * - an old address without a printer goes to the printer Fluidd is on;
 * - once the printer's identity is known, an address made before it is
 *   corrected to the real one.
 */
export function installPrinterPages (router: VueRouter, how: PrinterOpeners): void {
  openers = how
  pageRouter = router
  setActiveSlugSource(activeSlug)
  setForeignSlugSource(isForeignSlug)

  router.afterEach((to) => {
    const slug = to.params.printer
    if (slug && !isActiveSlug(slug)) openPrinterAt(slug).catch(() => {})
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
