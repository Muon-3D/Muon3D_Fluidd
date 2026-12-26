/** Each place in Control that starts a print: a fresh answer of "paused" must hold it, whatever the screen says. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { httpClientActions } from '@/api/httpClientActions'
import { SocketActions } from '@/api/socketActions'
import { EventBus } from '@/eventBus'
import OverviewMixin from '@/mixins/overview'
import CommandBar from '@/components/layout/CommandBar.vue'
import SpoolSelectionDialog from '@/components/widgets/spoolman/SpoolSelectionDialog.vue'
import Jobs from '@/views/Jobs.vue'
import M1Screen from '@/components/m1/M1Screen.vue'
import UsbBrowser from '@/components/usb/UsbBrowser.vue'
import History from '@/views/History.vue'
import PrintOnMixin from '@/mixins/print-on'
import MoonrakerAdapter from '@/services/foreign-printers/adapters/moonraker'
import { PAUSED_MESSAGE } from '../guard'
import { checks, fresh } from './fresh'

const bridge = vi.hoisted(() => ({ host: null as any }))
vi.mock('@/services/panel-embed/bridge', () => ({
  PanelBridge: class { constructor (_frame: unknown, host: unknown) { bridge.host = host } }
}))
vi.mock('@/utils/uploadChecksum', () => ({ uploadChecksum: async () => 'c'.repeat(64) }))
vi.mock('@/services/jobs/preprint', async original => ({ ...(await original() as object), preprintFor: vi.fn(async () => ({})) }))

const method = (component: unknown, name: string): ((...args: any[]) => any) =>
  (component as { options: { methods: Record<string, (...args: any[]) => any> } }).options.methods[name]
const paused = () => vi.spyOn(httpClientActions, 'get').mockResolvedValue(fresh('standby', true) as never)
const store = { state: { config: { apiUrl: 'http://hazel.local', uiSettings: { spoolman: {} } }, printer: { printer: {} }, socket: { connectionId: 1 } }, getters: {}, commit: vi.fn(), dispatch: vi.fn(), subscribeAction: () => () => {} }
const spies = () => ({
  print: vi.spyOn(SocketActions, 'printerPrintStart').mockResolvedValue(undefined),
  queue: vi.spyOn(SocketActions, 'serverJobQueueStart').mockResolvedValue(undefined),
  said: vi.spyOn(EventBus, '$emit')
})

afterEach(() => { vi.restoreAllMocks() })

describe('every start path goes through the check', () => {
  it('print again (Jobs, files, History, the ready and preview dialogs, the job tile)', async () => {
    const read = paused()
    const { print } = spies()
    const push = vi.fn()
    await method(OverviewMixin, 'printAgain').call({
      controlReady: true, busy: false, panelTarget: 'a', $store: store, $confirm: async () => true, filmChoice: undefined, $route: { path: '/x' }, $router: { push }
    }, 'a.gcode')
    expect(read).toHaveBeenCalled()
    expect(print).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
  })

  it('the command bar', async () => {
    const read = paused()
    const { print } = spies()
    const go = vi.fn()
    await method(CommandBar, 'printJob').call({ $store: store, $confirm: async () => true, printerBusy: false, runPaletteCommand: () => true, paletteTarget: () => 't', go }, 'a.gcode', 't')
    expect(read).toHaveBeenCalled()
    expect(print).not.toHaveBeenCalled()
    expect(go).not.toHaveBeenCalled()
  })

  it('the spool dialog', async () => {
    const read = paused()
    const { print } = spies()
    vi.spyOn(SocketActions, 'serverSpoolmanPostSpoolId').mockResolvedValue(undefined)
    await method(SpoolSelectionDialog, 'handleSelectSpool').call({ $store: store, $tc: (k: string) => k, $confirm: async () => true, availableSpools: [], filename: 'a.gcode', $router: { currentRoute: { path: '/x' }, push: vi.fn() } })
    expect(read).toHaveBeenCalled()
    expect(print).not.toHaveBeenCalled()
  })

  it('the queue, from Jobs', async () => {
    const read = paused()
    const { queue, said } = spies()
    await method(Jobs, 'startQueue').call({ $store: store, controlReady: true })
    expect(checks(read)).toHaveLength(1)
    expect(queue).not.toHaveBeenCalled()
    expect(said).toHaveBeenCalledWith(PAUSED_MESSAGE, expect.anything())
  })

  it('the printer screen in Control, for a print and for the queue; its resume and stop are not checked', async () => {
    const read = paused()
    const emit = vi.fn(async () => 'ok')
    const say = vi.fn()
    method(M1Screen, 'connect').call({ $refs: { frame: {} }, $store: store, $socket: { emit }, rpcRefusal: () => '', say, awaitHello: () => {} })
    await expect(bridge.host.rpc('printer.print.start', { filename: 'a.gcode' })).rejects.toThrow(PAUSED_MESSAGE)
    await expect(bridge.host.rpc('server.job_queue.start')).rejects.toThrow(PAUSED_MESSAGE)
    expect(emit).not.toHaveBeenCalled()
    expect(say).toHaveBeenCalledWith(PAUSED_MESSAGE)
    read.mockClear()
    await bridge.host.rpc('printer.print.resume')
    await bridge.host.rpc('printer.print.cancel')
    await bridge.host.rpc('printer.print.pause')
    expect(emit).toHaveBeenCalledTimes(3)
    expect(read).not.toHaveBeenCalled()
  })

  it('a file on a USB stick', async () => {
    const read = paused()
    const post = vi.spyOn(httpClientActions, 'post')
    const say = vi.fn()
    await method(UsbBrowser, 'print').call({ printAsk: { rel: 'a.gcode', name: 'a.gcode' }, stick: { name: 'S' }, $store: store, say })
    expect(read).toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
    expect(say).toHaveBeenCalledWith(PAUSED_MESSAGE, true)
  })

  it('closes the command palette and the spool dialog before the printer is read', async () => {
    const open: boolean[] = []
    const bar = { open: true, $store: store, $confirm: async () => true, printerBusy: false, runPaletteCommand: () => true, paletteTarget: () => 't', go: vi.fn() }
    const spool = { open: true, $store: store, $tc: (k: string) => k, $confirm: async () => true, availableSpools: [], filename: 'a.gcode' }
    spies()
    vi.spyOn(SocketActions, 'serverSpoolmanPostSpoolId').mockResolvedValue(undefined)
    let ctx: { open: boolean } = bar
    vi.spyOn(httpClientActions, 'get').mockImplementation((async (url: string) => { if (url.startsWith('/printer/')) open.push(ctx.open); return fresh('paused') }) as never)
    await method(CommandBar, 'printJob').call(bar, 'a.gcode', 't')
    ctx = spool
    await method(SpoolSelectionDialog, 'handleSelectSpool').call(spool)
    expect(open).toEqual([false, false])
  })

  it('closes the History details before the start', async () => {
    const ctx = { detailId: 'job', printAgain: vi.fn(async () => {}) as any }
    ctx.printAgain.mockImplementation(async () => { expect(ctx.detailId).toBeNull() })
    await method(History, 'printFromDetail').call(ctx, 'a.gcode')
    expect(ctx.printAgain).toHaveBeenCalledWith('a.gcode')
  })

  it('closes the Print on… window at the press, and shows a refusal as a notice', async () => {
    paused()
    const { said } = spies()
    const emitted: string[] = []
    await method(PrintOnMixin, 'send').call({ item: {}, sending: false, $emit: (e: string) => emitted.push(e), $store: store, $router: {}, modelOf: () => null, shared: null }, { fit: { kind: 'ready', setup: {} }, id: 'x' }, 'print')
    expect(emitted).toEqual(['close'])
    expect(said).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ type: 'error' }))
  })

  it('says the same words when print again is refused on what the screen shows', async () => {
    const { said } = spies()
    await method(OverviewMixin, 'printAgain').call({ controlReady: true, busy: true, printerPrinting: true, printerPaused: false }, 'a.gcode')
    expect(said).toHaveBeenCalledWith('A print is running. Nothing was started.', expect.anything())
  })

  it('a USB print starts nothing once the printer has changed during the read', async () => {
    const post = vi.spyOn(httpClientActions, 'post')
    const moving = { ...store, state: { ...store.state, config: { apiUrl: 'http://hazel.local' } } }
    vi.spyOn(httpClientActions, 'get').mockImplementation((async () => { moving.state.config.apiUrl = 'http://oak.local'; return fresh() }) as never)
    await method(UsbBrowser, 'print').call({ printAsk: { rel: 'a.gcode', name: 'a.gcode' }, stick: { name: 'S' }, $store: moving, say: vi.fn() })
    expect(post).not.toHaveBeenCalled()
  })

  it('a file on a USB stick is held by a queue that starts by itself (KAN-13890)', async () => {
    vi.spyOn(httpClientActions, 'get').mockImplementation((async (url: string) => url.startsWith('/server/job_queue/')
      ? { status: 200, data: { result: { queue_state: 'ready', queued_jobs: [{ job_id: '1' }] } } }
      : fresh()) as never)
    const post = vi.spyOn(httpClientActions, 'post')
    const say = vi.fn()
    await method(UsbBrowser, 'print').call({ printAsk: { rel: 'a.gcode', name: 'a.gcode' }, stick: { name: 'S' }, $store: store, say })
    expect(post).not.toHaveBeenCalled()
    expect(say).toHaveBeenCalledWith(expect.stringContaining('queue starts prints by itself'), true)
  })

  it('a printer added directly (Moonraker), both Print and upload-and-print', async () => {
    const calls: string[] = []
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`)
      const body = url.includes('/objects/query') ? fresh('paused').data : { item: { path: 'a.gcode' } }
      return new Response(JSON.stringify(body), { status: 200 })
    })
    const adapter = new MoonrakerAdapter({ host: '192.168.1.20' } as never, null, { fetch, WebSocket: {} as never })
    await expect(adapter.printFile('a.gcode')).rejects.toThrow(PAUSED_MESSAGE)
    await expect(adapter.upload(new File(['G28'], 'a.gcode'), 'a.gcode', true)).rejects.toThrow(PAUSED_MESSAGE)
    expect(calls).not.toContain('POST /printer/print/start')
    const form = fetch.mock.calls.find(([url]) => url.includes('/files/upload'))![1]!.body as FormData
    expect(form.get('print')).toBeNull()
  })
})
