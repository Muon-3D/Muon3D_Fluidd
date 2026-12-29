/**
 * The host side of printer-client 0.4.0's `library` capability: the
 * slicer's library.* requests answered from the account's Library
 * (services/library). They are the account's, not a printer's, so they
 * work with any printer selected, or none.
 *
 * Errors reach the slicer as the protocol's kinds: nobody signed in is
 * `not-signed-in`, a full Library `quota` (with the service's words, which
 * say how much is used of what), anything else the service refused
 * `console`, its message as the message and its code as the detail.
 */
import type { HostLibrary } from './vendor/printer-client/bridge/host'
import { FEATURE_LIBRARY_WORDS, type LibraryStatus } from './vendor/printer-client/bridge/protocol'
import { loadProject } from '@/services/library/sliceable'
import { LibraryError } from '@/services/library/api'
import { libraryBridgeError } from './errors'
import {
  ensureLibraryRead,
  libraryStatus,
  libraryClient,
  libraryState,
  requireSignedIn,
  saveFromSlicer,
  setLibraryPreferences
} from '@/services/library/store'

export { libraryBridgeError }

async function guard<T> (work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    throw libraryBridgeError(error)
  }
}

/** The bytes as their own ArrayBuffer, as the protocol carries them. */
const buffer = (bytes: Uint8Array): ArrayBuffer =>
  bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
    ? bytes.buffer as ArrayBuffer
    : bytes.slice().buffer as ArrayBuffer

/** The slicer says its card shows the promise's full words before it takes a consent (KAN-12605). */
export const showsPromiseWords = (features: readonly string[] | undefined): boolean =>
  !!features?.includes(FEATURE_LIBRARY_WORDS)

/**
 * The Library as the slicer is told of it. One that cannot show the words gets
 * no promise, so it has nothing to consent to: turning the Library on is then
 * for the Library page or Settings, which show them.
 */
export function slicerLibraryStatus (showsWords: boolean): LibraryStatus {
  const status = libraryStatus()
  return showsWords ? status : { ...status, promise: null }
}

export interface FluiddLibraryOptions {
  /** Whether the slicer in the frame now shows the promise's full words (showsPromiseWords). */
  showsWords: () => boolean;
  /** library.browse: open the external Library without leaving Slice. */
  browse: () => void;
  readFailed?: (error: unknown) => void;
}

export function createFluiddLibrary (options: FluiddLibraryOptions): HostLibrary {
  const status = (): LibraryStatus => slicerLibraryStatus(options.showsWords())
  return {
    status: () => guard(async () => {
      await ensureLibraryRead()
      return status()
    }),

    preferences: (change) => guard(async () => {
      requireSignedIn()
      await setLibraryPreferences(change)
      return status()
    }),

    save: (save, { onStep }) => guard(async () => {
      requireSignedIn()
      // A consent from a slicer that never showed the words is not one, whatever version it names.
      if (save.consent !== null && !options.showsWords()) throw new LibraryError('consent_required', 'Your Library is off. Turn it on in Settings › Library.', 403)
      const saved = await saveFromSlicer(save, progress => onStep({ step: 'sending', sent: progress.sent, total: progress.total }))
      const at = Date.parse(saved.version.created_at)
      return {
        item: saved.item.id,
        version: saved.version.number,
        savedAt: Number.isFinite(at) ? new Date(at).toISOString() : new Date().toISOString()
      }
    }),

    get: (item, version) => guard(async () => {
      requireSignedIn()
      const account = libraryState.account
      try {
        const loaded = await loadProject(libraryClient(), item, version)
        if (account !== libraryState.account) throw new LibraryError('not-signed-in', 'The account changed.')
        return { item, version: loaded.version, name: loaded.name, project: buffer(loaded.project) }
      } catch (error) {
        options.readFailed?.(error)
        throw error
      }
    }),

    browse: () => guard(async () => {
      options.browse()
    })
  }
}
