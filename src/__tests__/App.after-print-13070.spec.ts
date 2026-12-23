import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App.vue'
import { EventBus } from '@/eventBus'
import { afterPrint, queueAfterPrint } from '@/services/updates/after-print'
import { openConnectionKey } from '@/services/updates/watched-printer'
import { updateWatch } from '@/services/updates/watch'

const A = 'http://192.0.2.10'
const B = 'http://192.0.2.20'
const { methods } = (App as any).options
const flush = () => new Promise(resolve => setTimeout(resolve))

/** The page on printer A with its queued install, and a question that is answered by the test. */
function page () {
  const ctx: any = {
    $store: { state: { config: { apiUrl: A } } },
    printerState: 'ready',
    printJob: 'complete',
    printJobFile: 'part.gcode',
    idleState: 'Ready',
    heatersOn: false,
    unseenTimer: null,
    heatersHot: false,
    socketConnected: true,
    klippyConnected: true,
    printerFrame: true,
    wasConnected: true,
    asking: false,
    closeAsk: null,
    displayName: 'Walnut',
    afterPrintRunner: { run: vi.fn().mockResolvedValue(undefined), stop: vi.fn() },
    get openConnection () { return openConnectionKey(this.$store.state.config.apiUrl) }
  }
  ctx.$confirm = vi.fn((_: string, options: any) => new Promise<boolean>(resolve => {
    ctx.answer = resolve
    options.dismiss(() => resolve(false))
  }))
  ctx.watchedConnection = ctx.openConnection
  ctx.watchedIsOpen = methods.watchedIsOpen
  ctx.askAfterPrint = methods.askAfterPrint
  return ctx
}

beforeEach(() => {
  localStorage.clear()
  Object.assign(updateWatch, { printer: 'walnut-0001', answered: true, status: { update_available: true, current_version: '1', target_version: '2' } })
  queueAfterPrint('walnut-0001', { from: '1', to: '2', file: 'part.gcode', at: Date.now() })
})

describe('KAN-13070 queued install', () => {
  it('another printer dropping does not mark this one\'s install as lost', () => {
    const remembered = { jobId: 'j', phase: 'installing', from: '1', to: '2', progress: null, seenAt: Date.now(), lostAt: null }
    updateWatch.remembered = { ...remembered } as any
    const app = page()
    app.$store.state.config.apiUrl = B
    methods.onSocketConnected.call(app, false)
    expect(updateWatch.remembered?.lostAt).toBeNull()
    app.$store.state.config.apiUrl = A
    methods.onSocketConnected.call(app, false)
    expect(updateWatch.remembered?.lostAt).not.toBeNull()
    updateWatch.remembered = null
  })

  it('asks when the printer can\'t be seen, and sends only on a yes', async () => {
    const app = page()
    app.klippyConnected = false
    vi.useFakeTimers()
    methods.onAfterPrint.call(app)
    // Not at once: at page load the printer's state has not arrived yet.
    expect(app.$confirm).not.toHaveBeenCalled()
    vi.advanceTimersByTime(5000)
    vi.useRealTimers()
    expect(app.$confirm.mock.calls[0][0]).toContain("I can't see whether the printer is busy. Is it idle and cold?")
    expect(app.afterPrintRunner.run).not.toHaveBeenCalled()
    app.answer(true)
    await flush()
    expect(app.afterPrintRunner.run).toHaveBeenCalledTimes(1)
  })

  it('says that a no removes it from the queue, and does', async () => {
    const app = page()
    app.printJob = 'cancelled'
    methods.onAfterPrint.call(app)
    expect(app.$confirm.mock.calls[0][0]).toContain('removes it from the queue')
    app.answer(false)
    await flush()
    expect(afterPrint.queued).toBeNull()
    expect(app.afterPrintRunner.run).not.toHaveBeenCalled()
  })

  it('says so when a heater came on before Install was pressed', async () => {
    const said = vi.spyOn(EventBus.bus, '$emit')
    const app = page()
    app.printJob = 'standby'
    methods.onAfterPrint.call(app)
    app.heatersHot = true
    app.answer(true)
    await flush()
    expect(app.afterPrintRunner.run).not.toHaveBeenCalled()
    expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: "The printer started heating, so the update wasn't installed." }))
    expect(afterPrint.queued).not.toBeNull()
  })

  it('closes the question when a print starts, keeps the install, and asks again after it', async () => {
    const said = vi.spyOn(EventBus.bus, '$emit')
    const app = page()
    app.printJob = 'standby'
    methods.onAfterPrint.call(app)
    app.printerState = app.printJob = 'printing'
    methods.onAfterPrint.call(app)
    await flush()
    expect(app.afterPrintRunner.run).not.toHaveBeenCalled()
    expect(afterPrint.queued).toMatchObject({ ask: true })
    expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ type: 'warning' }))
    app.printerState = 'ready'
    app.printJob = 'complete'
    methods.onAfterPrint.call(app)
    expect(app.$confirm).toHaveBeenCalledTimes(2)
  })

  it('asks when the connection dropped during the print and came back after its end', async () => {
    const app = page()
    app.printerState = app.printJob = 'printing'
    methods.onAfterPrint.call(app)
    methods.onSocketConnected.call(app, false)
    app.printerState = 'ready'
    app.printJob = 'complete'
    methods.onAfterPrint.call(app)
    await flush()
    expect(app.$confirm).toHaveBeenCalledTimes(1)
    expect(app.afterPrintRunner.run).not.toHaveBeenCalled()
  })

  it('leaves no timer behind when the page goes', () => {
    vi.useFakeTimers()
    const app = page()
    app.klippyConnected = false
    methods.onAfterPrint.call(app)
    const hooks = ([] as Array<() => void>).concat((App as any).options.beforeDestroy)
    hooks[hooks.length - 1].call(app)
    vi.advanceTimersByTime(10_000)
    vi.useRealTimers()
    expect(app.$confirm).not.toHaveBeenCalled()
  })
})
