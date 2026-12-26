/**
 * Where a job's thumbnail is, and how Jobs gets it onto the page.
 *
 * On the same network (or a printer added by address) the picture is a plain
 * address. Over the remote route (Muon3D / Iroh) there is no address to link:
 * Fluidd's API origin is a placeholder that is never dialled, so the picture
 * is read as bytes through the transport and shown from an object URL.
 */
import Vue from 'vue'
import { cloudState } from '@/services/muon-cloud/state'
import { localSession } from '@/services/muon-cloud/local-session'

interface ThumbnailMeta {
  width?: number;
  size?: number;
  relative_path?: string;
}

// `..` comes from a name the printer gave: it would lead the request out of the folder.
const segments = (path: string) => path.split('/').filter(s => s && s !== '..').map(encodeURIComponent).join('/')

/** The request path of one file under the printer's file roots, each segment encoded. */
export const printerFilePath = (path: string) => `/server/files/${segments(path)}`

/** Whose pictures these are: a file name and date can be the same on two printers. */
export const remotePrinterKey = () =>
  `${cloudState.account?.id ?? ''}|${cloudState.activePrinterId ?? localSession.instance?.endpointId ?? ''}`

/**
 * The request path of a job's largest thumbnail, `dir` being the job's folder
 * inside gcodes (empty at the top). Each segment is encoded, so a `#` or `?` in
 * a folder or file name stays part of the name. Empty when it has none.
 */
export function jobThumbnailPath (meta: { thumbnails?: ThumbnailMeta[] }, dir: string): string {
  const usable = (meta.thumbnails ?? []).filter(t => t.relative_path)
  if (!usable.length) return ''
  const biggest = usable.reduce((a, b) => ((a.size ?? a.width ?? 0) >= (b.size ?? b.width ?? 0) ? a : b))
  return printerFilePath(`gcodes/${dir}/${biggest.relative_path}`)
}

export const remoteThumbnails = Vue.observable({
  /** By printer, path and file date: an object URL, or null once reads kept failing. */
  urls: {} as Record<string, string | null>,
  /** How many reads of each have failed so far; a read asks again until MAX_TRIES. */
  failures: {} as Record<string, number>,
  /** Goes up when a list is left, opened or changes folder: every picture shown then asks again, and says so. */
  listing: 0
})

/** A read that fails is tried again, so one dropped request doesn't leave a job without its picture for good. */
export const MAX_TRIES = 3
export const RETRY_AFTER_MS = 1500
/** Reads running at once: a page of jobs would otherwise open one stream each. */
export const MAX_READING = 4
/** Pictures kept as object URLs after their list has gone; see {@link trimThumbnails}. */
export const MAX_CACHED = 300
/** The limit while a list is open: past it, pictures of other lists and folders go, the longest unshown first. */
export const MAX_HELD = 1000

/** The printer answered that the picture isn't there (or isn't ours to read): asking again won't change that. */
const isGone = (error: unknown) => {
  const status = (error as { response?: { status?: number } } | null)?.response?.status
  return status === 404 || status === 401 || status === 403
}

export const thumbnailKey = (printer: string, path: string, date: number) => `${printer}|${path}|${date}`

/** The same picture whatever its date: a changed file replaces its old one. */
const baseOf = (key: string) => key.slice(0, key.lastIndexOf('|'))
const dateOf = (key: string) => Number(key.slice(key.lastIndexOf('|') + 1))

const reading = new Set<string>()
const waiting: Array<{ key: string, owner: string, start: () => void }> = []
/** Keys holding an answer (a URL or null), the one asked for longest ago first. */
const kept = new Set<string>()
/** The `listing` in which each was last asked for: the current one is on screen, and is never let go. */
const askedIn = new Map<string, number>()
let running = 0

/** The printer a read goes to if it starts now. */
const owner = () => `${remotePrinterKey()}|${localSession.instance?.endpointId ?? ''}`

function pump () {
  while (running < MAX_READING && waiting.length) {
    const next = waiting.shift()!
    // Queued for another printer than the one the connection is to now: it would be asked of that one.
    if (next.owner !== owner()) {
      reading.delete(next.key)
      askedIn.delete(next.key)
      continue
    }
    running++
    next.start()
  }
}

/**
 * Gives up every read still waiting its turn: over Bluetooth and the relay they share a thin connection with stop,
 * cancel and pause. What is still shown asks again, as `listing` moves with every call of this.
 */
function dropWaiting () {
  for (const { key } of waiting) {
    reading.delete(key)
    askedIn.delete(key)
  }
  waiting.length = 0
}

let watching: Vue | null = null

/** A printer switch gives up the waiting reads; a sign-out or another account also lets every picture go. */
function watchOwner () {
  if (watching) return
  watching = new Vue()
  watching.$watch(owner, () => trimThumbnails())
  watching.$watch(() => cloudState.account?.id ?? '', (_: string, before: string) => {
    if (before) clearRemoteThumbnails()
  })
}

/** Lets go of an answer: revokes its object URL and makes the picture ask afresh. */
function forget (key: string) {
  const url = remoteThumbnails.urls[key]
  if (url) URL.revokeObjectURL(url)
  Vue.delete(remoteThumbnails.urls, key)
  Vue.delete(remoteThumbnails.failures, key)
  askedIn.delete(key)
  // One let go just as its read ended would otherwise count as still being read, and never be asked for again.
  if (kept.delete(key)) reading.delete(key)
}

function keep (key: string, url: string | null) {
  // An older date of this file is replaced, not kept beside it. Only an older one: two dates asked for side by side
  // would otherwise drop each other's picture and be read for ever.
  const base = baseOf(key)
  for (const old of [...kept].filter(k => k !== key && baseOf(k) === base && dateOf(k) < dateOf(key))) forget(old)
  Vue.set(remoteThumbnails.urls, key, url)
  kept.add(key)
  letGo(MAX_HELD)
}

/** Lets pictures not asked for in this listing go, the longest unshown first, until `limit` are kept. */
function letGo (limit: number) {
  for (const key of [...kept]) {
    if (kept.size <= limit) return
    if (askedIn.get(key) === remoteThumbnails.listing) continue
    forget(key)
  }
}

/**
 * Cuts the cache back to MAX_CACHED. Called when a list is left or opened or changes folder. It waits for the page to
 * redraw, so that whatever is still shown has asked again and is kept: a picture on screen is never let go.
 */
export function trimThumbnails () {
  dropWaiting()
  remoteThumbnails.listing++
  Vue.nextTick(() => letGo(MAX_CACHED))
}

/** Jobs was opened again: pictures that gave up get another go. */
export function retryFailedThumbnails () {
  trimThumbnails()
  for (const key of Object.keys(remoteThumbnails.urls)) {
    if (remoteThumbnails.urls[key] === null) forget(key)
  }
}

/** A row that is gone no longer needs its picture: a read still waiting its turn is dropped. */
export function cancelQueuedThumbnail (key: string) {
  const i = waiting.findIndex(w => w.key === key)
  if (i >= 0) {
    waiting.splice(i, 1)
    reading.delete(key)
    askedIn.delete(key)
  }
}

/** Forgets everything, revoking every object URL. */
export function clearRemoteThumbnails () {
  for (const key of [...kept]) forget(key)
  for (const key of Object.keys(remoteThumbnails.urls)) forget(key)
  remoteThumbnails.failures = {}
  waiting.length = 0
  reading.clear()
  askedIn.clear()
}

/**
 * The object URL of a thumbnail read through `read`, or '' until it has been
 * read (and for good if it couldn't be). The first ask starts the read; the
 * answer arrives through `remoteThumbnails`, which is reactive.
 */
export function remoteJobThumbnail (
  printer: string,
  path: string,
  date: number,
  read: (path: string) => Promise<Blob>
): string {
  watchOwner()
  const key = thumbnailKey(printer, path, date)
  // Read reactively, so a new listing wakes the caller to ask again.
  askedIn.set(key, remoteThumbnails.listing)
  // Ask reactively, so a retry that fails again wakes the caller to ask again.
  const failures = remoteThumbnails.failures[key] ?? 0
  if (key in remoteThumbnails.urls) {
    // Moved to the back of the queue for letting go.
    if (kept.delete(key)) kept.add(key)
    return remoteThumbnails.urls[key] ?? ''
  }
  if (!reading.has(key)) {
    reading.add(key)
    waiting.push({
      key,
      owner: owner(),
      start: () => {
        const account = cloudState.account?.id
        read(path)
          .then(blob => {
            // Signed out, or another account, while it was on its way: it is not kept.
            if (cloudState.account?.id === account) keep(key, URL.createObjectURL(blob))
            else reading.delete(key)
          })
          .catch((error: unknown) => {
            if (isGone(error) || failures + 1 >= MAX_TRIES) {
              keep(key, null)
            } else {
              setTimeout(() => {
                reading.delete(key)
                Vue.set(remoteThumbnails.failures, key, failures + 1)
              }, RETRY_AFTER_MS)
            }
          })
          .finally(() => {
            running--
            if (key in remoteThumbnails.urls) reading.delete(key)
            pump()
          })
      }
    })
    pump()
  }
  return ''
}
