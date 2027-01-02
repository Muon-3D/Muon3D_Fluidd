import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '@/App.vue'
import { EventBus } from '@/eventBus'
import { afterPrint, queueAfterPrint } from '@/services/updates/after-print'
import { createAfterPrintRunner } from '@/services/updates/after-print-run'
import { dismissStop, sendStop, stopNotSent, useStopRoutes, type StopRoutes } from '@/services/control/emergency-stop'
import { noteStopPressed, onStopPressed } from '@/services/print-start/interrupt'
import { noteKlipperShutdown } from '@/services/control/emergency-stop'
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
    expect(app.$confirm.mock.calls[0][0]).toContain("Muon3D Print can't read its temperature right now. The printer may still be hot. Restart anyway?")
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

  it('a yes to a question that was open while Klipper stopped installs nothing, also once it is back and cool', async () => {
    const said = vi.spyOn(EventBus.bus, '$emit')
    const app = page()
    app.printJob = 'standby'
    methods.onAfterPrint.call(app)
    noteKlipperShutdown()
    app.answer(true)
    await flush()
    expect(app.afterPrintRunner.run).not.toHaveBeenCalled()
    expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: "Walnut has stopped, so the update wasn't installed." }))
    expect(afterPrint.queued).toMatchObject({ ask: true })
  })

  it('an install waiting for a hot printer only asks after Klipper stopped and was restarted', () => {
    const app = page()
    app.heatersHot = true
    methods.onAfterPrint.call(app)
    noteKlipperShutdown()
    // Restarted: the print's end is gone from the printer's state, and it is cool.
    app.printerState = 'ready'
    app.printJob = 'standby'
    app.heatersHot = false
    methods.onAfterPrint.call(app)
    expect(app.afterPrintRunner.run).not.toHaveBeenCalled()
    expect(app.$confirm).toHaveBeenCalledTimes(1)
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

describe('KAN-13070 not known is never cold', () => {
  const { computed } = (App as any).options
  /** The page with the printer's own state, the real heat check, and the heaters as the store's getter would give them. */
  function reading (printer: Record<string, unknown>, heaters: unknown[]) {
    const app = page()
    app.$store.state.printer = { printer }
    app.$store.getters = { 'printer/getHeaters': heaters }
    for (const name of ['heatersHot', 'heatUnknown']) Object.defineProperty(app, name, { get: () => computed[name]?.get.call(app) })
    return app
  }
  const list = { available_heaters: ['extruder'] }

  it('installs when every heater is known to be off and cool', () => {
    const app = reading({ heaters: list, extruder: { temperature: 24, target: 0 } }, [{ temperature: 24, target: 0 }])
    methods.onAfterPrint.call(app)
    expect(app.afterPrintRunner.run).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['no list of heaters', {}, []],
    ['a heater without a state', { heaters: list, extruder: {} }, []],
    ['a temperature that is not a number', { heaters: list, extruder: { temperature: null, target: 0 } }, [{ temperature: null, target: 0 }]]
  ])('waits, and sends nothing, with %s', (_, printer, heaters) => {
    const app = reading(printer, heaters)
    methods.onAfterPrint.call(app)
    expect(app.afterPrintRunner.run).not.toHaveBeenCalled()
    expect(app.$confirm).not.toHaveBeenCalled()
    expect(afterPrint.queued).not.toBeNull()
  })
})

describe('KAN-13070 what ends a queued install', () => {
  /** An install that waits for the knob on a page that listens for the stop, then `press`; then somebody presses the knob. */
  async function afterPress (press: () => unknown) {
    vi.useFakeTimers()
    let knob = false
    const post = vi.fn(async () => knob ? { status: 200, data: { state: 'installing' } } : { status: 202, data: { consent_required: true, challenge_id: 'c1' } })
    const started = vi.fn()
    const runner = createAfterPrintRunner({ post, status: async () => null, fallback: vi.fn(), started, notify: vi.fn() })
    await runner.run({ from: '1', to: '2', file: null, at: Date.now() })
    const app: any = { afterPrintRunner: runner }
    methods.endInstallOnStop.call(app)
    await press()
    knob = true
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
    app.stopPressOff()
    dismissStop()
    useStopRoutes(null)
    vi.useRealTimers()
    return { post, started }
  }

  it('a stop that fails at once ends it: the knob installs nothing', async () => {
    useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined, ways: () => [] } as unknown as StopRoutes)
    const { post, started } = await afterPress(async () => {
      const outcome = sendStop({ id: null, apiUrl: '', name: 'Walnut', store: null })
      await vi.advanceTimersByTimeAsync(10_000)
      expect(await outcome).toBe('failed')
    })
    expect(post).toHaveBeenCalledTimes(1)
    expect(started).not.toHaveBeenCalled()
  })

  it('a stop with no printer to go to ends it', async () => {
    const { post, started } = await afterPress(() => sendStop(null))
    expect(post).toHaveBeenCalledTimes(1)
    expect(started).not.toHaveBeenCalled()
  })

  it('a stop that could not be sent ends it: the knob installs nothing', async () => {
    const { post, started } = await afterPress(() => stopNotSent('Walnut'))
    expect(post).toHaveBeenCalledTimes(1)
    expect(started).not.toHaveBeenCalled()
  })

  it('ending it waits for nothing and can throw nothing into the press', async () => {
    const order: string[] = []
    const off = onStopPressed(() => { order.push('ended') })
    noteStopPressed()
    order.push('press went on')
    await Promise.resolve()
    off()
    expect(order).toEqual(['press went on', 'ended'])
  })

  it('another tab that has sent it: this one sends nothing', () => {
    expect(afterPrint.queued).not.toBeNull()
    window.dispatchEvent(new StorageEvent('storage', { key: 'muon3d.update.after.walnut-0001', newValue: null }))
    expect(afterPrint.queued).toBeNull()
  })
})

describe('KAN-13070 the question, once another tab has installed', () => {
  it('is closed, says why, and sends nothing', async () => {
    const said = vi.spyOn(EventBus.bus, '$emit')
    const app = page()
    app.printJob = 'standby'
    methods.onAfterPrint.call(app)
    window.dispatchEvent(new StorageEvent('storage', { key: 'muon3d.update.after.walnut-0001', newValue: null }))
    const { computed, watch } = (App as any).options
    expect(computed.takenElsewhere.get.call(app)).toBeGreaterThan(0)
    expect(watch.takenElsewhere).toBeDefined()
    methods.onTakenElsewhere.call(app)
    await flush()
    expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: 'This update was dealt with in another tab, so nothing was sent from here.' }))
    expect(app.afterPrintRunner.run).not.toHaveBeenCalled()
  })
})
