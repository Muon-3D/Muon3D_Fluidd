/**
 * KAN-13413: while the page shows a printer that is not open yet, nothing that starts, heats or moves leaves for the
 * printer that still is. The emergency stop does not ask.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setPageWaitsSource } from '@/router/printerSlugSource'
import { startPrintOnSelected } from '@/services/print-start/selected'
import { SocketActions } from '@/api/socketActions'
import { httpClientActions } from '@/api/httpClientActions'
import FilesMixin from '@/mixins/files'
import { cloudState } from '@/services/muon-cloud/state'
import { MANAGED_API_URL as OVER_MUON3D } from '@/services/muon-cloud/origin'
import { WebSocketClient } from '../socketClient'

const send = vi.fn()
const client = (apiUrl = 'http://hazel.local') => {
  const made = new WebSocketClient({ url: '', store: { state: { socket: {}, files: {}, config: { apiUrl } }, dispatch: vi.fn(), commit: vi.fn() } } as never)
  made.connection = { readyState: 1, send, close: vi.fn(), addEventListener: vi.fn() } as never
  return made
}
const methods = () => send.mock.calls.map(([packet]) => (typeof packet === 'string' ? JSON.parse(packet) : packet).method)

beforeEach(() => { send.mockClear() })
afterEach(() => {
  setPageWaitsSource(() => null)
  vi.restoreAllMocks()
})

describe("the page's printer is not open yet", () => {
  const acts = ['printer.gcode.script', 'printer.print.start', 'printer.print.resume', 'printer.print.pause', 'printer.print.cancel', 'printer.restart', 'printer.firmware_restart', 'server.job_queue.start', 'server.job_queue.post_job', 'machine.reboot', 'machine.shutdown', 'machine.device_power.on', 'machine.device_power.off']

  it.each(acts)('%s is not sent, and is once it is open', async method => {
    setPageWaitsSource(() => 'Oak')
    await expect(Promise.resolve(client().emit(method, { params: {} }))).resolves.toBeUndefined()
    expect(send).not.toHaveBeenCalled()
    setPageWaitsSource(() => null)
    Promise.resolve(client().emit(method, { params: {} })).catch(() => {})
    expect(methods()).toEqual([method])
  })

  it.each(['printer.emergency_stop', 'printer.objects.subscribe', 'server.files.list'])('%s is sent all the same', method => {
    setPageWaitsSource(() => 'Oak')
    Promise.resolve(client().emit(method, { params: {} })).catch(() => {})
    expect(methods()).toEqual([method])
  })

  it('a start still being checked when the page changes is not sent', async () => {
    const start = vi.spyOn(SocketActions, 'printerPrintStart').mockResolvedValue(undefined as never)
    vi.spyOn(httpClientActions, 'get').mockImplementation(async () => {
      setPageWaitsSource(() => 'Oak')
      return { status: 200, data: { result: { status: { print_stats: { state: 'standby', filename: '' }, pause_resume: { is_paused: false } } } } } as never
    })
    await expect(startPrintOnSelected('part.gcode', { printer: () => 'http://hazel.local' })).resolves.toBe(false)
    expect(start).not.toHaveBeenCalled()
  })

  it('a file dropped on the page is not uploaded', async () => {
    setPageWaitsSource(() => 'Oak')
    const upload = vi.spyOn(httpClientActions, 'serverFilesUploadPost')
    const owner = { $store: { dispatch: vi.fn(), state: { files: { uploads: [] } } } }
    const { uploadFiles } = (FilesMixin as unknown as { options: { methods: { uploadFiles: (this: unknown, ...a: unknown[]) => Promise<unknown> } } }).options.methods
    await expect(uploadFiles.call(owner, [new File(['G28'], 'part.gcode')], '', 'gcodes', false)).resolves.toBe(false)
    expect(upload).not.toHaveBeenCalled()
    expect(owner.$store.dispatch).not.toHaveBeenCalled()
  })
})

describe("the session of the open printer's page has ended", () => {
  afterEach(() => { cloudState.endedPage = null; cloudState.activePrinterId = null })

  it.each(['printer.gcode.script', 'printer.print.start', 'printer.print.cancel', 'server.files.list'])('%s is not sent', async method => {
    cloudState.activePrinterId = cloudState.endedPage = 'p1'
    await expect(Promise.resolve(client(OVER_MUON3D).emit(method, { params: {} }))).resolves.toBeUndefined()
    expect(send).not.toHaveBeenCalled()
  })

  it('the emergency stop is sent all the same', () => {
    cloudState.activePrinterId = cloudState.endedPage = 'p1'
    Promise.resolve(client(OVER_MUON3D).emit('printer.emergency_stop', { urgent: true })).catch(() => {})
    expect(methods()).toEqual(['printer.emergency_stop'])
  })

  it.each(['printer.print.pause', 'printer.print.cancel', 'printer.gcode.script'])('%s is sent to a printer open at its own address', method => {
    // Another printer was opened through Muon3D before, and is still the last one of that kind.
    cloudState.activePrinterId = cloudState.endedPage = 'p1'
    Promise.resolve(client().emit(method, { params: {} })).catch(() => {})
    expect(methods()).toEqual([method])
  })
})
