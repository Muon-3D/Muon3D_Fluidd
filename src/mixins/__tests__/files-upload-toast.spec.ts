import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import FilesMixin, { UPLOAD_RETRIES, isConnectionCut, uploadErrorText } from '../files'
import { httpClientActions } from '@/api/httpClientActions'
import { EventBus } from '@/eventBus'

vi.mock('@/api/httpClientActions', () => ({
  httpClientActions: { serverFilesUploadPost: vi.fn() }
}))
vi.mock('@/eventBus', () => ({ EventBus: { $emit: vi.fn(), bus: { $emit: vi.fn() } } }))

const methods = (FilesMixin as any).options.methods

function uploader () {
  const uploads: Array<Record<string, unknown>> = []
  const owner: any = {
    $store: {
      state: { files: { uploads }, socket: { open: true } },
      dispatch: vi.fn((action: string, payload: any) => {
        if (action === 'files/updateFileUpload') {
          const found = uploads.find(u => u.filepath === payload.filepath)
          if (found) Object.assign(found, payload)
          else uploads.push({ ...payload })
        } else if (action === 'files/removeFileUpload') {
          const at = uploads.findIndex(u => u.filepath === payload)
          if (at >= 0) uploads.splice(at, 1)
        }
      })
    }
  }
  for (const name of ['uploadFiles', 'uploadFile', 'performUploadFile', 'getFullPathAndFile', 'uploadWithRetries', 'waitForPrinter']) owner[name] = methods[name].bind(owner)
  return owner
}

describe('upload over the cloud link: the user is told how it went', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('says the file uploaded when the printer accepts it', async () => {
    vi.mocked(httpClientActions.serverFilesUploadPost).mockResolvedValue({ data: { result: { item: { path: 'cube.gcode', root: 'gcodes' } } } } as any)
    const file = new File(['G28\n'], 'cube.gcode')
    await expect(uploader().uploadFiles([file], '', 'gcodes', false)).resolves.toEqual(['cube.gcode'])
    expect(EventBus.$emit).toHaveBeenCalledWith('Uploaded cube.gcode', { type: 'success', timeout: 4000 })
  })

  it('shows the link\'s own error text when the printer stops the stream', async () => {
    vi.mocked(httpClientActions.serverFilesUploadPost).mockRejectedValue(new Error('sending stopped by peer: error 0'))
    const file = new File(['G28\n'], 'cube.gcode')
    await expect(uploader().uploadFiles([file], '', 'gcodes', false)).resolves.toEqual([])
    expect(EventBus.$emit).toHaveBeenCalledWith('Upload of cube.gcode failed: Connection cut during upload: sending stopped by peer: error 0', expect.objectContaining({ type: 'error', timeout: -1, action: { label: 'Try again', run: expect.any(Function) } }))
  })

  it('says nothing went wrong when the user cancelled', async () => {
    vi.mocked(httpClientActions.serverFilesUploadPost).mockRejectedValue(Object.assign(new Error('canceled'), { name: 'CanceledError', code: 'ERR_CANCELED' }))
    const file = new File(['G28\n'], 'cube.gcode')
    await uploader().uploadFiles([file], '', 'gcodes', false)
    expect(EventBus.$emit).not.toHaveBeenCalled()
  })

  it('retries the same file and captured folder after a failure', async () => {
    vi.mocked(httpClientActions.serverFilesUploadPost).mockRejectedValueOnce(new Error('Invalid path')).mockResolvedValue({} as any)
    const file = new File(['G28\n'], 'cube.gcode')
    const owner = uploader()
    await owner.uploadFiles([file], 'parts/nested', 'gcodes', false)
    const options = vi.mocked(EventBus.$emit).mock.calls.at(-1)?.[1]
    options?.action?.run()
    await vi.waitFor(() => expect(httpClientActions.serverFilesUploadPost).toHaveBeenCalledTimes(2))
    expect(vi.mocked(httpClientActions.serverFilesUploadPost).mock.calls.map(call => call.slice(0, 4)))
      .toEqual([[file, 'parts/nested', 'gcodes', false], [file, 'parts/nested', 'gcodes', false]])
  })
})

// KAN-7617: Bluetooth cut the upload a few minutes in; the printer keeps nothing of a request that did not finish.
describe('a connection cut mid-upload is met by sending the file again', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('sends it again from the start after one cut, and says so without an error', async () => {
    vi.mocked(httpClientActions.serverFilesUploadPost).mockRejectedValueOnce(new Error('closed')).mockResolvedValue({} as any)
    const file = new File(['G28\n'], 'clothespin.gcode')
    const done = uploader().uploadFiles([file], '', 'gcodes', false)
    await vi.runAllTimersAsync()
    await expect(done).resolves.toEqual(['clothespin.gcode'])
    expect(httpClientActions.serverFilesUploadPost).toHaveBeenCalledTimes(2)
    const messages = vi.mocked(EventBus.$emit).mock.calls.map(c => String(c[0]))
    expect(messages.some(m => /sending it again from the start \(1 of 3\)/i.test(m))).toBe(true)
    expect(messages).toContain('Uploaded clothespin.gcode')
    expect(messages.some(m => m.includes('failed'))).toBe(false)
  })

  it('gives up with the real reason after the retries are spent', async () => {
    vi.mocked(httpClientActions.serverFilesUploadPost).mockRejectedValue(new Error('sending stopped by peer: error 0'))
    const done = uploader().uploadFiles([new File(['G28\n'], 'cube.gcode')], '', 'gcodes', false)
    await vi.runAllTimersAsync()
    await expect(done).resolves.toEqual([])
    expect(httpClientActions.serverFilesUploadPost).toHaveBeenCalledTimes(UPLOAD_RETRIES + 1)
    expect(EventBus.$emit).toHaveBeenCalledWith('Upload of cube.gcode failed: Connection cut during upload: sending stopped by peer: error 0', expect.objectContaining({ type: 'error' }))
  })

  it('does not try again for an answer from the printer, a stall or a cancel', async () => {
    for (const error of [
      Object.assign(new Error('Request failed'), { response: { status: 422, data: '' } }),
      new Error('Bluetooth upload stopped making progress. Reconnect over Bluetooth and try again, or connect the printer to Wi-Fi.'),
      Object.assign(new Error('canceled'), { name: 'CanceledError', code: 'ERR_CANCELED' })
    ]) {
      vi.mocked(httpClientActions.serverFilesUploadPost).mockReset().mockRejectedValue(error)
      const done = uploader().uploadFiles([new File(['G28\n'], 'a.gcode')], '', 'gcodes', false)
      await vi.runAllTimersAsync()
      await done
      expect(httpClientActions.serverFilesUploadPost).toHaveBeenCalledTimes(1)
    }
  })

  it('knows a cut from anything else', () => {
    expect(isConnectionCut(new Error('Bluetooth connection closed'))).toBe(true)
    expect(isConnectionCut(new Error('Bluetooth dropped: Nothing came over Bluetooth for 15 seconds. Reconnect, or choose how to connect.'))).toBe(true)
    expect(isConnectionCut(new Error('Invalid path'))).toBe(false)
    expect(isConnectionCut({ response: { status: 502 } })).toBe(false)
  })
})

describe('uploadErrorText', () => {
  it('prefers what the printer said', () => {
    expect(uploadErrorText({ response: { status: 403, data: 'muon-link refused this upload: a remote session uploads to the gcodes root only' } }))
      .toBe('muon-link refused this upload: a remote session uploads to the gcodes root only (HTTP 403)')
    expect(uploadErrorText({ response: { status: 400, data: { error: { message: 'Invalid path' } } } })).toBe('Invalid path (HTTP 400)')
    expect(uploadErrorText({ response: { status: 502, data: '' } })).toBe('the printer answered HTTP 502')
  })
  it('falls back to the transport error', () => {
    expect(uploadErrorText(new Error('closed'))).toBe('Connection cut during upload: closed')
    expect(uploadErrorText(undefined)).toBe('unknown error')
  })
})
