/**
 * @vitest-environment node
 */
import Vue from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { saveToLibrary } from '../save'
import { createLibraryClient } from '../api'
import { gzip, sha256Hex } from '../bytes'
import { downloadSharedGcode, fetchGcode, gcodeFileName, sendToPrinter, watchForStart, type PrintTarget, type SendMode } from '../print-on'
import { resetLibrary, setLibraryClient } from '../store'
import { fakeService } from './fakeService'
import { fresh } from '@/services/print-start/__tests__/fresh'
import { START_PENDING_MESSAGE } from '@/services/print-start/guard'
import { notePrintInterrupted } from '@/services/print-start/interrupt'
import { EventBus } from '@/eventBus'

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  read: vi.fn(),
  start: vi.fn(),
  queue: vi.fn(),
  remember: vi.fn(),
  active: { slug: null as string | null }
}))

vi.mock('@/api/httpClientActions', () => ({
  httpClientActions: {
    serverFilesUploadPost: mocks.upload,
    get: mocks.read,
    post: (url: string, data: { filename: string }) => (url === '/printer/print/start' ? mocks.start(data.filename) : Promise.reject(new Error(url)))
  }
}))
vi.mock('../runs', () => ({ rememberLibraryFile: mocks.remember }))
vi.mock('@/api/socketActions', () => ({ SocketActions: { serverJobQueuePostJob: mocks.queue } }))
vi.mock('@/services/printer-pages', () => ({
  isActiveSlug: (slug: string) => slug === mocks.active.slug,
  printerPath: (slug: string, page = '') => (page ? `/${slug}/${page}` : `/${slug}`)
}))
vi.mock('@/services/muon-cloud/state', async () => {
  const { default: V } = await import('vue')
  return { cloudState: V.observable({ account: { id: 'jack' } }), cloudPrinterConnection: async () => { throw new Error('none') } }
})

const GCODE = '; Hinge bracket\nG28\nG1 X10 Y10 E1\n'.repeat(20)
const HAZEL: PrintTarget = { id: 'a'.repeat(64), name: 'Hazel', slug: 'hazel-52be', active: false }

/** The printer Fluidd is on, as much of Fluidd's store as Print on… reads: PLA loaded, a 0.4 mm nozzle, idle. */
function fakeStore (material = 'PLA') {
  const state = Vue.observable({
    config: { apiUrl: 'http://hazel.local', uiSettings: { spoolman: { autoSpoolSelectionDialog: false } } },
    printer: {
      printer: {
        print_stats: { state: 'standby', filename: '' },
        save_variables: { variables: { muon_material: material } },
        configfile: { settings: { extruder: { nozzle_diameter: 0.4 } } }
      }
    }
  })
  const watcher = new Vue()
  return {
    state,
    getters: { 'socket/getConnectionState': true, 'auth/getAuthenticated': true, 'printer/getKlippyReady': true, 'spoolman/getAvailable': false },
    dispatch: vi.fn(async () => {}),
    commit: vi.fn(),
    watch: (getter: (s: typeof state) => unknown, cb: (value: any) => void) => watcher.$watch(() => getter(state), cb),
    printing: (filename: string) => { state.printer.printer.print_stats = { state: 'printing', filename } }
  }
}

async function savedPrint () {
  const service = fakeService({ presign: true })
  setLibraryClient(service.client())
  const saved = await saveToLibrary(service.client(), {
    item: null,
    name: 'Hinge bracket',
    origin: 'save',
    consent: null,
    project: new Uint8Array([80, 75, 3, 4]).buffer,
    outputs: [{ gcode: new TextEncoder().encode(GCODE).buffer, name: 'hinge.gcode', setup: { printerModel: 'Muon3D M1', nozzleMm: 0.4, material: 'PLA' }, printSeconds: 600, filamentGrams: 3 }],
    thumbnail: null,
    summary: {}
  })
  return { service, item: saved.item, setup: saved.item.setups![0] }
}

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await Vue.nextTick()
    await new Promise(resolve => setTimeout(resolve, 0))
  }
}

async function send (mode: SendMode, store = fakeStore(), order: string[] = []) {
  const { service, item, setup } = await savedPrint()
  const router = { push: vi.fn(async (path: string) => { order.push(`open ${path}`); mocks.active.slug = 'hazel-52be' }) }
  const sent = sendToPrinter({ router: router as never, store: store as never, item, setup, target: HAZEL, mode })
  return { service, item, store, sent }
}

beforeEach(() => {
  resetLibrary('jack')
  mocks.active.slug = null
  for (const m of [mocks.upload, mocks.start, mocks.queue, mocks.remember]) m.mockReset()
  mocks.upload.mockImplementation(async (file: File) => ({ data: { item: { path: file.name } } }))
  mocks.read.mockReset().mockResolvedValue(fresh())
})

describe('Print on…', () => {
  it('downloads and unpacks the G-code, opens the printer, uploads through Fluidd, then starts it', async () => {
    const order: string[] = []
    mocks.upload.mockImplementation(async (file: File, path: string, root: string, print: boolean) => {
      order.push(`upload ${file.name} ${path || '(top)'} ${root} print=${print}`)
      expect(await file.text()).toBe(GCODE)
      return { data: { item: { path: file.name } } }
    })
    mocks.start.mockImplementation(async (path: string) => { order.push(`start ${path}`) })
    const { sent } = await send('print', fakeStore(), order)
    await sent
    expect(order).toEqual([
      'open /hazel-52be/jobs',
      'upload Hinge bracket.gcode (top) gcodes print=false',
      'start Hinge bracket.gcode'
    ])
    expect(mocks.queue).not.toHaveBeenCalled()
  })

  it('says a second press is already on its way, and starts nothing more', async () => {
    let answer: () => void = () => {}
    mocks.start.mockImplementation(() => new Promise<void>(resolve => { answer = resolve }))
    const say = vi.spyOn(EventBus, '$emit')
    const first = await send('print')
    await vi.waitFor(() => expect(mocks.start).toHaveBeenCalledTimes(1))
    const second = await send('print', first.store)
    await second.sent
    expect(say).toHaveBeenCalledWith(START_PENDING_MESSAGE, expect.anything())
    expect(mocks.start).toHaveBeenCalledTimes(1)
    answer()
    await first.sent
    say.mockRestore()
  })

  it('counts the print as printed on that printer once the printer answers its start, and once', async () => {
    const { service, item, sent } = await send('print')
    await sent
    await settle()
    expect(service.events).toEqual([{
      item: item.id,
      kind: 'printed',
      printer_name: 'Hazel',
      setup: { printer_model: 'Muon3D M1', nozzle_mm: 0.4, material: 'PLA' },
      version: 1
    }])
  })

  it('remembers the hash of the G-code as stored (the gzip bytes), with its item and version, for run reporting', async () => {
    const stored = await gzip(new TextEncoder().encode(GCODE))
    const { service, item, sent } = await send('print')
    await sent
    const [file] = (await service.client().versions(item.id)).versions[0].files.filter(f => f.role === 'gcode')
    expect(file.sha256).toBe(await sha256Hex(stored))
    expect(file.sha256).not.toBe(await sha256Hex(new TextEncoder().encode(GCODE)))
    expect(mocks.remember).toHaveBeenCalledWith('Hinge bracket.gcode', { gcode_sha256: file.sha256, item_id: item.id, version: 1 })
  })

  it('refuses a stored G-code that does not match its version listing, before anything is uploaded', async () => {
    const { service, item, setup } = await savedPrint()
    const listing = (await service.client().versions(item.id)).versions[0].files.find(f => f.id === setup.file_id)!
    const expected = { sha256: listing.sha256, size_bytes: listing.size_bytes, encoding: listing.encoding }
    await expect(fetchGcode(item, setup, { ...expected, sha256: 'f'.repeat(64) })).rejects.toThrow('did not match')
    await expect(fetchGcode(item, setup, { ...expected, size_bytes: expected.size_bytes + 1 })).rejects.toThrow('did not match')
    await expect(fetchGcode(item, setup, expected)).resolves.toMatchObject({ stored_sha256: expected.sha256 })
  })

  it('starts nothing when the screen says ready and the printer, read right before, says paused', async () => {
    mocks.read.mockResolvedValue(fresh('paused'))
    const { sent } = await send('print')
    await expect(sent).rejects.toThrow('A print is paused. Resume or cancel it first.')
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('starts nothing when the connection changed during the read', async () => {
    const store = fakeStore()
    mocks.read.mockImplementation(async () => { store.state.config.apiUrl = 'http://oak.local'; return fresh() })
    const { sent } = await send('print', store)
    await expect(sent).rejects.toThrow('the printer changed')
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('starts nothing while the printer\'s queue starts jobs by itself (KAN-13890)', async () => {
    mocks.read.mockImplementation(async (url: string) => url === '/server/job_queue/status'
      ? { status: 200, data: { result: { queue_state: 'ready', queued_jobs: [{ job_id: '1' }] } } }
      : fresh())
    const { sent } = await send('print')
    await expect(sent).rejects.toThrow('Hazel\'s queue starts prints by itself')
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('counts nothing when the printer refuses the start', async () => {
    mocks.start.mockRejectedValueOnce(new Error('Printer is busy'))
    const { service, sent } = await send('print')
    await expect(sent).rejects.toThrow('Printer is busy')
    await settle()
    expect(service.events).toEqual([])
  })

  it('adds nothing to the queue after a stop pressed while the file was going up (KAN-13897)', async () => {
    const store = fakeStore()
    store.state.printer.printer.print_stats = { state: 'printing', filename: 'other.gcode' }
    mocks.read.mockResolvedValue(fresh('printing'))
    mocks.upload.mockImplementation(async (file: File) => { notePrintInterrupted(); return { data: { item: { path: file.name } } } })
    const { sent } = await send('queue', store)
    await sent
    expect(mocks.queue).not.toHaveBeenCalled()
  })

  it('counts a queued print once the printer prints that file, and only once', async () => {
    const store = fakeStore()
    store.state.printer.printer.print_stats = { state: 'printing', filename: 'other.gcode' }
    mocks.read.mockResolvedValue(fresh('printing'))
    const { service, item, sent } = await send('queue', store)
    await sent
    await settle()
    expect(service.events).toEqual([])

    store.printing('another.gcode')
    await settle()
    expect(service.events).toEqual([])

    store.printing('Hinge bracket.gcode')
    await settle()
    expect(service.events).toEqual([expect.objectContaining({ item: item.id, kind: 'printed', printer_name: 'Hazel' })])

    store.state.printer.printer.print_stats = { state: 'paused', filename: 'Hinge bracket.gcode' }
    await settle()
    store.printing('Hinge bracket.gcode')
    await settle()
    expect(service.events).toHaveLength(1)
  })

  it('stops before the upload when the printer turns out to have another material loaded', async () => {
    const { sent } = await send('print', fakeStore('PETG'))
    await expect(sent).rejects.toThrow('PETG loaded. This print was sliced for PLA.')
    expect(mocks.upload).not.toHaveBeenCalled()
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('never starts on a printer that is printing something else: that goes in its queue', async () => {
    const store = fakeStore()
    store.printing('other.gcode')
    const { sent } = await send('print', store)
    await expect(sent).rejects.toThrow('A print is running. Nothing was started.')
    expect(mocks.upload).not.toHaveBeenCalled()

    mocks.active.slug = null
    mocks.read.mockResolvedValue(fresh('printing'))
    const queued = await send('queue', store)
    await queued.sent
    expect(mocks.queue).toHaveBeenCalledWith(['Hinge bracket.gcode'])
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('leaves it out of the queue of an idle printer unless somebody says its plate is clear (KAN-13309)', async () => {
    const { sent } = await send('queue')
    await sent
    expect(mocks.queue).not.toHaveBeenCalled()
  })

  it('Save to the printer uploads it and starts nothing', async () => {
    const { sent } = await send('save')
    await sent
    expect(mocks.upload).toHaveBeenCalledTimes(1)
    expect(mocks.start).not.toHaveBeenCalled()
    expect(mocks.queue).not.toHaveBeenCalled()
  })

  it('opens the Spoolman dialog first, when Fluidd asks for a spool before a print', async () => {
    const store = fakeStore()
    store.getters['spoolman/getAvailable'] = true
    store.state.config.uiSettings.spoolman.autoSpoolSelectionDialog = true
    const { sent } = await send('print', store)
    await sent
    expect(store.commit).toHaveBeenCalledWith('spoolman/setDialogState', { show: true, filename: 'Hinge bracket.gcode' })
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('counts nothing once Fluidd has switched to another printer', async () => {
    const store = fakeStore()
    const started = vi.fn()
    watchForStart(store as never, 'Hinge bracket.gcode', started)
    store.state.config.apiUrl = 'http://walnut.local'
    await settle()
    store.printing('Hinge bracket.gcode')
    await settle()
    expect(started).not.toHaveBeenCalled()
  })

  it('names the file for the printer: no path, nothing a shell reads', () => {
    expect(gcodeFileName({ name: 'Hinge bracket' })).toBe('Hinge bracket.gcode')
    expect(gcodeFileName({ name: '../config/printer.cfg' })).toBe('config-printer.cfg.gcode')
    expect(gcodeFileName({ name: 'a/b\\c:d*e?f"g<h>i|j' })).toBe('a-b-c-d-e-f-g-h-i-j.gcode')
  })
})

describe('downloadSharedGcode', () => {
  function serve (response: () => Response) {
    const fetcher = vi.fn<[string, RequestInit], Promise<Response>>(async () => response())
    setLibraryClient(createLibraryClient({ baseUrl: 'https://models.invalid', assertion: { get: async () => 'a', drop: () => {} }, fetch: fetcher as unknown as typeof fetch }))
    return fetcher
  }

  // The listing is the model service's public detail file: {id, role, format, encoding, size_bytes, sha256, setup}, where sha256 is of the stored bytes.
  it('POSTs {} and returns the served G-code: size and hash checked on the stored gzip bytes, then unzipped', async () => {
    const text = new TextEncoder().encode(GCODE)
    const stored = await gzip(text)
    const fetcher = serve(() => new Response(stored))
    const expected = { sha256: await sha256Hex(stored), size_bytes: stored.byteLength, encoding: 'gzip' as const }
    expect(expected.sha256).not.toBe(await sha256Hex(text))
    const got = await downloadSharedGcode('share', 'file', expected)
    expect(got.bytes).toEqual(text)
    expect(got.stored_sha256).toBe(expected.sha256)
    expect(JSON.parse((fetcher.mock.calls[0][1] as RequestInit).body as string)).toEqual({})
  })

  it('refuses bytes that do not match the listing', async () => {
    const stored = await gzip(new TextEncoder().encode(GCODE))
    serve(() => new Response(stored))
    await expect(downloadSharedGcode('share', 'file', { sha256: 'f'.repeat(64), size_bytes: stored.byteLength, encoding: 'gzip' })).rejects.toThrow('did not match')
  })

  it('checks the hash before unzipping: damaged gzip bytes fail the check, not the decompressor', async () => {
    const stored = await gzip(new TextEncoder().encode(GCODE))
    const listed = { sha256: await sha256Hex(stored), size_bytes: stored.byteLength, encoding: 'gzip' as const }
    const damaged = stored.slice(); damaged[Math.floor(damaged.length / 2)] ^= 0xff
    serve(() => new Response(damaged))
    await expect(downloadSharedGcode('share', 'file', listed)).rejects.toThrow('did not match its listing')
  })

  it('takes identity bytes as they are, even ones that begin like gzip', async () => {
    const plain = new Uint8Array([0x1f, 0x8b, 0x42, 0x43])
    serve(() => new Response(plain))
    const got = await downloadSharedGcode('share', 'file', { sha256: await sha256Hex(plain), size_bytes: 4, encoding: 'identity' })
    expect(got).toEqual({ bytes: plain, stored_sha256: await sha256Hex(plain) })
  })

  it('surfaces a 4xx refusal', async () => {
    serve(() => new Response(JSON.stringify({ error: { code: 'not_found', message: 'Not found' } }), { status: 404 }))
    await expect(downloadSharedGcode('share', 'file', { sha256: 'a'.repeat(64), size_bytes: 1, encoding: 'gzip' })).rejects.toMatchObject({ code: 'not_found' })
  })
})

describe('Print on…, a public print (Library v2 Discover)', () => {
  async function shared () {
    const stored = await gzip(new TextEncoder().encode(GCODE))
    const sha256 = await sha256Hex(stored)
    const shareFile = vi.fn(async () => stored)
    // recordPrinted would call printed(): a public print must never reach it.
    const printed = vi.fn(async () => ({ item: {} }))
    setLibraryClient({ shareFile, printed } as never)
    const setup = { printer_model: 'Muon3D M1', nozzle_mm: 0.4, material: 'PLA', file_id: 'f1', print_seconds: 600, filament_g: 3 }
    const item = { id: 'pub-1', name: 'Spiral vase', version: 3 }
    const router = { push: vi.fn(async () => { mocks.active.slug = 'hazel-52be' }) }
    return { stored, sha256, shareFile, printed, setup, item, router }
  }

  it('downloads over the share route, checks the listed hash, prints, and records nothing in the Library', async () => {
    const { sha256, shareFile, printed, setup, item, router } = await shared()
    const expected = { f1: { sha256, size_bytes: (await gzip(new TextEncoder().encode(GCODE))).byteLength, encoding: 'gzip' as const } }
    await sendToPrinter({ router: router as never, store: fakeStore() as never, item, setup, target: HAZEL, mode: 'print', shared: { expected } })
    expect(shareFile).toHaveBeenCalledWith('pub-1', 'f1')
    expect(mocks.start).toHaveBeenCalledWith('Spiral vase.gcode')
    // A public print is not the person's own: remembered by its publication, never as an item or version.
    expect(mocks.remember).toHaveBeenCalledWith('Spiral vase.gcode', { gcode_sha256: sha256, publication_id: 'pub-1' })
    for (const [, start] of mocks.remember.mock.calls) expect(start).not.toHaveProperty('item_id')
    await settle()
    expect(printed).not.toHaveBeenCalled()
  })

  it('refuses a public G-code whose bytes do not match its listing, before anything is uploaded', async () => {
    const { setup, item, router } = await shared()
    const expected = { f1: { sha256: '0'.repeat(64), size_bytes: 10, encoding: 'gzip' as const } }
    await expect(sendToPrinter({ router: router as never, store: fakeStore() as never, item, setup, target: HAZEL, mode: 'print', shared: { expected } })).rejects.toThrow(/did not match/)
    expect(mocks.upload).not.toHaveBeenCalled()
  })

  it('queues a public print without counting it as one of yours', async () => {
    const { sha256, setup, item, router, printed } = await shared()
    const size = (await gzip(new TextEncoder().encode(GCODE))).byteLength
    const store = fakeStore()
    await sendToPrinter({ router: router as never, store: store as never, item, setup, target: HAZEL, mode: 'queue', confirm: async () => true, shared: { expected: { f1: { sha256, size_bytes: size, encoding: 'gzip' } } } })
    expect(mocks.queue).toHaveBeenCalledWith(['Spiral vase.gcode'])
    // The printer reaches it in its queue: what a print of yours would count.
    store.printing('Spiral vase.gcode')
    await settle()
    expect(printed).not.toHaveBeenCalled()
    expect(mocks.remember).toHaveBeenCalledWith('Spiral vase.gcode', { gcode_sha256: sha256, publication_id: 'pub-1' })
    for (const [, start] of mocks.remember.mock.calls) expect(start).not.toHaveProperty('item_id')
  })

  it('refuses a public G-code that its publication lists no checksum for', async () => {
    const { setup, item, router } = await shared()
    await expect(sendToPrinter({ router: router as never, store: fakeStore() as never, item, setup, target: HAZEL, mode: 'print', shared: { expected: {} } })).rejects.toThrow(/checksum/)
    expect(mocks.upload).not.toHaveBeenCalled()
  })
})
