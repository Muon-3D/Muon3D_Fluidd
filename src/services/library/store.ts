/**
 * The Library as Fluidd shows it: whether it is on, what it holds, the
 * account's preferences and the storage used, kept for the account signed
 * in now.
 *
 * Kept outside Vuex, as the account is (muon-cloud/state.ts): Fluidd resets
 * its whole store every time it switches printer, and the Library belongs
 * to the account, not to a printer. A change of account starts it again.
 */
import Vue, { watch } from 'vue'
import { cloudState } from '@/services/muon-cloud/state'
import {
  createLibraryClient,
  describeLibraryError,
  LibraryError,
  notSignedIn,
  type LibraryClient,
  type LibraryInfo,
  type LibraryItem,
  type Preferences,
  type PreferencesPatch,
  type PrintedEvent,
  type StorageKind,
  type Version
} from './api'
import { modelsAssertion } from './assertion'
import { ownerCall, ownerClient, ownerTransport } from './owner'
import { forgetOwnRecents } from './recents'
import { syncFeed } from './feed'
import { libraryPromise } from './promise'
import { cleanName, saveToLibrary, type SaveProgress, type SaveRequest } from './save'

export interface LibraryState {
  /** The account the rest belongs to. */
  account: string | null;
  /** The service has answered for this account at least once. */
  checked: boolean;
  busy: boolean;
  enabled: boolean;
  promiseVersion: string | null;
  /** When the files of a Library turned off are deleted. */
  purgeAfter: string | null;
  /** Off because it was turned off (the service still has a past consent, or it was turned off here), not never on. */
  withdrawn: boolean;
  usedBytes: number | null;
  quotaBytes: number | null;
  /** The used space split by kind, only when the service sends it. */
  usedByKind: Partial<Record<StorageKind, number>> | null;
  preferences: Preferences | null;
  items: Record<string, LibraryItem>;
  rev: number;
  /** The list has been read at least once. */
  synced: boolean;
  feedLoading: boolean;
  error: string | null;
  errorCode: string | null;
}

function blank (account: string | null): LibraryState {
  return {
    account,
    checked: false,
    busy: false,
    enabled: false,
    promiseVersion: null,
    purgeAfter: null,
    withdrawn: false,
    usedBytes: null,
    quotaBytes: null,
    usedByKind: null,
    preferences: null,
    items: {},
    rev: 0,
    synced: false,
    feedLoading: false,
    error: null,
    errorCode: null
  }
}

export const libraryState = Vue.observable<LibraryState>(blank(null))
let errorSource: 'library' | 'feed' | null = null

let client: LibraryClient = createLibraryClient({ assertion: modelsAssertion, owner: ownerClient, ownerTransport, ownerCall })

export function libraryClient (): LibraryClient {
  return client
}

/** For the specs: a client over a fake service. */
export function setLibraryClient (next: LibraryClient) {
  client = next
}

/** Starts the Library again for `account` (null: signed out). */
export function resetLibrary (account: string | null) {
  Object.assign(libraryState, blank(account))
  errorSource = null
}

function setError (error: unknown, source: 'library' | 'feed' = 'library') {
  libraryState.error = describeLibraryError(error)
  libraryState.errorCode = error instanceof LibraryError ? error.code : null
  errorSource = source
}

function clearItems () {
  libraryState.items = {}
  libraryState.rev = 0
  libraryState.synced = false
}

/**
 * A deliberate turn-off is remembered per account here too: the service
 * forgets the account once its files are purged, and an account it has never
 * seen must not be told apart from one that said no (KAN-735).
 */
const TURNED_OFF_KEY = 'muon.library.turned-off.'

function turnedOffHere (account: string | null): boolean {
  if (!account) return false
  try {
    return window.localStorage.getItem(TURNED_OFF_KEY + account) !== null
  } catch {
    return false
  }
}

function rememberTurnedOff (account: string | null, off: boolean) {
  if (!account) return
  try {
    if (off) window.localStorage.setItem(TURNED_OFF_KEY + account, new Date().toISOString())
    else window.localStorage.removeItem(TURNED_OFF_KEY + account)
  } catch {
    // Storage blocked: the service's own answer still counts.
  }
}

function takeInfo (info: LibraryInfo) {
  libraryState.enabled = info.enabled
  libraryState.withdrawn = !info.enabled && (!!info.account?.consented_at || turnedOffHere(libraryState.account))
  libraryState.promiseVersion = info.promise_version ?? null
  libraryState.purgeAfter = info.account?.purge_after ?? null
  libraryState.usedBytes = typeof info.used_bytes === 'number' ? info.used_bytes : null
  libraryState.quotaBytes = typeof info.quota_bytes === 'number' ? info.quota_bytes : null
  libraryState.usedByKind = byKind(info.used_by_kind)
}

function byKind (split: unknown): Partial<Record<StorageKind, number>> | null {
  if (!split || typeof split !== 'object') return null
  const out: Partial<Record<StorageKind, number>> = {}
  for (const kind of ['uploads', 'slices', 'designs'] as StorageKind[]) {
    const bytes = (split as Record<string, unknown>)[kind]
    if (typeof bytes === 'number' && Number.isFinite(bytes) && bytes >= 0) out[kind] = bytes
  }
  return Object.keys(out).length ? out : null
}

const signedInAccount = (): string | null => cloudState.account?.id ?? null

let watching = false

/** Follows the account: signing in reads its Library, signing out forgets it. Once. */
export function watchLibraryAccount () {
  if (watching) return
  watching = true
  watch(signedInAccount, (account, previous) => {
    if (account === libraryState.account) return
    // Another account (or none): what the last one opened of its own is not this one's.
    if (previous !== undefined && previous !== account) forgetOwnRecents()
    resetLibrary(account)
    if (account) refreshLibrary().catch(() => {})
  }, { immediate: true })
}

let refreshing: Promise<void> | null = null
let refreshingAccount: string | null = null

/** Reads whether the Library is on, the preferences and the storage, then the list when it is on. */
export function refreshLibrary (): Promise<void> {
  const account = signedInAccount()
  if (refreshing && refreshingAccount === account) return refreshing
  const pending = readLibrary().finally(() => {
    if (refreshing === pending) refreshing = null
  })
  refreshingAccount = account
  refreshing = pending
  return pending
}

async function readLibrary () {
  const account = signedInAccount()
  if (account !== libraryState.account) resetLibrary(account)
  if (!account) return
  libraryState.busy = true
  try {
    // Preferences need no consent: "Never ask" works before anything was saved.
    const [info, preferences] = await Promise.all([
      client.info(),
      client.preferences().catch((error: unknown) => error instanceof LibraryError ? error : Promise.reject(error))
    ])
    if (libraryState.account !== account) return
    takeInfo(info)
    libraryState.checked = true
    libraryState.error = null
    libraryState.errorCode = null
    errorSource = null
    if (preferences instanceof LibraryError) setError(preferences)
    else libraryState.preferences = preferences
    if (info.enabled) await syncLibrary()
    else clearItems()
  } catch (error) {
    if (libraryState.account === account) setError(error)
  } finally {
    if (libraryState.account === account) libraryState.busy = false
  }
}

let syncing: Promise<void> | null = null
let syncingAccount: string | null = null

/** Brings the list up to date from the feed. */
export function syncLibrary (): Promise<void> {
  const account = libraryState.account
  if (syncing && syncingAccount === account) return syncing
  const pending = readFeed().finally(() => {
    if (syncing === pending) syncing = null
  })
  syncingAccount = account
  syncing = pending
  return pending
}

async function readFeed () {
  const account = libraryState.account
  if (!account) return
  libraryState.feedLoading = true
  try {
    const next = await syncFeed({ items: libraryState.items, rev: libraryState.rev }, (since, after) => client.feed(since, after))
    if (libraryState.account !== account) return
    libraryState.items = next.items
    libraryState.rev = next.rev
    libraryState.synced = true
    if (errorSource === 'feed') {
      libraryState.error = null
      libraryState.errorCode = null
      errorSource = null
    }
  } catch (error) {
    if (libraryState.account !== account) return
    if (error instanceof LibraryError && error.code === 'consent_required') {
      libraryState.enabled = false
      clearItems()
    }
    setError(error, 'feed')
  } finally {
    if (libraryState.account === account) libraryState.feedLoading = false
  }
}

function keep (item: LibraryItem | undefined) {
  if (!item?.id) return
  if (item.state === 'deleted') Vue.delete(libraryState.items, item.id)
  else Vue.set(libraryState.items, item.id, item)
}

/** Everything in the Library, newest change first: prints and the models the phone app keeps, never a tombstone. */
export function libraryItems (): LibraryItem[] {
  return Object.values(libraryState.items)
    .filter(item => item.state !== 'deleted')
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
}

/** The prints, newest change first: saved plates with versions, never a tombstone. */
export function libraryPrints (): LibraryItem[] {
  return Object.values(libraryState.items)
    .filter(item => item.state !== 'deleted' && item.versioned === true)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
}

export async function setLibraryPreferences (patch: PreferencesPatch): Promise<void> {
  const before = libraryState.preferences
  if (before) libraryState.preferences = { ...before, ...patch }
  try {
    libraryState.preferences = await client.setPreferences(patch)
  } catch (error) {
    libraryState.preferences = before
    throw error
  }
}

/** Turns the Library on with the promise this Fluidd shows (MSV-3). */
export async function turnLibraryOn (version: string): Promise<void> {
  requireCurrentPromise(version)
  await rereadIfPromiseChanged(() => client.consent(version))
  rememberTurnedOff(libraryState.account, false)
  // A read that began before the consent would answer "off".
  await refreshing?.catch(() => {})
  await refreshLibrary()
}

/**
 * Runs `work`; when the service refuses it because the promise changed, reads
 * the Library again before passing the refusal on. Settings and
 * the slicer's card then show the promise the service wants now, or say this
 * Control is too old to show it, so asking again never sends the same stale
 * words (KAN-799: a refusal followed by "reload" looped on a stale build).
 */
async function rereadIfPromiseChanged<T> (work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof LibraryError && error.code === 'promise_changed' && libraryState.account) {
      await refreshing?.catch(() => {})
      await refreshLibrary().catch(() => {})
    }
    throw error
  }
}

export async function renamePrint (id: string, name: string): Promise<void> {
  keep(await client.rename(id, cleanName(name)))
  syncLibrary().catch(() => {})
}

export async function copyPrint (id: string, name: string): Promise<LibraryItem> {
  const { item } = await client.copy(id, cleanName(name))
  keep(item)
  syncLibrary().catch(() => {})
  return item
}

export async function deletePrint (id: string): Promise<void> {
  await client.remove(id)
  Vue.delete(libraryState.items, id)
  syncLibrary().catch(() => {})
}

/** Counts a print as printed on `printer_name`: the only printer detail the Library keeps. */
export async function recordPrinted (id: string, event: PrintedEvent): Promise<void> {
  const { item } = await client.printed(id, { ...event, printer_name: cleanName(event.printer_name, 'Printer').slice(0, 64) })
  keep(item)
}

/** One item, from the list when it is there, else asked for (an address opened before the list was read). */
export async function loadItem (id: string): Promise<LibraryItem | null> {
  const kept = libraryState.items[id]
  if (kept) return kept
  const account = libraryState.account
  try {
    const item = await client.item(id)
    // Signed out or another account meanwhile: not this Library's to keep.
    if (libraryState.account !== account) return null
    keep(item)
    return item
  } catch (error) {
    if (error instanceof LibraryError && error.code === 'not_found') return null
    throw error
  }
}

/** A print's versions, newest first. */
export async function printVersions (id: string): Promise<Version[]> {
  return (await client.versions(id)).versions
}

/** Makes an older version the print's current one again, as a new version (nothing is lost). */
export async function restoreVersion (id: string, version: number): Promise<void> {
  keep((await client.restore(id, version)).item)
  syncLibrary().catch(() => {})
}

/** A Library that needs the account: refuses at once when nobody is signed in. */
export function requireSignedIn () {
  if (!libraryState.account) throw notSignedIn()
}

/** Reads the Library once for this account, if nothing has yet. */
export async function ensureLibraryRead (): Promise<void> {
  if (libraryState.account && !libraryState.checked) await refreshLibrary()
}

/** The largest editable file handed to an app (the bridge's LIMITS.sourceBytes). */
const MAX_SOURCE_BYTES = 100 * 1024 * 1024

const noEditableFile = () => new LibraryError('file_missing',
  'This version has no design that can be edited here. Design opens its own designs and STEP files; an earlier version in the item\'s history may have one.')

/**
 * The file of one version an app can edit, for library.source: the version's CAD source if it is one of `formats`,
 * else its project if that is. The shared client checks the size and SHA-256 of what it downloads.
 */
export async function loadSource (id: string, version: number | null, formats: string[]): Promise<{ name: string, version: number | null, format: string, bytes: Uint8Array }> {
  if (!client.owner) throw new LibraryError('not-signed-in', 'Sign in to open your Library.', 401)
  const { client: shared, run } = client.owner
  return run(async () => {
    const item = await shared.item(id)
    if (!item.versioned) {
      if (version !== null) throw new LibraryError('version_missing', 'That version of the item is not in your Library.', 404)
      if (!formats.includes(item.format)) throw noEditableFile()
      const opened = await shared.openById(id, { accepts: file => formats.includes(file.format), maxBytes: MAX_SOURCE_BYTES })
      return { name: opened.item.name, version: null, format: opened.item.format, bytes: opened.bytes }
    }
    const number = version ?? item.version
    const found = (await shared.versions(id)).find(v => v.number === number && v.state === 'ready')
    if (!found) throw new LibraryError('version_missing', 'That version of the item is not in your Library.', 404)
    const file = found.files.find(f => f.role === 'cad-source' && formats.includes(f.format)) ??
      found.files.find(f => f.role === 'project' && formats.includes(f.format))
    if (!file) throw noEditableFile()
    const opened = await shared.openById(id, { version: found.number, file: file.id, maxBytes: MAX_SOURCE_BYTES })
    return { name: opened.item.name, version: found.number, format: file.format, bytes: opened.bytes }
  })
}

/** One version's project (.3mf), for library.get: the print's current version when `version` is null. */
export async function loadProject (id: string, version: number | null): Promise<{ name: string, version: number, project: Uint8Array }> {
  if (client.owner) {
    const { client: shared, run } = client.owner
    const opened = await run(() => shared.openById(id, { version: version ?? undefined, accepts: file => file.role === 'project' && file.format === '3mf' }))
    if (!opened.version) throw new LibraryError('not_found', 'That print has no saved project version.', 404)
    return { name: opened.item.name, version: opened.version.number, project: opened.bytes }
  }
  const item = await client.item(id)
  let number = item.version ?? null
  let fileId = item.project_file_id ?? null
  if (version !== null && version !== number) {
    const found = (await client.versions(id)).versions.find(v => v.number === version)
    if (!found) throw new LibraryError('not_found', 'That version of the print is not in your Library.', 404)
    number = found.number
    fileId = found.files.find(f => f.role === 'project')?.id ?? null
  }
  if (number === null || !fileId) throw new LibraryError('not_found', 'That print has no project saved.', 404)
  const project = await client.get(await client.fileUrl(id, fileId))
  return { name: item.name, version: number, project }
}

/** Saves what the slicer sent (library.save), then reads the storage used again. */
export async function saveFromSlicer (request: SaveRequest, onProgress?: (progress: SaveProgress) => void) {
  if (request.consent) {
    await ensureLibraryRead()
    requireCurrentPromise(request.consent)
  }
  const saved = await rereadIfPromiseChanged(() => saveToLibrary(client, request, onProgress))
  keep(saved.item)
  if (request.consent) {
    libraryState.enabled = true
    libraryState.withdrawn = false
    rememberTurnedOff(libraryState.account, false)
  }
  refreshLibrary().catch(() => {})
  return saved
}

/** What the slicer is told of the Library (printer-client's LibraryStatus). */
export interface LibraryStatusView {
  signedIn: boolean;
  enabled: boolean;
  promise: { version: string, summary: string, url: string } | null;
  preferences: { autosave: boolean, ask: boolean } | null;
  usedBytes: number | null;
  quotaBytes: number | null;
}

export function libraryStatus (state: LibraryState = libraryState): LibraryStatusView {
  const signedIn = state.account !== null
  // The text here is the one this Fluidd can show; a service that now wants
  // another version gets no promise, so nobody consents to words they weren't shown.
  const promise = state.checked ? libraryPromise(state.promiseVersion) : null
  const promiseShown = signedIn && !state.enabled && promise !== null
  return {
    signedIn,
    enabled: signedIn && state.enabled,
    promise: promiseShown && promise ? { version: promise.version, summary: promise.summary, url: promise.url } : null,
    preferences: signedIn && state.preferences ? { autosave: state.preferences.autosave, ask: state.preferences.ask } : null,
    usedBytes: signedIn ? state.usedBytes : null,
    quotaBytes: signedIn ? state.quotaBytes : null
  }
}

function requireCurrentPromise (version: string) {
  if (!libraryState.account) throw notSignedIn()
  if (!libraryState.checked || !libraryPromise(version) || libraryState.promiseVersion !== version) {
    throw new LibraryError('promise_changed', "The Library's promise has changed. Settings › Library shows the new one, or says to update Control.", 409)
  }
}
