import { beginDownload, cancelDownload } from '@/services/gcode-preview/download'
import { currentPrinterGeneration } from '@/services/printer-pages/generation'
import type { AppFile, FilesUpload, AppFileThumbnail, KlipperFileMeta } from '@/store/files/types'
import Vue from 'vue'
import { Component } from 'vue-property-decorator'
import type { AxiosRequestConfig, AxiosProgressEvent } from 'axios'
import { httpClientActions } from '@/api/httpClientActions'
import type { FileWithPath } from '@/types'
import consola from 'consola'
import { EventBus } from '@/eventBus'
import { plainAddress } from '@/services/printer-credentials'
import { printerIdentity } from '@/services/printer-identity'
import { isTransportApiUrl, isWebTransportApiUrl } from '@/services/muon-cloud/origin'
import { notOpenYet, pageWaitsFor } from '@/router/printerSlugSource'
import { printerFilePath, remoteJobThumbnail, remotePrinterKey } from '@/services/jobs/thumbnail'

/**
 * The words a failed upload is reported with: Moonraker's or muon-link's own
 * message when the printer answered, else the transport's error text (for
 * example the relay's "sending stopped by peer: error 0").
 */
export function uploadErrorText (error: unknown): string {
  const response = (error as { response?: { status?: number, data?: unknown } } | null)?.response
  if (response) {
    const data = response.data as { error?: { message?: unknown } } | string | undefined
    const message = typeof data === 'string'
      ? data.trim()
      : typeof data?.error?.message === 'string' ? data.error.message : ''
    if (response.status === 422) return `Checksum mismatch: the printer could not verify the file${message ? `: ${message}` : ''} (HTTP 422)`
    if (message) return `${message} (HTTP ${response.status})`
    if (response.status) return `the printer answered HTTP ${response.status}`
  }
  if (error instanceof Error && error.message) {
    if (/closed|lost|stopped by peer|network error|failed to fetch|connectionreset/i.test(error.message)) {
      return `Connection cut during upload: ${error.message}`
    }
    return error.message
  }
  if (typeof error === 'string' && error) return error
  return 'unknown error'
}

/**
 * KAN-7617: a G-code upload over Bluetooth is one request, and the printer writes nothing until the whole body has
 * arrived (muon-link-device refuses chunked bodies, and has no offset to resume from), so a cut leaves no half file.
 * A short drop is therefore met by sending the file again from the start, up to this many times.
 */
export const UPLOAD_RETRIES = 3
/** How long a retry waits for the printer's socket to come back before it tries anyway. */
export const UPLOAD_RECONNECT_WAIT_MS = 60_000
const UPLOAD_RECONNECT_POLL_MS = 500
/** Off Bluetooth, the pause before a retry. */
const UPLOAD_PAUSE_MS = 1000

/** True for a transport cut, not for a refusal, a checksum mismatch, a stall or the person's cancel. */
export function isConnectionCut (error: unknown): boolean {
  if ((error as { response?: unknown } | null)?.response) return false
  return uploadErrorText(error).startsWith('Connection cut during upload') ||
    /^Bluetooth dropped/i.test((error as Error | null)?.message ?? '')
}

type UploadResponse = ReturnType<typeof httpClientActions.serverFilesUploadPost>

// A picker/drop action can be observed by more than one mounted upload surface.
// The File object identifies that one browser action; forget it after settlement
// so a later, deliberate upload or retry still reaches the printer.
const uploadsInFlight = new WeakMap<File, Map<string, UploadResponse>>()

@Component
export default class FilesMixin extends Vue {
  get apiUrl (): string {
    return this.$store.state.config.apiUrl as string
  }

  get isTrustedUser (): boolean {
    return this.$store.getters['auth/getCurrentUser']?.username === '_TRUSTED_USER_'
  }

  getThumbUrl (meta: KlipperFileMeta, root: string, path: string, large: boolean, date?: number) {
    const thumb = this.getThumb(meta, root, path, large, date)

    return thumb?.url ?? ''
  }

  getThumb (meta: KlipperFileMeta, root: string, path: string, large = true, date?: number): AppFileThumbnail | undefined {
    if (meta.thumbnails?.length) {
      const thumb = meta.thumbnails.reduce((a, b) => (a.size > b.size) === large ? a : b)

      if (thumb.relative_path) {
        const filepath = path ? `${root}/${path}` : root

        return {
          ...thumb,
          url: this.getPictureUrl(thumb.relative_path, filepath, date)
        }
      }
    }
  }

  /**
   * A picture's address. Over Muon3D, Bluetooth or WebTransport there is none
   * to link (KAN-721): it is read through the connection and shown from an
   * object URL, '' until it has arrived.
   */
  getPictureUrl (filename: string, path: string, date?: number): string {
    if (!isTransportApiUrl(this.apiUrl)) return this.createFileUrl(filename, path, date)
    return remoteJobThumbnail(
      remotePrinterKey(),
      printerFilePath(`${path}/${filename}`),
      date ?? 0,
      async p => (await this.$httpClient.get(p, { responseType: 'blob' })).data as Blob
    )
  }

  beforeDestroy () {
    this.cancelGcodeDownload()
  }

  cancelGcodeDownload () {
    cancelDownload(this.$store?.state.gcodePreview, this)
  }

  /** The selected file takes priority over the live view, including while confirming. */
  async getGcode (file: AppFile) {
    const api = this.apiUrl
    const generation = currentPrinterGeneration()
    this.$store.dispatch('gcodePreview/terminateParserWorker')
    const { request, finish } = beginDownload(this.$store.state.gcodePreview, this)
    const current = () => !request.signal.aborted && generation === currentPrinterGeneration() && this.apiUrl === api
    try {
      if (file.size >= 100 * 1024 * 1024) {
        const ok = await this.$confirm(
          this.$t('app.gcode.msg.confirm', {
            filename: file.filename,
            size: this.$filters.getReadableFileSizeString(file.size)
          }).toString(), {
            title: 'Load a large file?',
            buttonTrueText: 'Load it'
          })
        if (!ok || !current()) return
      }
      const path = file.path ? `gcodes/${file.path}` : 'gcodes'
      const response = await this.getFile<ArrayBuffer>(file.filename, path, file.size, { responseType: 'arraybuffer' }, request)
      if (current()) return response
    } catch (error) {
      if (current()) throw error
    } finally {
      finish()
    }
  }

  /**
   * Will retrieve a file blob for independent processing.
   * @param filename The filename to retrieve
   * @param path The path to the file
   */
  async getFile<T = any> (filename: string, path: string, size = 0, options?: AxiosRequestConfig, controller?: AbortController) {
    const abortController = controller ?? new AbortController()
    // Sort out the filepath
    const filepath = path ? `${path}/${filename}` : filename

    try {
      // Add an entry to vuex indicating we're downloading a file.
      this.$store.dispatch('files/updateFileDownload', {
        filepath,
        size,
        loaded: 0,
        percent: 0,
        speed: 0,
        abortController
      })

      const report = (event: Pick<AxiosProgressEvent, 'loaded' | 'progress' | 'rate' | 'total'>) => {
        if (abortController.signal.aborted) return
        const progress = event.progress ?? (size > 0 ? event.loaded / size : 0)
        if (event.total) size = event.total
        this.$store.dispatch('files/updateFileDownload', {
          filepath, loaded: event.loaded, size, percent: Math.round(progress * 100), speed: event.rate ?? 0
        })
      }
      const config = { ...options, signal: abortController.signal, onDownloadProgress: report }
      if (controller && isTransportApiUrl(this.apiUrl)) {
        // Keep the authenticated adapter and its refusal handling. Request a
        // stream so its progress shim doesn't join a second copy on the page.
        const response = await httpClientActions.serverFilesGet<ReadableStream<Uint8Array>>(filepath, { ...config, responseType: 'stream' })
        const start = performance.now()
        let last = start
        let loaded = 0
        const update = () => report({ loaded, rate: loaded * 1000 / Math.max(1, performance.now() - start) })
        const stream = response.data.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
          transform (chunk, output) {
            loaded += chunk.length
            if (performance.now() - last >= 100) {
              last = performance.now()
              update()
            }
            output.enqueue(chunk)
          }
        }), { signal: controller.signal })
        const data = await new Response(stream).arrayBuffer()
        update()
        return { ...response, data: data as T }
      }
      const response = await httpClientActions.serverFilesGet<T>(filepath, config)
      if (!controller) abortController.abort()

      return response
    } finally {
      const active = this.$store.state.files?.download?.abortController
      if (!active || active === abortController) this.$store.dispatch('files/removeFileDownload')
    }
  }

  /**
   * Will download a file by filepath via a standard browser link.
   * @param filename The filename to retrieve.
   * @param path The path to the file.
   */
  async downloadFile (filename: string, path: string) {
    // Grab a oneshot.
    try {
      // KAN-9628: over WebTransport there is no address to link to: the file comes through the session.
      const carried = isWebTransportApiUrl(this.apiUrl)
      const url = carried
        ? URL.createObjectURL((await this.getFile<Blob>(filename, path, 0, { responseType: 'blob' })).data)
        : await this.createFileUrlWithToken(filename, path)

      // Create a link, handle its click - and finally remove it again.
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', filename)
      link.setAttribute('target', '_blank')
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      if (carried) setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch {
      // Likely a 401.
    }
  }

  /**
   * Creates a url for a file by filepath.
   * Implements a oneshot.
   * @param filename The filename.
   * @param path The path to the file.
   * @returns The url for the requested file
   */
  createFileUrl (filename: string, path: string, date?: number) {
    const filepath = (path) ? `${path}/${filename}` : `${filename}`

    return `${this.apiUrl}/server/files/${encodeURI(filepath)}?date=${date || Date.now()}`
  }

  async createFileUrlWithToken (filename: string, path: string, date?: number) {
    const url = this.createFileUrl(filename, path, date)

    // Never a one-time token in a plain address (KAN-12442): an Open printer needs none, and any other refuses the file.
    return this.isTrustedUser || plainAddress(url)
      ? url
      : `${url}&token=${(await httpClientActions.accessOneshotTokenGet()).data.result}`
  }

  /**
   * Uploads a single file via moonraker.
   * @param file The file object. Contains the filename.
   * @param path The path we're uploading to.
   * @param root The root we're downloading from.
   * @param andPrint If we should attempt to print this file or not.
   * @param options Axios request options
   */
  uploadFile (file: File, path: string, root: string, andPrint: boolean, options?: AxiosRequestConfig): UploadResponse {
    const destination = `${root}\0${path}\0${andPrint}`
    let destinations = uploadsInFlight.get(file)
    const existing = destinations?.get(destination)
    if (existing) return existing

    if (!destinations) {
      destinations = new Map()
      uploadsInFlight.set(file, destinations)
    }

    const upload = this.performUploadFile(file, path, root, andPrint, options)
    destinations.set(destination, upload)
    upload.finally(() => {
      destinations?.delete(destination)
      if (!destinations?.size) uploadsInFlight.delete(file)
    }).catch(() => {})
    return upload
  }

  private async performUploadFile (file: File, path: string, root: string, andPrint: boolean, options?: AxiosRequestConfig) {
    const filepath = path
      ? `${path}/${file.name}`
      : file.name

    try {
      const abortController = new AbortController()

      this.$store.dispatch('files/updateFileUpload', {
        filepath,
        size: file.size,
        loaded: 0,
        percent: 0,
        speed: 0,
        cancelled: false,
        abortController
      })

      const response = await httpClientActions.serverFilesUploadPost(file, path, root, andPrint, {
        ...options,
        signal: abortController.signal,
        onUploadProgress: (event: AxiosProgressEvent) => {
          if (abortController.signal.aborted) {
            return
          }

          this.$store.dispatch('files/updateFileUpload', {
            filepath,
            loaded: event.loaded,
            size: event.total ?? file.size,
            percent: event.progress ? Math.round(event.progress * 100) : 0,
            speed: event.rate ?? 0
          })
        }
      })

      abortController.abort()

      return response
    } finally {
      this.$store.dispatch('files/removeFileUpload', filepath)
    }
  }

  /** Sends one file; a connection cut is retried from the start once the printer is back (UPLOAD_RETRIES). */
  private async uploadWithRetries (file: File, path: string, root: string, andPrint: boolean, filepath: string, canContinue: () => boolean) {
    // Loaded here, not at the top: this mixin is in every page, and the cloud and Bluetooth services must keep the load order they had.
    let services: [typeof import('@/services/muon-cloud/state'), typeof import('@/services/muon-ble/link')]
    try {
      services = await Promise.all([import('@/services/muon-cloud/state'), import('@/services/muon-ble/link')])
    } catch {
      // No way to tell which printer this is: send it once, and report whatever happens as it is.
      return this.uploadFile(file, path, root, andPrint)
    }
    const [{ cloudState }, ble] = services
    // The printer and session the file was meant for: a retry never goes anywhere else.
    // Stable ids only: a reconnect of the same printer rewrites the address and passes through "not ready", and is not a switch.
    const identity = () => printerIdentity(this.$store, cloudState.activePrinterId)
    const target = { printerId: cloudState.activePrinterId, identity: identity(), accountId: cloudState.account?.id ?? null }
    const sameTarget = () => canContinue() && identity() === target.identity && (cloudState.account?.id ?? null) === target.accountId
    // Watched from before the upload starts: the socket can go down, and be replaced, before the failure reaches here.
    const socket = () => this.$store.state.socket ?? {}
    const link = { down: false, from: socket().connectionId }
    const stop = this.$store.subscribe?.((mutation: { type: string, payload: unknown }) => {
      // An unclean close (the cut) resets the socket and goes to connecting; only a clean one sets open to false.
      if ((mutation.type === 'socket/setSocketOpen' && mutation.payload === false) || mutation.type === 'socket/setReset' || (mutation.type === 'socket/setSocketConnecting' && mutation.payload === true)) link.down = true
    })
    let print = andPrint
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          return await this.uploadFile(file, path, root, print)
        } catch (error: unknown) {
          if (attempt >= UPLOAD_RETRIES || !isConnectionCut(error) || !sameTarget()) throw error
          consola.warn('[FileUpload] connection cut, sending again', file.name, error)
          EventBus.$emit(`The connection was cut while sending ${file.name}. Sending it again from the start (${attempt + 1} of ${UPLOAD_RETRIES}).`, { type: 'warning', timeout: 6000 })
          // The row stays through the wait, so the person can still cancel; its controller ends the wait.
          const waiting = new AbortController()
          this.$store.dispatch('files/updateFileUpload', { filepath, size: file.size, loaded: 0, percent: 0, speed: 0, cancelled: false, abortController: waiting })
          const back = await this.waitForPrinter(waiting.signal, link, target.printerId, ble)
          const cancelled = waiting.signal.aborted || this.$store.state.files.uploads.find((u: FilesUpload) => u.filepath === filepath)?.cancelled
          if (cancelled || !back || !sameTarget()) {
            this.$store.dispatch('files/removeFileUpload', filepath)
            if (cancelled) throw Object.assign(new Error('canceled'), { name: 'CanceledError', code: 'ERR_CANCELED' })
            throw error
          }
          link.down = false
          link.from = socket().connectionId
          // Never ask for a print twice: not when the cut upload had already started one.
          if (this.$store.state.printer?.printer?.print_stats?.state === 'printing') print = false
        }
      }
    } finally {
      if (typeof stop === 'function') stop()
    }
  }

  /**
   * Waits (bounded) after a cut. Over Bluetooth that is a real reconnect: the socket was seen down, or replaced, and is
   * open again with the Bluetooth route no longer dropped; a socket still reading open right after the cut (the slow
   * clock) is not a printer that is back. On another route there is no radio to wait for: a short pause, socket open.
   */
  private async waitForPrinter (signal: AbortSignal, link: { down: boolean, from: string | null }, printerId: string | null, ble: Pick<typeof import('@/services/muon-ble/link'), 'bluetoothDropped' | 'wantsBluetoothFor'>): Promise<boolean> {
    const socket = () => this.$store.state.socket ?? {}
    const overBluetooth = !!printerId && ble.wantsBluetoothFor(printerId)
    for (let waited = 0; waited < (overBluetooth ? UPLOAD_RECONNECT_WAIT_MS : UPLOAD_PAUSE_MS * 15); waited += UPLOAD_RECONNECT_POLL_MS) {
      await new Promise(resolve => setTimeout(resolve, UPLOAD_RECONNECT_POLL_MS))
      if (signal.aborted) return false
      if (!overBluetooth) {
        if (waited + UPLOAD_RECONNECT_POLL_MS >= UPLOAD_PAUSE_MS && socket().open) return true
        continue
      }
      if (!socket().open || socket().connecting || socket().connectionId !== link.from) link.down = true
      if (link.down && socket().open && !(printerId && ble.bluetoothDropped(printerId))) return true
    }
    return !overBluetooth && !!socket().open
  }

  getFullPathAndFile (rootPath: string, file: File | FileWithPath): [string, File] {
    if ('path' in file) {
      return [
        [rootPath, file.path]
          .filter(path => !!path)
          .join('/'),
        file.file
      ]
    } else {
      return [
        rootPath,
        file
      ]
    }
  }

  // Upload some files.
  async uploadFiles (files: FileList | File[] | FileWithPath[], path: string, root: string, andPrint: boolean, canContinue: () => boolean = () => true): Promise<string[] | false> {
    // The file would go to the printer that is still open, not to the one whose page is shown.
    const waiting = pageWaitsFor()
    if (waiting) {
      EventBus.$emit(`Not sent. ${notOpenYet(waiting)}`, { type: 'warning', timeout: 5000 })
      return false
    }
    const pendingFiles = Array.from(files as ArrayLike<File | FileWithPath>)
    // For each file, adds the associated state.
    for (const file of pendingFiles) {
      const [fullPath, fileObject] = this.getFullPathAndFile(path, file)

      const filepath = fullPath
        ? `${fullPath}/${fileObject.name}`
        : fileObject.name

      this.$store.dispatch('files/updateFileUpload', {
        filepath,
        size: fileObject.size,
        loaded: 0,
        percent: 0,
        speed: 0,
        unit: 'kB',
        cancelled: false
      })
    }

    // Async uploads cause issues in moonraker / klipper.
    // So instead, upload sequentially waiting for moonraker to finish
    // processing of each file.
    if (files.length > 1) andPrint = false
    // The files that really reached the printer: a cancelled or failed one is left out.
    const uploaded: string[] = []
    for (const [index, file] of pendingFiles.entries()) {
      const [fullPath, fileObject] = this.getFullPathAndFile(path, file)

      const filepath = fullPath
        ? `${fullPath}/${fileObject.name}`
        : fileObject.name

      // A caller whose commands belong to a captured printer/account checks
      // again after every awaited upload, before the next request is sent.
      if (!canContinue()) {
        for (const remaining of pendingFiles.slice(index)) {
          const [remainingPath, remainingFile] = this.getFullPathAndFile(path, remaining)
          this.$store.dispatch('files/removeFileUpload', remainingPath ? `${remainingPath}/${remainingFile.name}` : remainingFile.name)
        }
        return false
      }

      const fileState = this.$store.state.files.uploads.find((u: FilesUpload) => u.filepath === filepath)

      if (fileState && !fileState?.cancelled) {
        try {
          await this.uploadWithRetries(fileObject, fullPath, root, andPrint, filepath, canContinue)
          uploaded.push(filepath)
          EventBus.$emit(`Uploaded ${fileObject.name}`, { type: 'success', timeout: 4000 })
        } catch (error: unknown) {
          consola.error('[FileUpload] file', error)
          // A cancelled upload was the user's choice, not a failure.
          const cancelled = this.$store.state.files.uploads.find((u: FilesUpload) => u.filepath === filepath)?.cancelled ||
            (error as { name?: string, code?: string } | null)?.name === 'CanceledError' ||
            (error as { code?: string } | null)?.code === 'ERR_CANCELED'
          if (!cancelled) {
            EventBus.$emit(`Upload of ${fileObject.name} failed: ${uploadErrorText(error)}`, {
              type: 'error',
              timeout: -1,
              action: {
                label: 'Try again',
                run: () => {
                  if (canContinue()) this.uploadFiles([fileObject], fullPath, root, andPrint, canContinue).catch(consola.error)
                  else EventBus.$emit('Reconnect to the same printer before trying this upload again.', { type: 'warning', timeout: 5000 })
                }
              }
            })
          }
        }
      } else {
        this.$store.dispatch('files/removeFileUpload', filepath)
      }
    }
    return uploaded
  }
}
