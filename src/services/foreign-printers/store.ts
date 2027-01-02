import { allowsCredentials } from '@/services/printer-credentials'
import type { ForeignCredentials, ForeignKind, ForeignPrinterRecord, FormFactor } from './types'
import { localHost } from './address'
import { v4 as uuidv4 } from 'uuid'
import { PRODUCT_FULL } from '@/services/suite/product-name'

const DB_NAME = 'muon3d-foreign-printers'
const DB_VERSION = 1
const SESSION_PREFIX = 'muon3d.foreign.secret.'

interface StoredSecret {
  ref: string
  iv: Uint8Array
  data: ArrayBuffer
}

type StoredKey = { id: 'main', key: CryptoKey }

/** KAN-9701: a read waits this long for the database before it counts it as not answering. */
export const DB_OPEN_TIMEOUT_MS = 1000
/** Writes, and the reads a person waits on (credentials), wait longer: a slow device must not fail every add. */
export const DB_WRITE_TIMEOUT_MS = 10000

let database: Promise<IDBDatabase> | null = null

/** An open that is slow or blocked by another tab: it may still answer, so a caller may wait and ask again. Anything else is a real failure. */
export class DatabaseSlowError extends Error {}

/** How a read of the saved printers came out: records, not answered yet (slow or blocked), or failed for good (errored, blocked storage, no IndexedDB). */
export type ForeignReadOutcome =
  | { status: 'ok', records: ForeignPrinterRecord[] }
  | { status: 'slow' }
  | { status: 'failed' }

/**
 * The one open of the database, kept alive however long it takes: callers wait on it for as long as they choose
 * (`openDatabase`), and one that answers late is still used. A blocked or failed open is dropped, so the next
 * caller starts a new one. Every connection closes on versionchange so this tab never blocks another's upgrade.
 */
function connect (): Promise<IDBDatabase> {
  if (database) return database
  const opening: Promise<IDBDatabase> = new Promise<IDBDatabase>((resolve, reject) => {
    const drop = () => { if (database === opening) database = null }
    let request: IDBOpenDBRequest
    try {
      // `indexedDB` missing, or open throwing (storage or cookies blocked): a failure, not a wait.
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch (error) {
      reject(error instanceof Error ? error : new Error('IndexedDB is not available'))
      return
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains('printers')) db.createObjectStore('printers', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('secrets')) db.createObjectStore('secrets', { keyPath: 'ref' })
      if (!db.objectStoreNames.contains('keys')) db.createObjectStore('keys', { keyPath: 'id' })
    }
    request.onblocked = () => { drop(); reject(new DatabaseSlowError('The browser-only printers database is blocked by another tab')) }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); drop() }
      // This open was given up on (blocked): do not keep a connection nobody uses.
      if (database !== opening) { db.close(); reject(new Error('The browser-only printers database open was dropped')); return }
      resolve(db)
    }
    request.onerror = () => { drop(); reject(request.error ?? new Error('Could not open the browser-only printers database')) }
  })
  database = opening
  // Whatever way the open fails (a synchronous throw included) the cache is cleared, so a later call opens afresh.
  opening.catch(() => { if (database === opening) database = null })
  return opening
}

/** Rejects if `work` has not settled in `ms`; `work` itself is left to finish. */
function within<T> (work: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new DatabaseSlowError(`${what} timed out`)), ms)
    work.then(
      value => { clearTimeout(timer); resolve(value) },
      error => { clearTimeout(timer); reject(error) }
    )
  })
}

function openDatabase (timeoutMs: number = DB_WRITE_TIMEOUT_MS): Promise<IDBDatabase> {
  return within(connect(), timeoutMs, 'Opening the browser-only printers database')
}

function requestValue<T> (request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function encryptionKey (db: IDBDatabase): Promise<CryptoKey> {
  const store = db.transaction('keys', 'readonly').objectStore('keys')
  const stored = await requestValue(store.get('main')) as StoredKey | undefined
  if (stored) return stored.key
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const tx = db.transaction('keys', 'readwrite')
  const keys = tx.objectStore('keys')
  // Another tab or save may have generated its key while Web Crypto was running.
  const existing = await requestValue(keys.get('main')) as StoredKey | undefined
  if (!existing) keys.put({ id: 'main', key } satisfies StoredKey)
  await transactionDone(tx)
  return existing?.key ?? key
}

function transactionDone (tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
  })
}

const hasCredentials = (credentials: ForeignCredentials | null): credentials is ForeignCredentials =>
  !!credentials && Object.values(credentials).some(Boolean)

/** The saved browser-only printers, told apart by outcome: a slow or blocked database may still answer; a failed one will not. */
export async function readForeignOutcome (timeoutMs: number = DB_OPEN_TIMEOUT_MS): Promise<ForeignReadOutcome> {
  try {
    const records = await within((async () => {
      const db = await connect()
      return await requestValue(db.transaction('printers', 'readonly').objectStore('printers').getAll()) as ForeignPrinterRecord[]
    })(), timeoutMs, 'Reading the browser-only printers')
    return { status: 'ok', records }
  } catch (error) {
    return error instanceof DatabaseSlowError ? { status: 'slow' } : { status: 'failed' }
  }
}

/**
 * The saved browser-only printers, or null when the database did not answer (in time, blocked, or failed): a
 * database that answers with nothing is [], which is not the same.
 */
export async function readForeign (timeoutMs: number = DB_OPEN_TIMEOUT_MS): Promise<ForeignPrinterRecord[] | null> {
  const outcome = await readForeignOutcome(timeoutMs)
  return outcome.status === 'ok' ? outcome.records : null
}

/** The saved browser-only printers; none when the database does not answer (see `readForeign`). */
export async function listForeign (): Promise<ForeignPrinterRecord[]> {
  return (await readForeign()) ?? []
}

export async function saveForeign (
  rec: Omit<ForeignPrinterRecord, 'id' | 'addedAt' | 'credentialsRef'> & { id?: string },
  creds: ForeignCredentials | null,
  opts: { remember: boolean }
): Promise<ForeignPrinterRecord> {
  if (hasCredentials(creds) && !allowsCredentials()) throw new Error(`Open ${PRODUCT_FULL} over HTTPS to use a key.`)
  const host = localHost(rec.host)
  if (hasCredentials(creds) && opts.remember && !crypto.subtle) {
    throw new Error('Remembering encrypted keys needs HTTPS. Leave Remember off to use this session.')
  }
  const db = await openDatabase()
  const id = rec.id ?? uuidv4()
  const credentialsRef = hasCredentials(creds) ? uuidv4() : null
  const record: ForeignPrinterRecord = { ...rec, host, id, addedAt: Date.now(), credentialsRef }
  if (credentialsRef && creds) {
    if (opts.remember) {
      const key = await encryptionKey(db)
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(creds)))
      const tx = db.transaction('secrets', 'readwrite')
      tx.objectStore('secrets').put({ ref: credentialsRef, iv, data } satisfies StoredSecret)
      await transactionDone(tx)
    } else {
      sessionStorage.setItem(`${SESSION_PREFIX}${credentialsRef}`, JSON.stringify(creds))
    }
  }
  const tx = db.transaction(['printers', 'secrets', 'keys'], 'readwrite')
  const printers = tx.objectStore('printers')
  const previous = await requestValue(printers.get(id)) as ForeignPrinterRecord | undefined
  printers.put(record)
  if (previous?.credentialsRef) tx.objectStore('secrets').delete(previous.credentialsRef)
  if (!await requestValue(tx.objectStore('secrets').count())) tx.objectStore('keys').delete('main')
  await transactionDone(tx)
  if (previous?.credentialsRef) sessionStorage.removeItem(`${SESSION_PREFIX}${previous.credentialsRef}`)
  return record
}

export async function updateForeign (id: string, patch: Partial<ForeignPrinterRecord>): Promise<void> {
  const db = await openDatabase()
  const tx = db.transaction('printers', 'readwrite')
  const store = tx.objectStore('printers')
  const record = await requestValue(store.get(id)) as ForeignPrinterRecord | undefined
  if (record) store.put({ ...record, ...patch, id })
  await transactionDone(tx)
}

export async function getCredentials (ref: string | null): Promise<ForeignCredentials | null> {
  if (!ref || !allowsCredentials()) return null
  const db = await openDatabase()
  const secret = await requestValue(db.transaction('secrets', 'readonly').objectStore('secrets').get(ref)) as StoredSecret | undefined
  if (secret) {
    const stored = await requestValue(db.transaction('keys', 'readonly').objectStore('keys').get('main')) as StoredKey | undefined
    if (!stored) return null
    const clear = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: secret.iv }, stored.key, secret.data)
    return JSON.parse(new TextDecoder().decode(clear)) as ForeignCredentials
  }
  const value = sessionStorage.getItem(`${SESSION_PREFIX}${ref}`)
  return value ? JSON.parse(value) as ForeignCredentials : null
}

export async function forgetForeign (id: string): Promise<void> {
  const db = await openDatabase()
  const tx = db.transaction(['printers', 'secrets', 'keys'], 'readwrite')
  const printers = tx.objectStore('printers')
  const secrets = tx.objectStore('secrets')
  const keys = tx.objectStore('keys')
  const record = await requestValue(printers.get(id)) as ForeignPrinterRecord | undefined
  printers.delete(id)
  if (record?.credentialsRef) {
    secrets.delete(record.credentialsRef)
    sessionStorage.removeItem(`${SESSION_PREFIX}${record.credentialsRef}`)
  }
  const remaining = await requestValue(secrets.getAll()) as StoredSecret[]
  if (!remaining.length) keys.delete('main')
  await transactionDone(tx)
}

export type ForeignRecordInput = Omit<ForeignPrinterRecord, 'id' | 'addedAt' | 'credentialsRef'> & {
  id?: string
  kind: ForeignKind
  formFactor: FormFactor
}
