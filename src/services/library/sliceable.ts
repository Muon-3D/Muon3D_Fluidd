/**
 * A Library model for the slicer in Control (KAN-13173): what a link names
 * (`?library=<own item>` or `?publication=<public model>`), and the file of
 * it the slicer can open. Every kind the slicer opens: a saved project, an
 * STL, an OBJ, a plain 3MF.
 *
 * The person's own items are read with their own sign-in, public models with
 * none (no assertion and no cookies). The bytes are checked against the size
 * and SHA-256 the Library lists before anything reads them.
 */
import { LIMITS } from '@/services/slicer-bridge/vendor/printer-client/bridge/protocol'
import { SLICER_MODEL_EXTENSIONS } from '@/services/slicer-bridge/model-files'
import { LibraryError, MODELS_URL, type LibraryClient, type LibraryItem, type PublicPublication, type VersionFile } from './api'
import { gunzip, limitedBytes, sha256Hex, SizeExceeded, toHex } from './bytes'
import { cleanName } from './save'
import { loadPublication } from './shelves'
import { validId } from './slice-link'

export type Sliceable =
  /** A saved project: the slicer opens it as this item, so its next save is a version of it. */
  | { kind: 'project', item: string, version: number }
  /** A file for the slicer, as one dropped on it. */
  | { kind: 'file', name: string, bytes: Uint8Array, /** The model is a newer version than the link named. */ newer: number | null }

const opens = (format: string): boolean => (SLICER_MODEL_EXTENSIONS as readonly string[]).includes(format)

/** Why the slicer has nothing to open in an item, and where to go instead. */
function cannotSlice (formats: readonly string[]): LibraryError {
  const has = (...names: string[]) => names.some(name => formats.includes(name))
  if (has('m3dd')) return new LibraryError('not_sliceable', 'This design has no shape saved for slicing.')
  if (has('step', 'stp')) return new LibraryError('not_sliceable', 'Open it in Design first because the slicer can\'t open STEP files.')
  if (has('gcode')) return new LibraryError('not_sliceable', 'This file is already sliced for printing.')
  return new LibraryError('not_sliceable', 'The slicer opens STL, OBJ and 3MF models only.')
}

/** A file name the slicer takes: the model's name, without what a path would read, and its format. */
export function modelFileName (name: string, format: string): string {
  const stem = cleanName(name, 'model').replace(new RegExp(`\\.${format}$`, 'i'), '').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 100).trim()
  return `${stem || 'model'}.${format}`
}

interface StoredFacts { size_bytes: number, sha256?: string | null, encoding?: string }

function checkSize (facts: StoredFacts) {
  if (!Number.isSafeInteger(facts.size_bytes) || facts.size_bytes < 1) throw new LibraryError('corrupt_file', 'The model has no valid file size.')
  if (facts.size_bytes > LIMITS.uploadBytes) throw new LibraryError('too_large', 'This file is too large for the slicer.')
}

// On a printer served over HTTP there may be no Web Crypto. Yield between
// chunks instead of hashing an entire large model on the page in one turn.
async function modelChecksum (bytes: Uint8Array): Promise<string> {
  const chunk = 512 * 1024
  if (globalThis.crypto?.subtle || bytes.length <= chunk) return sha256Hex(bytes)
  const { sha256 } = await import('@noble/hashes/sha2')
  const hash = sha256.create()
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    if (offset) await new Promise(resolve => setTimeout(resolve, 0))
    hash.update(bytes.subarray(offset, offset + chunk))
  }
  return toHex(hash.digest())
}

async function checked (stored: Uint8Array, facts: StoredFacts): Promise<Uint8Array> {
  if (stored.byteLength !== facts.size_bytes || (facts.sha256 && await modelChecksum(stored) !== facts.sha256.toLowerCase())) {
    throw new LibraryError('corrupt_file', 'The file from the Library arrived damaged.')
  }
  return facts.encoding === 'gzip' ? gunzip(stored, LIMITS.uploadBytes) : stored
}

const missingVersion = () => new LibraryError('version_missing', 'That version isn\'t in your Library any more.', 404)
const missingFile = () => new LibraryError('not_found', 'This model file is no longer available.', 404)

function modelFile (files: VersionFile[], wanted: string | null = null): VersionFile {
  if (wanted && !files.some(f => f.id === wanted)) throw missingFile()
  const models = files.filter(f => opens(f.format) && ['project', 'model'].includes(f.role))
  const file = models.find(f => f.id === wanted) ?? models.find(f => f.role === 'project') ?? models[0]
  if (!file) throw cannotSlice(files.map(f => f.format))
  if (!validId(file.id)) throw missingFile()
  checkSize(file)
  return file
}

async function ownItem (client: LibraryClient, id: string): Promise<LibraryItem> {
  if (!validId(id)) throw missingFile()
  const item = await client.item(id)
  if (item.id !== id || item.deleted_at) throw missingFile()
  if (item.state !== 'ready') throw new LibraryError('not_ready', 'This model is still being saved.')
  return item
}

async function savedFile (client: LibraryClient, id: string, number: number) {
  const found = (await client.versions(id)).versions.find(v => v.number === number && v.state === 'ready')
  if (!found) throw missingVersion()
  return { file: modelFile(found.files), origin: found.origin }
}

async function versionBytes (client: LibraryClient, id: string, file: VersionFile) {
  const transfer = await client.fileUrl(id, file.id)
  return checked(await client.get(transfer, file.size_bytes), file)
}

/** A saved print keeps its identity. A design opens as a fresh model so the first save creates a sliced copy. */
export async function ownSliceable (client: LibraryClient, id: string, version: number | null): Promise<Sliceable> {
  const item = await ownItem(client, id)
  if (item.version == null) {
    if (version !== null || item.versioned) throw missingVersion()
    if (!opens(item.format)) throw cannotSlice([item.format])
    checkSize(item)
    const bytes = await checked(await client.get(await client.contentUrl(id), item.size_bytes), item)
    return { kind: 'file', name: modelFileName(item.name, item.format), bytes, newer: null }
  }

  const number = version ?? item.version
  const { file, origin } = await savedFile(client, id, number)
  if (file.format === '3mf' && file.role === 'project' && !item.cad_source_file_id && item.origin !== 'design' && origin !== 'design') {
    return { kind: 'project', item: id, version: number }
  }
  const bytes = await versionBytes(client, id, file)
  return { kind: 'file', name: modelFileName(item.name, file.format), bytes, newer: null }
}

/** library.get also runs independently of links. Check the exact requested version on every read. */
export async function loadProject (client: LibraryClient, id: string, version: number | null) {
  const item = await ownItem(client, id)
  const number = version ?? item.version
  if (number == null) throw missingVersion()
  const { file } = await savedFile(client, id, number)
  if (file.role !== 'project' || file.format !== '3mf') throw missingFile()
  return { name: item.name, version: number, project: await versionBytes(client, id, file) }
}

/** Publications expose their current version. Use the service's share id for the bytes. */
export async function publicSliceable (
  link: { id: string, version: number | null, file: string | null },
  http: typeof fetch = fetch,
  viewer?: LibraryClient
): Promise<Sliceable> {
  if (!validId(link.id)) throw missingFile()
  const anonymous: typeof fetch = (url, init) => http(url, { ...init, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' })
  let publication: PublicPublication
  let file: VersionFile
  let stored: Uint8Array
  try {
    publication = viewer ? await viewer.publicPublication(link.id) : await loadPublication(link.id, anonymous)
    const share = publication.share_id ?? link.id
    if (!validId(share)) throw missingFile()
    file = modelFile(publication.files, link.file)
    if (viewer) {
      stored = await viewer.shareFile(share, file.id, undefined, file.size_bytes)
    } else {
      const response = await anonymous(`${MODELS_URL}/v1/shares/${share}/files/${file.id}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}'
      })
      if (!response.ok) {
        response.body?.cancel().catch(() => {})
        throw new LibraryError('refused', 'This model could not be downloaded.', response.status)
      }
      stored = await limitedBytes(response, file.size_bytes)
    }
  } catch (error) {
    if (error instanceof LibraryError || error instanceof SizeExceeded) throw error
    const status = (error as { status?: number }).status
    if (status) throw new LibraryError('refused', 'This model isn\'t public any more.', status)
    throw new LibraryError('offline', 'The Library can\'t be reached.')
  }
  return {
    kind: 'file',
    name: modelFileName(publication.title, file.format),
    bytes: await checked(stored, file),
    newer: link.version !== null && link.version !== publication.version ? publication.version : null
  }
}
