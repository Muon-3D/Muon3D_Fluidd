import type { AppFile, FilesUpload, AppFileThumbnail, KlipperFileMeta } from '@/store/files/types'
import Vue from 'vue'
import { Component } from 'vue-property-decorator'
import type { AxiosRequestConfig, AxiosProgressEvent } from 'axios'
import { httpClientActions } from '@/api/httpClientActions'
import type { FileWithPath } from '@/types'
import consola from 'consola'
import { EventBus } from '@/eventBus'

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
          url: this.createFileUrl(thumb.relative_path, filepath, date)
        }
      }
    }
  }

  /**
   * Loads a gcode file and parses for the gcode-viewer.
   */
  async getGcode (file: AppFile) {
    const sizeInMB = file.size / 1024 / 1024

    const result = (
      sizeInMB < 100 ||
      await this.$confirm(
        this.$t('app.gcode.msg.confirm', {
          filename: file.filename,
          size: this.$filters.getReadableFileSizeString(file.size)
        }).toString(), {
          title: 'Load a large file?',
          buttonTrueText: 'Load it'
        })
    )

    if (result) {
      const path = file.path ? `gcodes/${file.path}` : 'gcodes'
      return await this.getFile<string>(file.filename, path, file.size, {
        responseType: 'text',
        transformResponse: [v => v]
      })
    }
  }

  /**
   * Will retrieve a file blob for independent processing.
   * @param filename The filename to retrieve
   * @param path The path to the file
   */
  async getFile<T = any> (filename: string, path: string, size = 0, options?: AxiosRequestConfig) {
    // Sort out the filepath
    const filepath = path ? `${path}/${filename}` : filename

    try {
      const abortController = new AbortController()

      // Add an entry to vuex indicating we're downloading a file.
      this.$store.dispatch('files/updateFileDownload', {
        filepath,
        size,
        loaded: 0,
        percent: 0,
        speed: 0,
        abortController
      })

      const response = await httpClientActions.serverFilesGet<T>(filepath, {
        ...options,
        signal: abortController.signal,
        onDownloadProgress: (event: AxiosProgressEvent) => {
          if (abortController.signal.aborted) {
            return
          }

          const progress = event.progress ?? (
            size > 0
              ? event.loaded / size
              : 0
          )

          const payload: any = {
            filepath,
            loaded: event.loaded,
            percent: Math.round(progress * 100),
            speed: event.rate ?? 0
          }

          if (event.total) {
            size = payload.size = event.total
          }

          this.$store.dispatch('files/updateFileDownload', payload)
        }
      })

      abortController.abort()

      return response
    } finally {
      this.$store.dispatch('files/removeFileDownload')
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
      const url = await this.createFileUrlWithToken(filename, path)

      // Create a link, handle its click - and finally remove it again.
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', filename)
      link.setAttribute('target', '_blank')
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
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

    return this.isTrustedUser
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
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.uploadFile(file, path, root, andPrint)
      } catch (error: unknown) {
        const cancelled = this.$store.state.files.uploads.find((u: FilesUpload) => u.filepath === filepath)?.cancelled
        if (attempt >= UPLOAD_RETRIES || cancelled || !isConnectionCut(error) || !canContinue()) throw error
        consola.warn('[FileUpload] connection cut, sending again', file.name, error)
        EventBus.$emit(`The connection was cut while sending ${file.name}. Sending it again from the start (${attempt + 1} of ${UPLOAD_RETRIES}).`, { type: 'warning', timeout: 6000 })
        await this.waitForPrinter()
      }
    }
  }

  /** Waits (bounded) for the printer's socket to be open again after a drop. */
  private async waitForPrinter () {
    await new Promise(resolve => setTimeout(resolve, UPLOAD_RECONNECT_POLL_MS * 2))
    for (let waited = 0; waited < UPLOAD_RECONNECT_WAIT_MS; waited += UPLOAD_RECONNECT_POLL_MS) {
      if (this.$store.state.socket.open) return
      await new Promise(resolve => setTimeout(resolve, UPLOAD_RECONNECT_POLL_MS))
    }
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
