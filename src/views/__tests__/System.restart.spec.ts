import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import VueRouter from 'vue-router'
import System from '@/views/System.vue'
import { EventBus } from '@/eventBus'
import { askOnSystemPage, ANOTHER_PRINTER, ASKED_TOO_LATE, ANSWER_TOO_LATE, BUSY_COOLING_WARNING, BUSY_WARNING, clearHostOff, hotRestartLine, hostPower, printerAwaited, printStopWarning, UNKNOWN_PRINT_WARNING, UNSENT_SAID_MS } from '@/services/system/restart'
import { SocketActions } from '@/api/socketActions'
import { activeSlug } from '@/services/printer-pages'
import { dismissStop, sendStop, stopNotSent, useStopRoutes, type StopRoutes } from '@/services/control/emergency-stop'
import { stopWatching, updateWatch, watchUpdates } from '@/services/updates/watch'
import { NOT_STARTED_AFTER_S, PROOF_WITHIN_MS, RESTART_WORDS } from '@/services/system/printer-restart'
import { actions as socketNotices } from '@/store/socket/actions'
import { actions as serverActions } from '@/store/server/actions'
import { getters as printerGetters } from '@/store/printer/getters'

// Restart and Shut down on the System page (KAN-13065): the printer that was asked about, and never "done" without an answer.
const { methods } = (System as unknown as { options: { methods: Record<string, (...args: any[]) => any> } }).options

vi.mock('@/services/printer-pages', async original => {
  const open = { slug: 'walnut' as string | null }
  return {
    ...await original<Record<string, unknown>>(),
    activeSlug: () => open.slug,
    isActiveSlug: (slug: string) => slug === open.slug,
    open
  }
})
const { open } = await import('@/services/printer-pages') as unknown as { open: { slug: string | null } }
// What the notices and a fresh state ask the printer afterwards is not under test here.
vi.mock('@/api/socketActions', () => {
  const calls: Record<string, unknown> = {}
  return { SocketActions: new Proxy({}, { get: (_, name: string) => (calls[name] ??= vi.fn()) }) }
})

type Answer = { status: number, data: unknown } | Error
const YES: Answer = { status: 202, data: { restarting: true } }
const no = (code: string, message: string): Answer => ({ status: 409, data: { error: { data: {} }, reason: code, message } })

function page (options: { answer?: Answer | Answer[], uptime?: () => number | null, checksItself?: boolean } = {}) {
  const answers = ([] as Answer[]).concat(options.answer ?? YES)
  const ctx: any = {
    ...methods,
    movedAt: -Infinity,
    timers: {},
    runs: {},
    target: 'walnut over http',
    way: 'walnut over http',
    get openSlug () { return activeSlug() },
    shownFor: 'walnut',
    printerName: 'Walnut',
    get questionName () { return this.printerName },
    socketConnected: true,
    checksItself: options.checksItself ?? true,
    hostWay: options.checksItself === false ? 'tell' : 'ask',
    viaLink: false,
    ownerHere: true,
    hotendTemp: 24,
    klippyReady: true,
    printUnknown: false,
    printerPrinting: false,
    printerPaused: false,
    addConsoleEntry: vi.fn(),
    shutdownAskedAt: 0,
    lastLookAt: 0,
    leaveAsking: false,
    leaveChosenAt: 0,
    leftFrom: null,
    isMobileUserAgent: true,
    sentTo: null,
    refusal: () => null,
    hostReboot: vi.fn(),
    hostShutdown: vi.fn(),
    sendGcode: vi.fn(),
    $set: Vue.set,
    $delete: Vue.delete,
    $store: { getters: {} },
    $confirm: vi.fn(async () => true),
    $httpClient: {
      post: vi.fn(async () => {
        const answer = answers.length > 1 ? answers.shift()! : answers[0]
        if (answer instanceof Error) throw answer
        return answer
      }),
      get: vi.fn(async () => {
        const uptime = options.uptime?.()
        if (uptime === null || uptime === undefined) throw new Error('Network Error')
        return { status: 200, data: { result: { system_uptime: uptime } } }
      })
    }
  }
  for (const name of Object.keys(methods)) if (ctx[name] === methods[name]) ctx[name] = methods[name].bind(ctx)
  // The question stands in the page; here `$confirm` answers it. The KAN-15200 tests use the real one.
  ctx.inlineQuestion = (text: string, asked: unknown) => ctx.$confirm(text, asked)
  // The printer answers when it is asked right before something goes out. The tests about that line say otherwise.
  ctx.lineAnswers = vi.fn(async () => true)
  return ctx
}

/** Another printer is opened: its address first, then the page is told. */
const openBoxwood = (ctx: any) => {
  ctx.target = 'boxwood over http'
  open.slug = 'boxwood'
  ctx.onOpenPrinter('boxwood')
}

const AT = 'http://192.168.1.20'
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

// `performance` as well: a press is timed by the clock it is stamped with.
const CLOCKS = ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] as const
beforeEach(() => { vi.mocked(SocketActions.printerPrintCancel).mockClear(); open.slug = 'walnut'; vi.useFakeTimers({ toFake: [...CLOCKS], now: new Date('2026-12-23T18:00:00Z') }) })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); clearHostOff(); hostPower.unsent = null })

describe('the printer that was asked about', () => {
  it.each(['restartPrinter', 'shutDown'])('%s sends nothing when another printer was opened under the question', async method => {
    for (const checksItself of [true, false]) {
      const said = vi.spyOn(EventBus.bus, '$emit')
      const ctx = page({ checksItself })
      ctx.$confirm = vi.fn(async () => { ctx.target = 'boxwood over http'; return true })
      await ctx[method]()
      expect(ctx.$httpClient.post).not.toHaveBeenCalled()
      expect(ctx.hostReboot).not.toHaveBeenCalled()
      expect(ctx.hostShutdown).not.toHaveBeenCalled()
      expect(ctx.runs).toEqual({})
      expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: RESTART_WORDS.notSent('Walnut', 'Walnut') }))
      said.mockRestore()
    }
  })

  it.each(['restartPrinter', 'shutDown'])('%s shows nothing of the answer on the printer opened meanwhile', async method => {
    const ctx = page()
    ctx.$httpClient.post = vi.fn(async () => { openBoxwood(ctx); return YES })
    await ctx[method]()
    expect(ctx.runs).toEqual({})
    expect(ctx.timers).toEqual({})
    expect(hostPower.offAt).toBeNull()
  })

  it('a shut down that waits for the hot end ends when another printer is opened', async () => {
    const ctx = page()
    ctx.hotendTemp = 200
    await ctx.shutDown()
    expect(ctx.runs.shutdown.phase).toBe('cooling')
    openBoxwood(ctx)
    ctx.hotendTemp = 24
    await wait(60_000)
    expect(ctx.$httpClient.post).not.toHaveBeenCalled()
    expect(ctx.runs).toEqual({})
  })

  it('the same wait ends when its connection changes, before the page has noticed which printer is open', async () => {
    const ctx = page()
    ctx.hotendTemp = 200
    await ctx.shutDown()
    ctx.target = 'boxwood over http'
    ctx.hotendTemp = 24
    await wait(60_000)
    expect(ctx.$httpClient.post).not.toHaveBeenCalled()
    expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', title: 'Not switched off' })
  })

  it('a restart is followed while the printer is out of reach and when it comes back by another way', async () => {
    const ctx = page({ uptime: () => 20 })
    await ctx.restartPrinter()
    ctx.socketConnected = false
    open.slug = null
    ctx.onOpenPrinter(null)
    await wait(60_000)
    open.slug = 'walnut'
    ctx.target = 'walnut over Bluetooth'
    ctx.onOpenPrinter('walnut')
    expect(ctx.runs.computer).toMatchObject({ phase: 'running', title: 'Restarting' })
    ctx.socketConnected = true
    await wait(1000)
    expect(ctx.runs.computer).toMatchObject({ phase: 'back', title: 'Back' })
  })
})

describe('the wait for a hot hot end stays with its printer', () => {
  async function cooling () {
    const ctx = page()
    ctx.hotendTemp = 200
    await ctx.shutDown()
    expect(ctx.runs.shutdown.phase).toBe('cooling')
    return ctx
  }

  it('names both printers when another one is opened', async () => {
    const said = vi.spyOn(EventBus.bus, '$emit')
    const ctx = await cooling()
    ctx.printerName = 'Maple'
    openBoxwood(ctx)
    expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: 'You switched to Maple, so nothing was sent to Walnut.' }))
  })

  it('ends with a sentence, and sends nothing, when the printer can\'t be reached', async () => {
    const ctx = await cooling()
    ctx.socketConnected = false
    // Its temperature is gone with it, which must not read as cool.
    ctx.hotendTemp = null
    await wait(60_000)
    expect(ctx.$httpClient.post).not.toHaveBeenCalled()
    expect(ctx.runs.shutdown.line).toBe(RESTART_WORDS.unreachable('Walnut'))
  })

  describe('KAN-14142: when the page is put together afresh after that', () => {
    const lost = async () => {
      const ctx = await cooling()
      ctx.socketConnected = false
      await wait(2000)
      expect(ctx.runs.shutdown.title).toBe(RESTART_WORDS.notOff)
    }
    /** The System page of the printer that is open, as if just made. */
    const fresh = () => {
      const ctx = page()
      ctx.shownFor = null
      ctx.onOpenPrinter(open.slug)
      return ctx
    }

    it('it still says that the printer was not switched off, and sends nothing', async () => {
      await lost()
      const ctx = fresh()
      expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', title: RESTART_WORDS.notOff, line: RESTART_WORDS.unreachable('Walnut') })
      await wait(60_000)
      expect(ctx.$httpClient.post).not.toHaveBeenCalled()
      expect(ctx.timers).toEqual({})
    })

    it('it says so too when the page went before it had seen the loss', async () => {
      const ctx = await cooling()
      ctx.target = 'walnut over Bluetooth'
      ctx.sayWaitLost()
      expect(fresh().runs.shutdown).toMatchObject({ phase: 'failed', title: RESTART_WORDS.notOff })
    })

    it('another printer\'s page does not, nor one that is opened much later', async () => {
      await lost()
      open.slug = 'boxwood'
      expect(fresh().runs).toEqual({})
      open.slug = 'walnut'
      await wait(UNSENT_SAID_MS)
      expect(fresh().runs).toEqual({})
    })

    it('it is over once a shut down is asked for again', async () => {
      await lost()
      const again = fresh()
      await again.shutDown()
      expect(again.$httpClient.post).toHaveBeenCalledTimes(1)
      expect(hostPower.unsent).toBeNull()
    })
  })

  it('"Shut down now" goes to no other printer', async () => {
    const ctx = await cooling()
    ctx.target = 'boxwood over http'
    await ctx.shutdownNow()
    expect(ctx.$httpClient.post).not.toHaveBeenCalled()
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    expect(ctx.runs.shutdown.line).toBe(RESTART_WORDS.wayChanged('Walnut'))
  })
})

describe('leaving the page while it waits to shut down', () => {
  const route = (name: string, hash = '') => ({ name, hash, params: { printer: 'walnut' } })
  const cooling = async (checksItself = false) => {
    const ctx = page({ checksItself })
    ctx.hotendTemp = 200
    await ctx.shutDown()
    ctx.$confirm = vi.fn(async () => false)
    return ctx
  }
  const unload = () => ({ preventDefault: vi.fn(), returnValue: '' })

  it.each([true, false])('asks, naming the printer, and goes on waiting when the answer is no (checks itself: %s)', async checksItself => {
    const ctx = await cooling(checksItself)
    const next = vi.fn()
    await ctx.onLeave(route('Jobs'), route('System'), next)
    expect(ctx.$confirm).toHaveBeenCalledWith(RESTART_WORDS.leaveCancels('Walnut', RESTART_WORDS.heatersUnseen), expect.anything())
    expect(next).toHaveBeenCalledWith(false)
    ctx.hotendTemp = 49
    await wait(1_000)
    expect(checksItself ? ctx.$httpClient.post : ctx.hostShutdown).toHaveBeenCalledTimes(1)
  })

  /** The question, left open until `answer` is called. */
  const asking = (ctx: any) => {
    let answer: (yes: boolean) => void = () => {}
    ctx.$confirm = vi.fn(() => new Promise(resolve => { answer = resolve }))
    const next = vi.fn()
    const done = ctx.onLeave(route('Jobs'), route('System'), next)
    return { next, answer: async (yes: boolean) => { answer(yes); await done } }
  }

  it.each([true, false])('sends nothing while the question is open, though it has cooled (checks itself: %s)', async checksItself => {
    const ctx = await cooling(checksItself)
    const question = asking(ctx)
    ctx.hotendTemp = 24
    await wait(30_000)
    expect(ctx.$httpClient.post).not.toHaveBeenCalled()
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    await question.answer(false)
    await wait(1_000)
    expect(checksItself ? ctx.$httpClient.post : ctx.hostShutdown).toHaveBeenCalledTimes(1)
  })

  it('lets the page go on a yes, sends nothing and says nothing', async () => {
    const said = vi.spyOn(EventBus.bus, '$emit')
    const ctx = await cooling()
    const question = asking(ctx)
    ctx.hotendTemp = 24
    await wait(5_000)
    await question.answer(true)
    expect(question.next).toHaveBeenCalledWith()
    // The page goes.
    ctx.sayWaitLost()
    ctx.untrack('shutdown')
    await wait(5_000)
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    expect(said).not.toHaveBeenCalled()
  })

  it('keeps the wait when the navigation ends on this page after all', async () => {
    const ctx = await cooling()
    const question = asking(ctx)
    await question.answer(true)
    ctx.onNavigated(route('System'))
    ctx.hotendTemp = 24
    await wait(3_000)
    expect(ctx.hostShutdown).toHaveBeenCalledTimes(1)
  })

  it('says it was already sent when the printer took it under the question', async () => {
    const said = vi.spyOn(EventBus.bus, '$emit')
    const ctx = await cooling(true)
    let take: (answer: unknown) => void = () => {}
    ctx.$httpClient.post = vi.fn(() => new Promise(resolve => { take = resolve }))
    ctx.hotendTemp = 24
    await wait(1_000)
    const question = asking(ctx)
    take(YES)
    await wait(0)
    await question.answer(true)
    expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: RESTART_WORDS.alreadySent('Walnut') }))
    expect(question.next).toHaveBeenCalledWith()
  })

  it('says it was asked when the page goes with the request unanswered', async () => {
    const said = vi.spyOn(EventBus.bus, '$emit')
    const ctx = await cooling(true)
    ctx.$httpClient.post = vi.fn(() => new Promise(() => {}))
    ctx.hotendTemp = 24
    await wait(1_000)
    await asking(ctx).answer(true)
    ctx.sayWaitLost()
    expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: RESTART_WORDS.askedAlready('Walnut') }))
  })

  it('asks once: a second way out is not taken, and the wait stays', async () => {
    const ctx = await cooling()
    const question = asking(ctx)
    const second = vi.fn()
    await ctx.onLeave(route('History'), route('System'), second)
    expect(second).toHaveBeenCalledWith(false)
    expect(ctx.$confirm).toHaveBeenCalledTimes(1)
    await question.answer(false)
    expect(ctx.runs.shutdown.phase).toBe('cooling')
  })

  it.each([true, false])('ends unsent, and says so, after the page slept (checks itself: %s)', async checksItself => {
    const said = vi.spyOn(EventBus.bus, '$emit')
    const ctx = await cooling(checksItself)
    ctx.hotendTemp = 24
    vi.setSystemTime(Date.now() + 6_000)
    await wait(5_000)
    expect(ctx.$httpClient.post).not.toHaveBeenCalled()
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', line: RESTART_WORDS.slept('Walnut') })
    expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: RESTART_WORDS.slept('Walnut') }))
  })

  it('"Shut down now" just after a sleep sends nothing', async () => {
    const ctx = await cooling()
    vi.setSystemTime(Date.now() + 6_000)
    await ctx.shutdownNow()
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    expect(ctx.runs.shutdown.line).toBe(RESTART_WORDS.slept('Walnut'))
  })

  /** A real router whose other page takes 2 s to load, or fails to. */
  const router = (ctx: any, fails = false) => {
    const view = { render: (h: any) => h('div') }
    const made = new VueRouter({
      mode: 'abstract',
      routes: [
        { path: '/system', name: 'System', component: view },
        { path: '/jobs', name: 'Jobs', component: () => new Promise<typeof view>((resolve, reject) => setTimeout(() => fails ? reject(new Error('no page')) : resolve(view), 2_000)) }
      ]
    })
    made.push('/system')
    ctx.watchNavigation(made)
    ctx.$confirm = vi.fn(async () => true)
    return made
  }

  it('sends nothing while a slow page loads after "Leave", though it has cooled', async () => {
    const said = vi.spyOn(EventBus.bus, '$emit')
    const ctx = await cooling()
    const made = router(ctx)
    ctx.hotendTemp = 24
    const gone = made.push('/jobs')
    await wait(1_900)
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    await wait(200)
    await gone
    // The page goes.
    ctx.sayWaitLost()
    ctx.unwatchNavigation()
    ctx.untrack('shutdown')
    await wait(5_000)
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    expect(said).not.toHaveBeenCalled()
  })

  it('goes on waiting when the page fails to load', async () => {
    const ctx = await cooling()
    const made = router(ctx, true)
    ctx.hotendTemp = 24
    const gone = made.push('/jobs').catch(() => 'failed')
    await wait(2_000)
    expect(await gone).toBe('failed')
    await wait(1_000)
    expect(ctx.hostShutdown).toHaveBeenCalledTimes(1)
  })

  it('ends unsent when the page never goes and nothing says why', async () => {
    const ctx = await cooling()
    const question = asking(ctx)
    await question.answer(true)
    ctx.hotendTemp = 24
    await wait(40_000)
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', line: RESTART_WORDS.choseLeave('Walnut') })
  })

  it.each([
    ['the nozzle is still hot', [{ name: 'extruder', prettyName: 'Extruder', temperature: 90, target: 0 }], {}, 'Extruder 90° Cooling.'],
    ['the plate is still hot', [{ name: 'heater_bed', prettyName: 'Bed', temperature: 51, target: 0 }], {}, 'Bed 51° Cooling.'],
    ['all targets are 0 and cool', [{ name: 'extruder', temperature: 48, target: 0 }], {}, RESTART_WORDS.heatersOff],
    ['one reading is missing', [{ name: 'extruder', temperature: NaN, target: 0 }], {}, 'extruder — Unknown.'],
    ['one is set again', [{ name: 'extruder', prettyName: 'Extruder', temperature: 90, target: 210 }], {}, 'Extruder is still set to 210 °C.'],
    ['nothing can be read', [], { hotendTemp: null }, RESTART_WORDS.heatersUnseen]
  ])('words the question from a fresh read when %s', async (_, heaters, change, words) => {
    const ctx = await cooling()
    ctx.$store = { state: { printer: { printer: {} } }, getters: { 'printer/getHeaters': heaters } }
    Object.assign(ctx, change)
    await asking(ctx).answer(false)
    expect(ctx.$confirm).toHaveBeenCalledWith(RESTART_WORDS.leaveCancels('Walnut', words), expect.anything())
  })

  it('does not say "cancels" while a request is out', async () => {
    const ctx = await cooling(true)
    ctx.$httpClient.post = vi.fn(() => new Promise(() => {}))
    ctx.hotendTemp = 24
    await wait(1_000)
    await asking(ctx).answer(false)
    expect(ctx.$confirm).toHaveBeenCalledWith(RESTART_WORDS.leaveAsked('Walnut'), expect.anything())
  })

  it('says "in the background" on a computer', async () => {
    const ctx = await cooling()
    ctx.isMobileUserAgent = false
    vi.setSystemTime(Date.now() + 6_000)
    await wait(1_000)
    expect(ctx.runs.shutdown.line).toBe(RESTART_WORDS.backgrounded('Walnut'))
  })

  it('leaves no record of a wait the printer answered', async () => {
    const ctx = await cooling(true)
    ctx.hotendTemp = 24
    await wait(1_000)
    expect(ctx.$httpClient.post).toHaveBeenCalledTimes(1)
    expect(ctx.coolingFor).toBeNull()
  })

  it('says one thing when another printer takes the page', async () => {
    const said = vi.spyOn(EventBus.bus, '$emit')
    const ctx = await cooling()
    ctx.target = 'boxwood over http'
    ctx.sayWaitLost()
    expect(said.mock.calls.map(c => (c[1] as { text: string }).text)).toEqual([RESTART_WORDS.notSent('Walnut', 'Walnut')])
  })

  it('asks nothing when the page stays, or nothing waits', async () => {
    const ctx = await cooling()
    const next = vi.fn()
    await ctx.onLeave(route('System'), route('System'), next)
    ctx.hotendTemp = 24
    await wait(1_000)
    await ctx.onLeave(route('Jobs'), route('System'), next)
    expect(ctx.$confirm).not.toHaveBeenCalled()
    expect(next.mock.calls).toEqual([[], []])
  })

  it('warns on closing the tab, only while it waits', async () => {
    const ctx = await cooling()
    const event = unload()
    ctx.onBeforeUnload(event)
    expect(event.preventDefault).toHaveBeenCalled()
    expect(event.returnValue).toBe(RESTART_WORDS.keepOpen('Walnut'))
    ctx.hotendTemp = 24
    await wait(1_000)
    const after = unload()
    ctx.onBeforeUnload(after)
    expect(after.preventDefault).not.toHaveBeenCalled()
  })
})

describe('no answer is never a yes', () => {
  it.each([['restartPrinter', 'computer'], ['shutDown', 'shutdown']])('%s says so, and to look at the printer', async (method, row) => {
    const ctx = page({ answer: new Error('timeout') })
    await ctx[method]()
    expect(ctx.runs[row]).toMatchObject({ phase: 'failed', title: 'No answer' })
    expect(ctx.runs[row].line).toContain('Look at the printer')
    await wait(NOT_STARTED_AFTER_S * 2000)
    expect(ctx.runs[row].title).toBe('No answer')
    expect(hostPower.offAt).toBeNull()
    expect(ctx.$httpClient.post).toHaveBeenCalledTimes(1)
  })
})

describe('Restart', () => {
  it('asks once more nothing: a refusal is the printer\'s own sentence', async () => {
    const ctx = page({ answer: no('cooling', 'Still cooling, try again in a few minutes.') })
    await ctx.restartPrinter()
    expect(ctx.runs.computer).toMatchObject({ phase: 'failed', title: 'Not restarted', line: 'Still cooling, try again in a few minutes.' })
  })

  it('KAN-14142: is waited for until the printer is back, or until "Not back yet"', async () => {
    const waitedFor = (ctx: any) => printerAwaited(AT, ctx.socketConnected)
    for (const comesBack of [true, false]) {
      const ctx = page({ uptime: () => 20 })
      ctx.$store.state = { config: { apiUrl: AT } }
      await ctx.restartPrinter()
      await wait(3000)
      expect(waitedFor(ctx)).toBe(true)
      ctx.socketConnected = false
      await wait(200_000)
      expect(waitedFor(ctx)).toBe(true)
      if (comesBack) ctx.socketConnected = true
      else await wait(100_000)
      await wait(1000)
      expect(ctx.runs.computer.title).toBe(comesBack ? 'Back' : RESTART_WORDS.notBack)
      expect(waitedFor(ctx)).toBe(false)
      ctx.untrack('computer')
    }
  })

  it('is "Back" when the printer has started since', async () => {
    const ctx = page({ uptime: () => 20 })
    await ctx.restartPrinter()
    await wait(3000)
    ctx.socketConnected = false
    await wait(60_000)
    ctx.socketConnected = true
    await wait(1000)
    expect(ctx.runs.computer).toMatchObject({ phase: 'back', title: 'Back' })
    expect(ctx.timers).toEqual({})
  })

  it('is not "Back" when only the connection dropped, and says at the end that it did not restart', async () => {
    const ctx = page({ uptime: () => 86_400 })
    await ctx.restartPrinter()
    ctx.socketConnected = false
    await wait(5000)
    ctx.socketConnected = true
    await wait(5000)
    expect(ctx.runs.computer).toMatchObject({ phase: 'running', title: 'Restarting' })
    await wait(NOT_STARTED_AFTER_S * 1000)
    expect(ctx.runs.computer).toMatchObject({ phase: 'failed', title: "The printer didn't restart" })
  })

  it('says that it cannot tell when the printer does not say since when it runs', async () => {
    const ctx = page({ uptime: () => null })
    await ctx.restartPrinter()
    ctx.socketConnected = false
    await wait(60_000)
    ctx.socketConnected = true
    await wait(PROOF_WITHIN_MS / 2)
    expect(ctx.runs.computer.phase).toBe('running')
    await wait(PROOF_WITHIN_MS)
    expect(ctx.runs.computer).toMatchObject({ phase: 'failed', title: 'Connected again' })
  })
})

describe('Shut down', () => {
  it('shows that the printer is asked, then that it goes, and "Off" only once it is gone', async () => {
    let answer: (a: Answer) => void = () => {}
    const ctx = page()
    ctx.$httpClient.post = vi.fn(() => new Promise(resolve => { answer = resolve as typeof answer }))
    const asked = ctx.shutDown()
    await wait(0)
    expect(ctx.runs.shutdown).toMatchObject({ phase: 'running', title: 'Asking the printer…' })
    expect(hostPower.offAt).toBeNull()
    answer(YES)
    await asked
    expect(ctx.runs.shutdown).toMatchObject({ phase: 'running', title: 'Switching off' })
    ctx.socketConnected = false
    await wait(1000)
    expect(ctx.runs.shutdown).toBeUndefined()
    expect(hostPower.offAt).not.toBeNull()
  })

  it('that was called off at the last look says that the printer is still on', async () => {
    const ctx = page()
    await ctx.shutDown()
    await wait(NOT_STARTED_AFTER_S * 1000 + 1000)
    expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', title: 'Not switched off' })
    expect(hostPower.offAt).toBeNull()
    expect(ctx.timers).toEqual({})
  })

  it('waits for the heat sink as long as the printer says "cooling", and sends nothing after another no', async () => {
    const ctx = page({ answer: [no('cooling', 'Still cooling.'), no('printing', 'A print is running.')] })
    ctx.hotendTemp = 200
    await ctx.shutDown()
    ctx.hotendTemp = 24
    await wait(1000)
    expect(ctx.runs.shutdown.phase).toBe('cooling')
    await wait(25_000)
    expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', line: 'A print is running.' })
    await wait(120_000)
    expect(ctx.$httpClient.post).toHaveBeenCalledTimes(2)
  })

  it('an older printer is told as before', async () => {
    const ctx = page({ checksItself: false })
    await ctx.shutDown()
    expect(ctx.hostShutdown).toHaveBeenCalledTimes(1)
    expect(ctx.$httpClient.post).not.toHaveBeenCalled()
  })

  it('that an older printer gives no answer to is said to be sent, never off', async () => {
    const ctx = page({ checksItself: false })
    await ctx.shutDown()
    expect(ctx.runs.shutdown).toMatchObject({ title: 'Shut down sent', line: "Control can't confirm that Walnut is off. Look at the printer." })
    expect(hostPower.offAt).toBeNull()
  })
})

describe('a printer that is busy or warm', () => {
  const { computed } = (System as unknown as { options: { computed: Record<string, { get: () => boolean }> } }).options
  const printer = (state: string, idle: string, heaters: Array<{ temperature: number, target: number }> = [], klippyReady = true) => ({
    klippyReady,
    printerState: state,
    $store: { state: { printer: { printer: { print_stats: { state: 'standby' }, idle_timeout: { state: idle } } } }, getters: { 'printer/getHeaters': heaters } }
  })
  const real = (ctx: any) => { ctx.refusal = methods.refusal.bind(ctx); return ctx }

  it('counts a macro with no print as at work, and a heater that is set or warm as hot', () => {
    expect(computed.atWork.get.call(printer('cancelled', 'Printing'))).toBe(true)
    expect(computed.atWork.get.call(printer('ready', 'Ready'))).toBe(false)
    expect(computed.atWork.get.call(printer('ready', 'Printing', [], false))).toBe(false)
    expect(computed.hotNow.get.call(printer('ready', 'Ready', [{ temperature: 22, target: 60 }]))).toBe(true)
    expect(computed.hotNow.get.call(printer('ready', 'Ready', [{ temperature: 80, target: 0 }]))).toBe(true)
    expect(computed.hotNow.get.call(printer('ready', 'Ready', [{ temperature: 22, target: 0 }]))).toBe(false)
  })

  it('KAN-15200: asks before Restart and Shut down while at work or hot, and refuses neither', () => {
    const ctx = real(page())
    Object.assign(ctx, { atWork: true, hotNow: true })
    expect(ctx.refusal('computer')).toBeNull()
    expect(ctx.refusal('shutdown')).toBeNull()
  })

  it('a macro that starts under the question stops the request', async () => {
    for (const method of ['restartPrinter', 'shutDown']) {
      const said = vi.spyOn(EventBus.bus, '$emit')
      const ctx = real(page())
      ctx.$confirm = vi.fn(async () => { ctx.atWork = true; return true })
      await ctx[method]()
      expect(ctx.$httpClient.post).not.toHaveBeenCalled()
      expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: RESTART_WORDS.startedSomething }))
      said.mockRestore()
    }
  })

  it('a cooled printer that is running something is not switched off until it has finished', async () => {
    const ctx = real(page())
    ctx.hotendTemp = 200
    await ctx.shutDown()
    ctx.hotendTemp = 24
    ctx.atWork = true
    await wait(30_000)
    expect(ctx.$httpClient.post).not.toHaveBeenCalled()
    expect(ctx.runs.shutdown).toMatchObject({ phase: 'cooling', line: RESTART_WORDS.coolingBusyLine })
    ctx.atWork = false
    await wait(2_000)
    expect(ctx.$httpClient.post).toHaveBeenCalledTimes(1)
  })

  it('a Klipper restart asks with the printer\'s name while it is busy or heating', async () => {
    const ctx: any = page()
    ctx.atWork = true
    expect(await ctx.confirmKlipperRestart('Restart Klipper')).toBe(true)
    expect(ctx.$confirm).toHaveBeenCalledWith(RESTART_WORDS.busyKlipper, expect.objectContaining({ title: 'Restart Klipper on Walnut?' }))
    ctx.$confirm = vi.fn(async () => false)
    expect(await ctx.confirmKlipperRestart('Restart Klipper')).toBe(false)
  })

  it('the yes to stopping a print does not reach another print', async () => {
    const ctx: any = page()
    ctx.printerPrinting = true
    ctx.$store = { state: { printer: { printer: { print_stats: { filename: 'a.gcode' } } } }, getters: {} }
    ctx.$confirm = vi.fn(async () => { ctx.$store.state.printer.printer.print_stats = { filename: 'b.gcode' }; return true })
    expect(await ctx.confirmPrintStop('Restart Klipper')).toBe(false)
  })
})

describe('an update on a printer that does not check for one itself', () => {
  const { computed } = (System as unknown as { options: { computed: Record<string, { get: () => unknown }> } }).options
  const INSTALLING = { state: 'installing' }
  const TRIAL = { state: 'idle', requires_commit: true }
  const held = (hostWay: string) => computed.updateHeld.get.call({ hostWay, openSlug: 'walnut' })
  const know = (status: object, more: object = {}) => Object.assign(updateWatch, { printer: 'walnut', answered: true, problem: null, status, ...more })
  const older = () => {
    const ctx: any = page({ checksItself: false })
    ctx.refusal = methods.refusal.bind(ctx)
    Object.defineProperty(ctx, 'updateHeld', { get: () => held('tell') })
    ctx.track = vi.fn()
    return ctx
  }
  afterEach(() => { Object.assign(updateWatch, { printer: '', answered: false, problem: null, status: null }) })

  it.each([false, true])('refuses Restart while one installs (through muon-link: %s)', async viaLink => {
    know(INSTALLING)
    const ctx = older()
    ctx.viaLink = viaLink
    expect(ctx.refusal('computer')).toBe(RESTART_WORDS.updating)
    await ctx.restartPrinter()
    expect(ctx.hostReboot).not.toHaveBeenCalled()
  })

  it.each([false, true])('asks first while one is on trial (through muon-link: %s)', async viaLink => {
    know(TRIAL)
    const ctx = older()
    ctx.viaLink = viaLink
    expect(ctx.refusal('computer')).toBeNull()
    ctx.$confirm = vi.fn(async () => false)
    await ctx.restartPrinter()
    expect(ctx.$confirm).toHaveBeenCalledWith(RESTART_WORDS.onTrial('Walnut'), expect.objectContaining({ buttonTrueText: 'Restart', buttonFalseText: 'Not now' }))
    expect(ctx.hostReboot).not.toHaveBeenCalled()
    ctx.$confirm = vi.fn(async () => true)
    await ctx.restartPrinter()
    expect(ctx.hostReboot).toHaveBeenCalledTimes(1)
  })

  it('asks again when it goes on trial under the plain question', async () => {
    know({ state: 'idle' })
    const ctx = older()
    ctx.$confirm = vi.fn(async () => { know(TRIAL); return true })
    await ctx.restartPrinter()
    expect(ctx.$confirm).toHaveBeenCalledTimes(2)
    expect(ctx.hostReboot).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['nothing has answered', { answered: false }],
    ['the last read failed', { problem: { kind: 'no-answer' } }],
    ['it is about another printer', { printer: 'boxwood' }]
  ])('restarts as before when %s', async (_, more) => {
    for (const status of [INSTALLING, TRIAL]) {
      know(status, more)
      const ctx = older()
      expect(ctx.refusal('computer')).toBeNull()
      await ctx.restartPrinter()
      expect(ctx.$confirm).toHaveBeenCalledWith(RESTART_WORDS.confirm, expect.anything())
      expect(ctx.hostReboot).toHaveBeenCalledTimes(1)
    }
  })

  it('leaves a printer that checks for itself to do so', () => {
    know(INSTALLING)
    expect(held('tell')).toBe('installing')
    expect(held('ask')).toBeNull()
  })
})

describe('the heat is read again after the yes to Shut down', () => {
  const heater = (target: number) => ({ temperature: 24, target })

  it.each([true, false])('KAN-15200: heated under the question, which did not say so: nothing is sent, its heaters are left alone (checks itself: %s)', async checksItself => {
    const said = vi.spyOn(EventBus.bus, '$emit')
    const ctx = page({ checksItself })
    ctx.$confirm = vi.fn(async () => { ctx.hotendTemp = 200; return true })
    await ctx.shutDown()
    expect(ctx.runs.shutdown).toBeUndefined()
    expect(ctx.sendGcode).not.toHaveBeenCalled()
    expect(ctx.$httpClient.post).not.toHaveBeenCalled()
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: RESTART_WORDS.startedSomething }))
  })

  it('turns off a heater that is set on a still cold printer, and waits for that', async () => {
    const ctx = page({ checksItself: false })
    ctx.$store = { getters: { 'printer/getHeaters': [heater(210)] } }
    await ctx.shutDown()
    expect(ctx.sendGcode).toHaveBeenCalledWith('TURN_OFF_HEATERS')
    await wait(3_000)
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    expect(ctx.runs.shutdown).toMatchObject({ phase: 'cooling', line: RESTART_WORDS.coolingHeaterLine })
    ctx.$store.getters['printer/getHeaters'] = [heater(0)]
    await wait(1_000)
    expect(ctx.hostShutdown).toHaveBeenCalledTimes(1)
  })

  it('turns off a heater set during the cooling wait before an older printer is shut down', async () => {
    const ctx = page({ checksItself: false })
    ctx.hotendTemp = 200
    ctx.$store = { getters: { 'printer/getHeaters': [heater(0)] } }
    await ctx.shutDown()
    expect(ctx.sendGcode).not.toHaveBeenCalled()
    ctx.$store.getters['printer/getHeaters'] = [heater(210)]
    await ctx.shutdownNow()
    // Hot: asked about once more, after the question that began the wait.
    expect(ctx.$confirm).toHaveBeenCalledTimes(2)
    expect(ctx.$confirm.mock.calls[1][0]).toContain('The nozzle is still at 200 °C.')
    expect(ctx.sendGcode).toHaveBeenCalledWith('TURN_OFF_HEATERS')
    expect(ctx.sendGcode.mock.invocationCallOrder[0]).toBeLessThan(ctx.hostShutdown.mock.invocationCallOrder[0])
  })

  it.each([
    ['Klipper is not ready', { klippyReady: false }],
    ['there is no temperature', { hotendTemp: null }],
    ['the printer does not answer', { socketConnected: false }]
  ])('an older printer is sent nothing, and says so, when under the question %s', async (_, lost) => {
    const ctx = page({ checksItself: false })
    ctx.$confirm = vi.fn(async () => { Object.assign(ctx, lost); return true })
    await ctx.shutDown()
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', line: RESTART_WORDS.unreadable('Walnut') })
  })

  it.each([
    ['Klipper is not ready', { klippyReady: false }],
    ['there is no temperature', { hotendTemp: null }]
  ])('a printer that checks itself is asked when %s: its own answer counts', async (_, lost) => {
    const ctx = page()
    ctx.$confirm = vi.fn(async () => { Object.assign(ctx, lost); return true })
    await ctx.shutDown()
    expect(ctx.$httpClient.post).toHaveBeenCalledTimes(1)
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
  })

  it('a printer that does not answer is not asked', async () => {
    const ctx = page()
    ctx.$confirm = vi.fn(async () => { ctx.socketConnected = false; return true })
    await ctx.shutDown()
    expect(ctx.$httpClient.post).not.toHaveBeenCalled()
  })

  it('waits, naming the printer, when Klipper drops while it cools', async () => {
    const ctx = page({ checksItself: false })
    ctx.hotendTemp = 200
    await ctx.shutDown()
    Object.assign(ctx, { klippyReady: false, hotendTemp: null })
    await wait(5_000)
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    expect(ctx.runs.shutdown).toMatchObject({ phase: 'cooling', line: RESTART_WORDS.coolingUnreadable('Walnut') })
    await ctx.shutdownNow()
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
  })
})

describe('asking a printer to switch off while it cools', () => {
  it('sends no second request while the first is unanswered', async () => {
    const ctx = page()
    ctx.hotendTemp = 200
    await ctx.shutDown()
    ctx.$httpClient.post = vi.fn(() => new Promise(() => {}))
    ctx.hotendTemp = 24
    await wait(65_000)
    expect(ctx.$httpClient.post).toHaveBeenCalledTimes(1)
  })
})

describe('not known is never at rest', () => {
  const { computed } = (System as unknown as { options: { computed: Record<string, { get: () => unknown }> } }).options
  const list = { available_heaters: ['extruder'] }
  const known = { heaters: list, extruder: { temperature: 24, target: 0 } }
  const unknownNow = (printer: Record<string, unknown>, klippyReady = true) => {
    const ctx: any = { klippyReady, $store: { state: { printer: { printer: { print_stats: { state: 'standby' }, ...printer } } } } }
    Object.defineProperty(ctx, 'heatUnknown', { get: () => computed.heatUnknown.get.call(ctx) })
    return computed.unknownNow.get.call(ctx)
  }

  it.each([
    ['there is no list of heaters', {}, true],
    ['a heater has no state', { heaters: list, extruder: {} }, true],
    ['a temperature is not a number', { heaters: list, extruder: { temperature: null, target: 0 } }, true],
    ['the print state is missing', { ...known, print_stats: {} }, true],
    ['the readings are from before the connection dropped', { ...known, readingsStale: true }, true],
    ['Klipper is not ready', known, false]
  ])('not known when %s', (_, printer, ready) => {
    expect(unknownNow(printer, ready)).toBe(true)
  })

  it('known when temperature and state are', () => {
    expect(unknownNow(known)).toBe(false)
  })

  const question = (ctx: any) => ctx.$confirm.mock.calls[0][0] as string

  it('still warns about a cooling bed alongside a cool nozzle in the shutdown question', async () => {
    const ctx = page()
    const heaters = [{ name: 'extruder', temperature: 24, target: 0 }, { name: 'heater_bed', prettyName: 'Bed', temperature: 55, target: 0 }]
    ctx.$store = { state: { printer: { printer: {} } }, getters: { 'printer/getHeaters': heaters } }
    ctx.$confirm.mockResolvedValue(false)
    await ctx.shutDown()
    expect(question(ctx)).toContain('Bed 55° Cooling')
    expect(question(ctx)).not.toContain('safe to shut down')
  })

  it.each([
    [true, 24, '— Unknown · Old 24°'],
    [false, 49, '49° Cooling'],
    [false, NaN, '— Unknown']
  ] as const)('never calls retained or cooling heat safe in the shutdown question (%s, %s)', async (stalled, temperature, expected) => {
    const ctx = page()
    const heater = { name: 'extruder', temperature: 51, target: 0 }
    ctx.$store = { state: { printer: { printer: { extruder: heater } }, socket: { stalled } }, getters: { 'printer/getHeaters': [heater] } }
    ctx.heatWords()
    heater.temperature = ctx.hotendTemp = temperature
    ctx.$confirm.mockResolvedValue(false)
    await ctx.shutDown()
    expect(question(ctx)).toContain(expected)
    expect(question(ctx)).not.toContain('safe to shut down')
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    expect(ctx.$httpClient.post).not.toHaveBeenCalled()
  })

  it.each([['restartPrinter', 'Restart anyway?'], ['shutDown', 'Shut down anyway?']])('%s on an older printer asks the plain question, and the yes sends', async (method, anyway) => {
    const ctx = page({ checksItself: false })
    Object.assign(ctx, { unknownNow: true, klippyReady: false, heatUnknown: true })
    await ctx[method]()
    expect(question(ctx)).toContain(`${RESTART_WORDS.unseen} ${anyway}`)
    expect(method === 'shutDown' ? ctx.hostShutdown : ctx.hostReboot).toHaveBeenCalledTimes(1)
  })

  it.each(['restartPrinter', 'shutDown'])('KAN-15200: %s on a printer that checks itself says so too, then asks the printer', async method => {
    const ctx = page()
    Object.assign(ctx, { unknownNow: true, klippyReady: false, heatUnknown: true })
    await ctx[method]()
    expect(question(ctx)).toContain(RESTART_WORDS.unseen)
    expect(ctx.$httpClient.post).toHaveBeenCalledTimes(1)
  })

  it('neither row is refused for it', () => {
    const ctx = page()
    Object.assign(ctx, { unknownNow: true, wayRefusal: () => null, printAtStake: () => false, atWork: false, updateHeld: null, hotNow: false })
    for (const id of ['computer', 'shutdown']) expect(methods.refusal.call(ctx, id)).toBeNull()
  })
})

describe('a press on the stop ends what waits', () => {
  const press: Array<[string, () => Promise<unknown> | unknown]> = [
    ['that stops the printer', () => {
      useStopRoutes({ connected: () => ({ id: null }), pagePrinter: () => undefined, ways: () => [{ send: async () => 'stopped' }] } as unknown as StopRoutes)
      return sendStop({ id: 'walnut', apiUrl: '', name: 'Walnut', store: null })
    }],
    ['that fails at once', () => sendStop(null)],
    ['that cannot be sent', () => stopNotSent('Walnut')]
  ]

  it.each(press)('a shut down waiting for the hot end, by a press %s', async (_, stop) => {
    const ctx = page({ checksItself: false })
    methods.endWaitsOnStop.call(ctx)
    ctx.hotendTemp = 200
    await ctx.shutDown()
    stop()
    await wait(1_000)
    // Klipper is restarted later and reads cool: nothing goes off by itself.
    ctx.hotendTemp = 24
    await wait(60_000)
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', line: RESTART_WORDS.stopped('Walnut') })
    ctx.stopPressOff()
    dismissStop()
    useStopRoutes(null)
  })

  it.each(['restartPrinter', 'shutDown'])('%s: a yes given after a press sends nothing', async method => {
    const ctx = page({ checksItself: false })
    methods.endWaitsOnStop.call(ctx)
    ctx.$confirm = vi.fn(async () => { sendStop(null); await Promise.resolve(); return true })
    await ctx[method]()
    expect(ctx.hostReboot).not.toHaveBeenCalled()
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
    ctx.stopPressOff()
    dismissStop()
  })
})

/** The notice every page gets when Klipper shuts down, whoever or whatever stopped it. */
const hearsShutdown = () => (socketNotices as any).notifyKlippyShutdown()
/** The first state after a connection: what server.info says, and what the page held before it. */
const freshState = (held: string, says: string) => (serverActions as any).onServerInfo(
  { commit: vi.fn(), dispatch: vi.fn(), state: { klippy_retries: 1, info: { klippy_state: held } }, rootState: { config: { apiUrl: '' } } },
  { klippy_state: says, components: [] }
)

describe('Klipper stopping ends what waits, wherever the stop was pressed', () => {
  const heard: Array<[string, (ctx: any) => Promise<unknown>]> = [
    ['by the notice', async () => hearsShutdown()],
    ['with the notice missed, by the state after a lost connection', async ctx => {
      ctx.socketConnected = false
      ctx.socketConnected = true
      await freshState('ready', 'shutdown')
    }]
  ]

  describe.each(heard)('heard %s', (_, shutdown) => {
    it.each([true, false])('a shut down waiting for the hot end is not sent once Klipper is back and all is cool (checks itself: %s)', async checksItself => {
      const ctx = page({ checksItself })
      ctx.hotendTemp = 200
      await ctx.shutDown()
      ctx.klippyReady = false
      await shutdown(ctx)
      // Restarted: ready again, and everything reads cool.
      ctx.klippyReady = true
      ctx.hotendTemp = 24
      await wait(10 * 60_000)
      expect(ctx.$httpClient.post).not.toHaveBeenCalled()
      expect(ctx.hostShutdown).not.toHaveBeenCalled()
      expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', title: 'Not switched off', line: RESTART_WORDS.hasStoppedNotOff('Walnut') })
    })

    it.each([
      ['restartPrinter', 'hasStoppedNotRestarted'],
      ['shutDown', 'hasStoppedNotOff']
    ] as const)('%s: a yes to a question that was open then sends nothing', async (method, words) => {
      for (const checksItself of [true, false]) {
        const said = vi.spyOn(EventBus.bus, '$emit')
        const ctx = page({ checksItself })
        ctx.$confirm = vi.fn(async () => { await shutdown(ctx); return true })
        await ctx[method]()
        expect(ctx.$httpClient.post).not.toHaveBeenCalled()
        expect(ctx.hostReboot).not.toHaveBeenCalled()
        expect(ctx.hostShutdown).not.toHaveBeenCalled()
        expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: RESTART_WORDS[words]('Walnut') }))
        said.mockRestore()
      }
    })
  })

  it('Shut down now sends nothing when Klipper stopped since the last look', async () => {
    const ctx = page({ checksItself: false })
    ctx.hotendTemp = 200
    await ctx.shutDown()
    await hearsShutdown()
    await ctx.shutdownNow()
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
  })

  it('a printer that was already shut down can still be restarted', async () => {
    const ctx = page()
    ctx.$confirm = vi.fn(async () => { await freshState('shutdown', 'shutdown'); return true })
    await ctx.restartPrinter()
    expect(ctx.$httpClient.post).toHaveBeenCalledTimes(1)
  })

  it('a print that starts while it cools ends the wait, and the row says why', async () => {
    const ctx = page()
    ctx.hotendTemp = 200
    await ctx.shutDown()
    ctx.printerPrinting = true
    await wait(1_000)
    expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', title: 'Not switched off', line: RESTART_WORDS.otherPrint })
  })
})

describe('KAN-15200: a print is asked about, never refused', () => {
  const { computed } = (System as unknown as { options: { computed: Record<string, { get: () => unknown }> } }).options
  const ROWS = ['computer', 'shutdown', 'klipper', 'boards'] as const
  const STATES = [
    ['printing', { printerPrinting: true }],
    ['paused', { printerPaused: true }],
    ['not known', { printUnknown: true, klippyReady: false }]
  ] as const
  const WARNING = printStopWarning('M1_bracket.gcode', 0.43)

  /** The page with the real question and the real refusals. */
  function real (change: Record<string, unknown> = {}, options: Parameters<typeof page>[0] = {}) {
    const ctx = page(options)
    ctx.question = null
    ctx.refusal = methods.refusal.bind(ctx)
    ctx.inlineQuestion = methods.inlineQuestion.bind(ctx)
    ctx.$nextTick = (done: () => void) => done()
    ctx.$refs = { safeAnswer: { focus: vi.fn() } }
    ctx.$store = { state: { printer: { printer: { print_stats: { filename: 'M1_bracket.gcode' } } } }, getters: { 'printer/getPrintProgress': 0.43 } }
    ctx.klippyConnected = true
    ctx.track = vi.fn()
    ctx.restartKlippy = vi.fn()
    ctx.serviceRestartKlipper = vi.fn()
    ctx.firmwareRestartKlippy = vi.fn()
    return Object.assign(ctx, change)
  }
  const sends = (ctx: any): number => [ctx.$httpClient.post, ctx.hostReboot, ctx.hostShutdown, ctx.restartKlippy, ctx.serviceRestartKlipper, ctx.firmwareRestartKlippy, SocketActions.printerPrintCancel]
    .reduce((n: number, sent: any) => n + sent.mock.calls.length, 0)
  /** A yes, once the question has stood long enough to take one. */
  const yes = (ctx: any) => {
    vi.advanceTimersByTime(700)
    ctx.answerQuestion(true)
  }
  const changeFile = (ctx: any, filename: string) => { ctx.$store.state.printer.printer.print_stats = { filename } }

  afterEach(() => { hostPower.refusedOn = null })

  it.each(STATES)('no row is refused while %s, busy and hot as it is', (_, state) => {
    const ctx = real({ ...state, atWork: true, hotNow: true })
    for (const id of ROWS) expect(methods.refusal.call(ctx, id)).toBeNull()
  })

  it.each(STATES)('each row asks in the page while %s, the safe button focused, and Esc sends nothing', async (_, state) => {
    for (const id of ROWS) {
      const ctx = real({ ...state, atWork: true, hotNow: true })
      const done = ctx.runRow(id)
      expect(ctx.question.text).toContain('printUnknown' in state ? UNKNOWN_PRINT_WARNING : WARNING)
      expect(ctx.question.yes).toBe(id === 'shutdown' ? 'Stop print and shut down' : 'Stop print and restart')
      expect(ctx.$refs.safeAnswer.focus).toHaveBeenCalledTimes(1)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      await done
      expect(ctx.question).toBeNull()
      expect(sends(ctx)).toBe(0)
      expect(ctx.$confirm).not.toHaveBeenCalled()
    }
  })

  it('names the pause in the title, and does not say "during the print"', async () => {
    const ctx = real({ printerPaused: true })
    const done = ctx.runRow('computer')
    expect(ctx.question).toMatchObject({ title: 'Restart Walnut while a print is paused?', no: 'Keep the print' })
    ctx.answerQuestion(false)
    await done
  })

  it('has the hotend\'s line in the question to shut down', async () => {
    const ctx = real({ printerPrinting: true })
    const heater = { name: 'extruder', temperature: 24, target: 0 }
    ctx.$store.state.printer.printer.extruder = heater
    ctx.$store.state.socket = { stalled: false }
    ctx.$store.getters['printer/getHeaters'] = [heater]
    const done = ctx.runRow('shutdown')
    expect(ctx.question.title).toBe('Shut down Walnut during the print?')
    expect(ctx.question.text).toContain('Hotend is 24 °C: safe to shut down.')
    ctx.answerQuestion(false)
    await done
  })

  it.each(ROWS)('%s: a yes sends exactly once, and a second press while the question stands does nothing', async id => {
    const ctx = real({ printerPrinting: true })
    const done = ctx.runRow(id)
    const question = ctx.question
    await ctx.runRow(id)
    await ctx.runRow(id === 'boards' ? 'klipper' : 'boards')
    expect(ctx.question).toBe(question)
    yes(ctx)
    yes(ctx)
    await done
    expect(sends(ctx)).toBe(1)
  })

  it.each(ROWS)('%s: a press on the stop under the question sends nothing', async id => {
    const ctx = real({ printerPrinting: true })
    const done = ctx.runRow(id)
    ctx.stopCount = 1
    yes(ctx)
    await done
    expect(sends(ctx)).toBe(0)
  })

  it.each(ROWS)('%s: another printer opened under the question takes the question away', async id => {
    const ctx = real({ printerPrinting: true })
    const done = ctx.runRow(id)
    openBoxwood(ctx)
    expect(ctx.question).toBeNull()
    await done
    expect(sends(ctx)).toBe(0)
  })

  it.each(ROWS)('%s: another print on the printer by the time of the yes: nothing is sent', async id => {
    const ctx = real({ printerPrinting: true })
    const done = ctx.runRow(id)
    changeFile(ctx, 'other.gcode')
    yes(ctx)
    await done
    expect(sends(ctx)).toBe(0)
  })

  it.each(['computer', 'shutdown'] as const)('%s: a print that starts under the plain question calls it off', async id => {
    const said = vi.spyOn(EventBus.bus, '$emit')
    const ctx = real()
    const done = ctx.runRow(id)
    ctx.printerPrinting = true
    yes(ctx)
    await done
    expect(sends(ctx)).toBe(0)
    expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: RESTART_WORDS.startedSomething }))
  })

  it.each(['computer', 'shutdown'] as const)('%s: a print that ended under the question does not hold it back, hot and busy as the printer is', async id => {
    const ctx = real({ printerPrinting: true })
    const done = ctx.runRow(id)
    Object.assign(ctx, { printerPrinting: false, atWork: true, hotNow: true })
    yes(ctx)
    await done
    expect(ctx.$httpClient.post).toHaveBeenCalledTimes(1)
    expect(SocketActions.printerPrintCancel).not.toHaveBeenCalled()
  })

  it.each([[2999, 1], [3001, 0]])('a yes acted on %i ms later: %i sends', async (later, expected) => {
    const late = () => vi.advanceTimersByTime(later)
    for (const id of ROWS) {
      const said = vi.spyOn(EventBus.bus, '$emit')
      vi.mocked(SocketActions.printerPrintCancel).mockClear()
      const ctx = real({ printerPrinting: true })
      // The first look after the yes takes this long.
      let answered = false
      const printNow = ctx.printNow
      const wayRefusal = ctx.wayRefusal
      if (id === 'klipper' || id === 'boards') ctx.printNow = () => { if (answered) { answered = false; late() } return printNow() }
      else ctx.wayRefusal = () => { if (answered) { answered = false; late() } return wayRefusal() }
      const done = ctx.runRow(id)
      answered = true
      yes(ctx)
      await done
      expect(sends(ctx) - (id === 'shutdown' ? ctx.$httpClient.post.mock.calls.length : 0)).toBe(expected)
      if (!expected) expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: ANSWER_TOO_LATE }))
      ctx.untrack('shutdown')
      said.mockRestore()
    }
  })

  describe('Shut down during a print', () => {
    async function stopping () {
      const ctx = real({ printerPrinting: true, atWork: true })
      const done = ctx.runRow('shutdown')
      yes(ctx)
      await done
      expect(SocketActions.printerPrintCancel).toHaveBeenCalledTimes(1)
      expect(ctx.runs.shutdown).toMatchObject({ phase: 'cooling', line: RESTART_WORDS.coolingBusyLine })
      return ctx
    }

    it('cancels the print, waits while it still shows, then shuts down', async () => {
      const ctx = await stopping()
      await wait(5_000)
      expect(ctx.$httpClient.post).not.toHaveBeenCalled()
      expect(ctx.runs.shutdown.phase).toBe('cooling')
      Object.assign(ctx, { printerPrinting: false, atWork: false })
      await wait(2_000)
      expect(ctx.$httpClient.post).toHaveBeenCalledTimes(1)
    })

    it('is called off by another file', async () => {
      const ctx = await stopping()
      changeFile(ctx, 'other.gcode')
      await wait(1_000)
      expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', line: RESTART_WORDS.cancelledNotOff('Walnut') })
      expect(ctx.$httpClient.post).not.toHaveBeenCalled()
    })

    it('is called off by a print that starts after the cancel took effect', async () => {
      const ctx = await stopping()
      ctx.printerPrinting = false
      await wait(1_000)
      ctx.printerPrinting = true
      await wait(1_000)
      expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', line: RESTART_WORDS.cancelledNotOff('Walnut') })
      expect(ctx.$httpClient.post).not.toHaveBeenCalled()
    })

    it('is called off when the way to the printer is refused meanwhile', async () => {
      const ctx = await stopping()
      ctx.hostRefusedHere = true
      ctx.$store.state.config = { apiUrl: AT }
      await wait(1_000)
      expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', title: RESTART_WORDS.notOff })
      expect(ctx.$httpClient.post).not.toHaveBeenCalled()
    })
  })

  it('knows that a print is not known while Klipper is not ready or says no state, and that a halted Klipper runs none', () => {
    const unknown = (klippyReady: boolean, state: string, klippyFailure: string | null = null) =>
      computed.printUnknown.get.call({ klippyReady, klippyFailure, $store: { state: { printer: { printer: { print_stats: { state } } } } } })
    expect(unknown(false, 'standby')).toBe(true)
    expect(unknown(true, '')).toBe(true)
    expect(unknown(true, 'standby')).toBe(false)
    expect(unknown(false, 'printing', 'Klipper reports shutdown.')).toBe(false)
  })

  it.each([
    ['the way is not from here', { hostWay: 'not-here' }, 'computer'],
    ['the way is not from here', { hostWay: 'not-here' }, 'shutdown'],
    ['the printer refused it here', { hostRefusedHere: true }, 'computer'],
    ['the printer refused it here', { hostRefusedHere: true }, 'shutdown'],
    ['an update installs', { updateHeld: 'installing' }, 'computer']
  ] as const)('still refuses when %s (%#)', (_, change, id) => {
    const ctx = real(change)
    ctx.$store.state.config = { apiUrl: AT }
    expect(methods.refusal.call(ctx, id)).toBeTruthy()
  })

  it.each([
    ['the way is not from here', { hostWay: 'not-here' }],
    ['the printer refused it here', { hostRefusedHere: true }],
    ['an update installs', { updateHeld: 'installing' }]
  ])('still refuses during a print when %s', (_, change) => {
    const ctx = real({ printerPrinting: true, ...change })
    ctx.$store.state.config = { apiUrl: AT }
    expect(methods.refusal.call(ctx, 'computer')).toBeTruthy()
  })

  const HOT_LINE = hotRestartLine(210)

  it.each([
    ['it is busy with no print', { atWork: true }, 'computer', BUSY_WARNING],
    ['it is busy with no print', { atWork: true }, 'shutdown', BUSY_WARNING],
    ['it is busy and hot with no print', { atWork: true, hotendTemp: 210 }, 'shutdown', BUSY_COOLING_WARNING],
    ['it is hot with no print', { hotendTemp: 210 }, 'computer', HOT_LINE],
    ['its heat is not seen', { unknownNow: true }, 'computer', RESTART_WORDS.unseen],
    ['its heat is not seen', { unknownNow: true }, 'shutdown', RESTART_WORDS.unseen]
  ] as const)('KAN-15200: asks when %s, in words (%#)', async (_, change, id, words) => {
    const ctx = real(change)
    expect(methods.refusal.call(ctx, id)).toBeNull()
    const done = ctx.runRow(id)
    expect(ctx.question.text).toContain(words)
    expect(ctx.$refs.safeAnswer.focus).toHaveBeenCalledTimes(1)
    ctx.answerQuestion(false)
    await done
    expect(sends(ctx)).toBe(0)
  })

  it('KAN-15200: a hot, busy printer that has cooled by the yes is still not switched off before it has finished', async () => {
    const ctx = real({ atWork: true, hotendTemp: 210 })
    const done = ctx.runRow('shutdown')
    ctx.hotendTemp = 24
    yes(ctx)
    await done
    await wait(5_000)
    expect(ctx.$httpClient.post).not.toHaveBeenCalled()
    ctx.atWork = false
    await wait(2_000)
    expect(ctx.$httpClient.post).toHaveBeenCalledTimes(1)
  })

  it.each(ROWS)('KAN-15200: %s: two presses on the yes 200 ms apart, as the question appears, send nothing', async id => {
    const ctx = real({ printerPrinting: true })
    const done = ctx.runRow(id)
    ctx.answerQuestion(true)
    vi.advanceTimersByTime(200)
    ctx.answerQuestion(true)
    expect(ctx.question).not.toBeNull()
    expect(sends(ctx)).toBe(0)
    ctx.answerQuestion(false)
    await done
    expect(sends(ctx)).toBe(0)
  })

  it('KAN-15200: the yes at 700 ms sends once', async () => {
    const ctx = real({ printerPrinting: true })
    const done = ctx.runRow('computer')
    yes(ctx)
    await done
    expect(ctx.question).toBeNull()
    expect(sends(ctx)).toBe(1)
  })

  it('KAN-15200: a key held down on the yes does nothing', async () => {
    const ctx = real({ printerPrinting: true })
    const done = ctx.runRow('computer')
    vi.advanceTimersByTime(700)
    const held = { repeat: true, preventDefault: vi.fn() }
    ctx.onYesDown(held)
    expect(held.preventDefault).toHaveBeenCalled()
    const first = { repeat: false, preventDefault: vi.fn() }
    ctx.onYesDown(first)
    expect(first.preventDefault).not.toHaveBeenCalled()
    expect(ctx.question).not.toBeNull()
    ctx.answerQuestion(false)
    await done
    expect(sends(ctx)).toBe(0)
  })
})

/**
 * The page over a store with the shape of the real one: what it knows of the printer goes through its own getters and the
 * store's, so a test only says what the printer reports.
 */
describe('KAN-15200: a yes is for what its question said', () => {
  const { computed, watch } = (System as unknown as { options: { computed: Record<string, { get: () => unknown }>, watch: Record<string, unknown> } }).options
  const ROWS = ['computer', 'shutdown', 'klipper', 'boards'] as const
  const HOST = ['computer', 'shutdown'] as const
  type Row = typeof ROWS[number]

  function printerPage (options: Parameters<typeof page>[0] = { checksItself: false }) {
    const printer: any = {
      readingsStale: false,
      info: {},
      webhooks: {},
      heaters: { available_heaters: ['extruder', 'heater_bed'] },
      extruder: { temperature: 24, target: 0 },
      heater_bed: { temperature: 24, target: 0 },
      idle_timeout: { state: 'Ready' },
      print_stats: { state: 'standby', filename: '' }
    }
    const info: any = { klippy_state: 'ready', klippy_connected: true }
    const socket = { open: true, stalled: false }
    const ctx = page(options)
    const store: any = printerGetters
    ctx.$store = {
      state: { printer: { printer }, server: { info }, socket, config: { apiUrl: AT } },
      getters: {
        'printer/getPrintProgress': 0.43,
        'printer/getKlippyStateMessage': '',
        get 'printer/getHeaters' () { return ['extruder', 'heater_bed'].map(name => ({ name, key: name, prettyName: name, ...printer[name] })) }
      }
    }
    const reads: Record<string, () => unknown> = {
      klippyReady: () => store.getKlippyReady(null, null, null, { 'server/getInfo': info }),
      printerState: () => store.getPrinterState({ printer }),
      printerPrinting: () => ctx.printerState === 'printing',
      printerPaused: () => ctx.printerState === 'paused'
    }
    for (const name of ['printUnknown', 'atWork', 'hotNow', 'heatUnknown', 'unknownNow', 'hotendTemp', 'klippyFailure', 'updateNow', 'updateWriting', 'notReporting']) reads[name] = () => computed[name]?.get.call(ctx)
    for (const name of Object.keys(reads)) Object.defineProperty(ctx, name, { get: reads[name], configurable: true })
    Object.assign(ctx, {
      question: null,
      yesMovedAt: -Infinity,
      updateHeld: null,
      refusal: methods.refusal.bind(ctx),
      inlineQuestion: methods.inlineQuestion.bind(ctx),
      $nextTick: (done: () => void) => done(),
      $refs: { safeAnswer: { focus: vi.fn() } },
      klippyConnected: true,
      track: vi.fn(),
      restartKlippy: vi.fn(),
      firmwareRestartKlippy: vi.fn(),
      serviceRestartByName: vi.fn(),
      serviceStopByName: vi.fn(),
      moonrakerServiceName: 'moonraker'
    })
    const reports = (status: Record<string, object>) => { for (const key in status) printer[key] = { ...printer[key], ...status[key] } }
    return { ctx, printer, info, socket, reports }
  }

  const PRINT = (filename = 'a.gcode', total_duration = 600) => ({
    print_stats: { state: 'printing', filename, total_duration },
    idle_timeout: { state: 'Printing' },
    extruder: { temperature: 220, target: 220 },
    heater_bed: { temperature: 60, target: 60 }
  })
  const OVER = { print_stats: { state: 'complete' }, idle_timeout: { state: 'Ready' } }
  const MOVES = { idle_timeout: { state: 'Printing' } }
  const HEATS = { extruder: { temperature: 31, target: 230 } }
  const HOT = { extruder: { temperature: 230, target: 0 } }
  const LOADS = { ...MOVES, extruder: { temperature: 230, target: 230 } }

  let said: { mock: { calls: any[][] } }
  const words = () => said.mock.calls.filter(call => call[0] === 'flashMessage').map(call => call[1].text)
  beforeEach(() => { said = vi.spyOn(EventBus.bus, '$emit') as any })
  afterEach(() => { Object.assign(updateWatch, { printer: '', answered: false, problem: null, status: null }) })

  /** The yes, a while after the question came up. */
  const yes = (ctx: any, after = 5000) => {
    vi.advanceTimersByTime(after)
    ctx.lastLookAt = Date.now()
    ctx.answerQuestion(true)
  }
  const cancels = () => vi.mocked(SocketActions.printerPrintCancel).mock.calls.length
  /** Everything that could have gone to the printer. */
  const sent = (ctx: any) => [ctx.hostReboot, ctx.hostShutdown, ctx.restartKlippy, ctx.firmwareRestartKlippy, ctx.$httpClient.post, ctx.sendGcode, ctx.serviceRestartByName, ctx.serviceStopByName]
    .reduce((n: number, way: any) => n + way.mock.calls.length, cancels())
  /** The question of `row`, what happens under it, then the yes. */
  async function under (row: Row, p: ReturnType<typeof printerPage>, happens: () => void, after?: number) {
    const done = p.ctx.runRow(row)
    const question = p.ctx.question
    happens()
    yes(p.ctx, after)
    await done
    return question
  }

  describe('what began under the question and it did not say', () => {
    it.each(HOST.flatMap(row => ([
      ['a macro moves', MOVES], ['a heater is set', HEATS], ['the nozzle is hot', HOT], ['filament is loaded', LOADS], ['a print starts', PRINT()]
    ] as const).map(([what, status]) => [row, what, status] as const)))('%s, asked of a printer at rest: %s, so nothing is sent, and it says so', async (row, _, status) => {
      const p = printerPage()
      await under(row, p, () => p.reports(status))
      expect(sent(p.ctx)).toBe(0)
      expect(p.ctx.runs).toEqual({})
      expect(words()).toEqual(['The printer started something, so nothing was sent. Press it again.'])
    })

    it.each(['klipper', 'boards'] as const)('%s, asked of a warm bed: the nozzle is heated for a filament change, so nothing is sent', async row => {
      const p = printerPage()
      p.reports({ heater_bed: { temperature: 60, target: 60 } })
      await under(row, p, () => p.reports(HOT))
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual([RESTART_WORDS.startedSomething])
    })

    it.each(HOST)('%s: what the question did say is no reason to hold it back', async row => {
      for (const status of [MOVES, HEATS, HOT, LOADS]) {
        const p = printerPage()
        p.reports(status)
        const question = await under(row, p, () => {})
        if (status === HEATS && row === 'computer') expect(question.text).toContain('The heaters are on. They turn off.')
        expect(words()).toEqual([])
        expect(sent(p.ctx) + (p.ctx.runs.shutdown ? 1 : 0)).toBeGreaterThan(0)
        p.ctx.untrack('shutdown')
      }
    })

    it.each(ROWS)('%s: a print that ended under its question is less than was said, so the yes counts and no cancel goes out', async row => {
      const p = printerPage()
      p.reports(PRINT())
      await under(row, p, () => p.reports(OVER))
      expect(words()).toEqual([])
      expect(cancels()).toBe(0)
      if (row === 'shutdown') expect(p.ctx.runs.shutdown.phase).toBe('cooling')
      else expect(sent(p.ctx)).toBe(1)
      p.ctx.untrack('shutdown')
    })
  })

  describe('a Klipper that has halted', () => {
    it.each(['paused', 'printing'])('in the middle of a print that is still held as "%s": Shut down says that the heat is not seen, cancels nothing, and switches off', async state => {
      const p = printerPage()
      p.reports({ ...PRINT(), print_stats: { state, filename: 'a.gcode' } })
      p.info.klippy_state = 'shutdown'
      p.printer.readingsStale = true
      const question = await under('shutdown', p, () => {})
      expect(question.title).toBe('Shut down Walnut?')
      expect(question.text).toContain(RESTART_WORDS.unseen)
      expect(question.text).not.toContain('stops')
      expect(cancels()).toBe(0)
      expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
      expect(p.ctx.runs.shutdown.title).toBe(RESTART_WORDS.sentOff)
    })

    it('with no print state at all, as on a page opened afterwards: the same', async () => {
      const p = printerPage()
      Object.assign(p.printer, { print_stats: {}, idle_timeout: {}, readingsStale: true })
      p.info.klippy_state = 'shutdown'
      const question = await under('shutdown', p, () => {})
      expect(question.title).toBe('Shut down Walnut?')
      expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
    })

    it('Restart asks nothing about a print, and a restart of its service is not asked about either', async () => {
      const p = printerPage()
      p.reports(PRINT())
      p.info.klippy_state = 'shutdown'
      p.printer.readingsStale = true
      const question = await under('computer', p, () => {})
      expect(question.title).toBe('Restart Walnut?')
      expect(p.ctx.hostReboot).toHaveBeenCalledTimes(1)
      await p.ctx.restart('klipper')
      expect(p.ctx.question).toBeNull()
      expect(p.ctx.serviceRestartByName).toHaveBeenCalledWith('klipper')
    })
  })

  describe('a connection that is not the one the question was asked over', () => {
    it.each(ROWS)('%s: it is lost under the question, which is answered with no, in words', async row => {
      const p = printerPage()
      p.reports(PRINT())
      const done = p.ctx.runRow(row)
      expect(watch.socketConnected).toBeTruthy()
      p.ctx.socketConnected = false
      p.ctx.onSocketConnected(false)
      expect(p.ctx.question).toBeNull()
      await done
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual([RESTART_WORDS.unreachable('Walnut')])
    })

    it.each(ROWS)('%s: it came back and what is held is still from before: a print is not known, so nothing is sent', async row => {
      const p = printerPage()
      p.reports(PRINT())
      await under(row, p, () => { p.printer.readingsStale = true })
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual([RESTART_WORDS.unseenNow])
    })

    it.each(ROWS)('%s: Klipper is no longer known at the yes', async row => {
      const p = printerPage()
      p.reports(PRINT())
      await under(row, p, () => { p.info.klippy_state = undefined })
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual([RESTART_WORDS.unseenNow])
    })

    it('held readings from before count as not known when the question is asked, too', () => {
      const p = printerPage()
      p.reports(PRINT())
      p.printer.readingsStale = true
      p.ctx.runRow('computer')
      expect(p.ctx.question.text).toContain(UNKNOWN_PRINT_WARNING)
      p.ctx.answerQuestion(false)
    })

    it('another printer is opened: the question goes, and the page says that nothing was sent to the first', async () => {
      const p = printerPage()
      const done = p.ctx.runRow('computer')
      p.ctx.printerName = 'Boxwood'
      openBoxwood(p.ctx)
      expect(p.ctx.question).toBeNull()
      await done
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual(['You switched to Boxwood, so nothing was sent to Walnut.'])
    })

    it.each([
      ['with its printer lost', (ctx: any) => { ctx.socketConnected = false }, RESTART_WORDS.unreachable('Walnut')],
      ['for another printer, whose name in addresses is not known yet', (ctx: any) => { ctx.way = 'boxwood over http'; ctx.printerName = 'Boxwood'; open.slug = null }, RESTART_WORDS.notSent('Walnut', 'Boxwood')],
      ['by hand', () => {}, 'The page closed, so nothing was sent.']
    ])('the page goes with a question on it, %s: said, and nothing is sent', async (_, happens, line) => {
      const p = printerPage()
      const done = p.ctx.runRow('computer')
      happens(p.ctx)
      ;(System as any).options.beforeDestroy.at(-1).call(p.ctx)
      await done
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual([line])
    })

    it.each(ROWS)('%s: a yes into a line on which nothing arrives any more is not sent', async row => {
      const p = printerPage()
      p.reports(PRINT())
      await under(row, p, () => { p.socket.stalled = true })
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual([RESTART_WORDS.unreachable('Walnut')])
    })

    it('a Klipper restart that asks nothing is not sent into such a line either', async () => {
      const p = printerPage()
      p.socket.stalled = true
      await p.ctx.runRow('klipper')
      await p.ctx.restart('klipper')
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual([RESTART_WORDS.unreachable('Walnut'), RESTART_WORDS.unreachable('Walnut')])
    })

    it('while a hot printer cools, nothing goes out on a silent line, and it goes on when the printer is heard again', async () => {
      const p = printerPage()
      p.reports(HOT)
      await under('shutdown', p, () => {})
      p.reports({ extruder: { temperature: 24 } })
      p.socket.stalled = true
      await wait(5_000)
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
      expect(p.ctx.runs.shutdown.line).toBe(RESTART_WORDS.coolingUnreadable('Walnut'))
      p.socket.stalled = false
      await wait(1_000)
      expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
    })
  })

  describe('after the print was told to stop', () => {
    async function told () {
      const p = printerPage()
      p.reports(PRINT())
      await under('shutdown', p, () => {})
      expect(cancels()).toBe(1)
      return p
    }

    const CANT_TELL = "Control can't tell whether the print has stopped. Walnut wasn't shut down. Look at the printer."

    it.each([
      ['the printer is lost with it', (p: any) => { p.ctx.socketConnected = false }, CANT_TELL],
      ['the way to it changes', (p: any) => { p.ctx.target = 'walnut over Bluetooth' }, CANT_TELL],
      ['another print is on it', (p: any) => p.reports(PRINT('b.gcode')), "The print was told to stop. Walnut wasn't shut down."]
    ])('%s: it does not say that nothing was sent, nor more than it knows', async (_, happens, line) => {
      const p = await told()
      happens(p)
      await wait(1_000)
      expect(p.ctx.runs.shutdown).toMatchObject({ phase: 'failed', title: 'Not switched off', line })
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
    })

    it('the print was seen to end, then the printer is lost: that is known', async () => {
      const p = await told()
      p.reports(OVER)
      await wait(1_000)
      p.ctx.socketConnected = false
      await wait(1_000)
      expect(p.ctx.runs.shutdown.line).toBe("The print was told to stop. Walnut wasn't shut down.")
    })

    it('another printer is opened: the same', async () => {
      const p = await told()
      openBoxwood(p.ctx)
      expect(words()).toEqual([CANT_TELL])
    })

    it('with no print, heaters that were told to turn off are not "nothing"', async () => {
      const p = printerPage()
      p.reports({ extruder: { temperature: 230, target: 230 } })
      await under('shutdown', p, () => {})
      expect(p.ctx.sendGcode).toHaveBeenCalledWith('TURN_OFF_HEATERS')
      p.ctx.socketConnected = false
      await wait(1_000)
      expect(p.ctx.runs.shutdown).toMatchObject({ phase: 'failed', line: "The heaters were told to turn off. Walnut wasn't shut down. Look at the printer." })
    })

    it('the print goes on: after half a minute it says so, and nothing goes off when that print ends', async () => {
      const p = await told()
      await wait(29_000)
      expect(p.ctx.runs.shutdown.phase).toBe('cooling')
      await wait(3_000)
      expect(p.ctx.runs.shutdown).toMatchObject({ phase: 'failed', title: 'Not switched off', line: "The print hasn't stopped. Look at the printer." })
      p.reports({ ...OVER, extruder: { temperature: 24, target: 0 }, heater_bed: { temperature: 24, target: 0 } })
      await wait(60_000)
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
    })
  })

  describe('a stop under the question, whoever pressed it', () => {
    it.each(ROWS)('%s: nothing is sent, and it says so', async row => {
      const p = printerPage()
      p.reports(PRINT())
      await under(row, p, () => {
        hearsShutdown()
        p.info.klippy_state = 'shutdown'
        p.printer.readingsStale = true
      })
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toHaveLength(1)
      expect(words()[0]).toContain('Walnut has stopped')
    })

    it('ends the questions about a service, too', async () => {
      for (const asks of [(ctx: any) => ctx.restart('klipper'), (ctx: any) => ctx.stop('timelapse')]) {
        vi.mocked(EventBus.bus.$emit).mockClear()
        const p = printerPage()
        p.reports(PRINT())
        const done = asks(p.ctx)
        hearsShutdown()
        yes(p.ctx)
        await done
        expect(sent(p.ctx)).toBe(0)
        expect(words()).toEqual([RESTART_WORDS.hasStopped('Walnut')])
      }
    })
  })

  describe('when a press counts', () => {
    /** A press: when the finger did it, and when a busy page gets to it. */
    const press = (ctx: any, at: number) => ctx.answerQuestion(true, { timeStamp: at })

    it('a clock that is set back does not leave the yes dead', async () => {
      const p = printerPage()
      const done = p.ctx.runRow('computer')
      vi.setSystemTime(Date.now() - 3_600_000)
      yes(p.ctx)
      await done
      expect(p.ctx.hostReboot).toHaveBeenCalledTimes(1)
    })

    it('a second press made 200 ms after the question came up is none, however late a busy page gets to it', async () => {
      const p = printerPage()
      const done = p.ctx.runRow('computer')
      const shown = performance.now()
      vi.advanceTimersByTime(1500)
      press(p.ctx, shown + 200)
      expect(p.ctx.question).not.toBeNull()
      press(p.ctx, shown + 700)
      await done
      expect(p.ctx.hostReboot).toHaveBeenCalledTimes(1)
    })

    it('a press that waited more than 3 s on a busy page is not acted on, for a service as well, and it says so', async () => {
      for (const asks of [(ctx: any) => ctx.runRow('computer'), (ctx: any) => ctx.stop('timelapse')]) {
        vi.mocked(EventBus.bus.$emit).mockClear()
        const p = printerPage()
        const done = asks(p.ctx)
        const shown = performance.now()
        vi.advanceTimersByTime(5000)
        press(p.ctx, shown + 1900)
        await done
        expect(sent(p.ctx)).toBe(0)
        expect(words()).toEqual([ANSWER_TOO_LATE])
      }
    })
  })

  it.each(ROWS)('%s: the same file started again under the question is another print', async row => {
    for (const ran of [3, 610]) {
      vi.mocked(EventBus.bus.$emit).mockClear()
      const p = printerPage()
      p.reports(PRINT('a.gcode', 600))
      // Asked for a long time: the new print may even have run longer than the first had.
      await under(row, p, () => p.reports(PRINT('a.gcode', ran)), 700_000)
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual([RESTART_WORDS.otherPrint])
    }
  })

  it('the same print, further on, is the same print', async () => {
    const p = printerPage()
    p.reports(PRINT('a.gcode', 600))
    await under('computer', p, () => p.reports(PRINT('a.gcode', 640)), 45_000)
    expect(p.ctx.hostReboot).toHaveBeenCalledTimes(1)
  })

  it.each(['klipper', 'boards'] as const)('%s: a hot nozzle and its fan are named, in a print and without one', status => {
    for (const reported of [PRINT(), HOT]) {
      const p = printerPage()
      p.reports(reported)
      p.ctx.runRow(status)
      expect(p.ctx.question.text).toMatch(/The nozzle is still at 2[23]0 °C\. Its cooling fan can stop while Klipper restarts\./)
      p.ctx.answerQuestion(false)
    }
  })

  it('a restart of the Klipper service asks when it is not known whether a print is on', async () => {
    const p = printerPage()
    p.info.klippy_state = 'startup'
    const done = p.ctx.restart('klipper')
    expect(p.ctx.question.text).toContain(UNKNOWN_PRINT_WARNING)
    p.ctx.answerQuestion(false)
    await done
    expect(sent(p.ctx)).toBe(0)
  })

  it('a second row while a question stands says one quiet line; a double press on the first says nothing', async () => {
    const p = printerPage()
    const done = p.ctx.runRow('computer')
    vi.advanceTimersByTime(200)
    await p.ctx.runRow('computer')
    expect(words()).toEqual([])
    vi.advanceTimersByTime(1000)
    await p.ctx.runRow('shutdown')
    // These two ask nothing on a printer at rest: they would go out at once.
    await p.ctx.runRow('klipper')
    await p.ctx.restart('timelapse')
    await p.ctx.stop('timelapse')
    expect(words()).toEqual(Array(4).fill('Answer the question first.'))
    expect(sent(p.ctx)).toBe(0)
    expect(p.ctx.question.title).toBe('Restart Walnut?')
    p.ctx.answerQuestion(false)
    await done
    expect(sent(p.ctx)).toBe(0)
  })

  describe('Shut down while an update is being written', () => {
    const writing = () => Object.assign(updateWatch, { printer: 'walnut', answered: true, problem: null, status: { state: 'installing' } })

    it('asks, says what is lost, and the yes counts', async () => {
      writing()
      const p = printerPage()
      expect(p.ctx.refusal('shutdown')).toBeNull()
      const question = await under('shutdown', p, () => {})
      expect(question.text).toContain('An update is being installed. Shutting down stops it, and it has to start again later.')
      expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
    })

    it('one that began under the question was not said: it asks again, with that sentence, and nothing is sent', async () => {
      const p = printerPage()
      const done = p.ctx.runRow('shutdown')
      expect(p.ctx.question.text).not.toContain('update')
      writing()
      yes(p.ctx)
      await wait(0)
      expect(p.ctx.question?.text).toContain('An update is being installed. Shutting down stops it, and it has to start again later.')
      expect(sent(p.ctx)).toBe(0)
      p.ctx.answerQuestion(false)
      await done
      expect(sent(p.ctx)).toBe(0)
    })
  })

  it('an update that starts while the printer cools ends the wait, with a word; one that was said does not', async () => {
    const writing = () => Object.assign(updateWatch, { printer: 'walnut', answered: true, problem: null, status: { state: 'installing' } })
    const p = printerPage()
    p.reports(HOT)
    await under('shutdown', p, () => {})
    writing()
    await wait(1_000)
    expect(p.ctx.runs.shutdown).toMatchObject({ phase: 'failed', title: 'Not switched off', line: "An update has started, so Walnut wasn't shut down. Press Shut down again if you still want to." })
    p.reports({ extruder: { temperature: 24 } })
    await wait(10_000)
    expect(p.ctx.hostShutdown).not.toHaveBeenCalled()

    const known = printerPage()
    known.reports(HOT)
    await under('shutdown', known, () => {})
    await wait(1_000)
    expect(known.ctx.runs.shutdown.phase).toBe('cooling')
    known.ctx.untrack('shutdown')
  })

  describe('Shut down while an update is on trial', () => {
    const trial = () => Object.assign(updateWatch, { printer: 'walnut', answered: true, problem: null, status: { state: 'idle', requires_commit: true } })
    const LINE = "This update isn't confirmed yet. If you shut down now, Walnut may go back to the old version."

    it('says so, and the yes counts', async () => {
      trial()
      const p = printerPage()
      const question = await under('shutdown', p, () => {})
      expect(question.text).toContain(LINE)
      expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
    })

    it('that began under the question: it asks again and says so', async () => {
      const p = printerPage()
      const done = p.ctx.runRow('shutdown')
      expect(p.ctx.question.text).not.toContain(LINE)
      trial()
      yes(p.ctx)
      await wait(0)
      expect(p.ctx.question.text).toContain(LINE)
      expect(sent(p.ctx)).toBe(0)
      p.ctx.answerQuestion(false)
      await done
      expect(sent(p.ctx)).toBe(0)
    })
  })

  it('an update that is found under Restart\'s question: the yes sends nothing, and the page says why', async () => {
    const p = printerPage()
    await under('computer', p, () => { p.ctx.updateHeld = 'installing' })
    expect(sent(p.ctx)).toBe(0)
    expect(words()).toEqual([RESTART_WORDS.updating])
  })

  it('the update watch is read anew when a question opens, unless the printer has refused that', async () => {
    const get = vi.fn(async () => ({ status: 200, data: { state: 'idle' } }))
    watchUpdates('walnut', get as any)
    await wait(0)
    const p = printerPage()
    p.ctx.runRow('shutdown')
    expect(get).toHaveBeenCalledTimes(2)
    p.ctx.answerQuestion(false)
    await wait(0)
    updateWatch.problem = { kind: 'refused' }
    p.ctx.runRow('shutdown')
    expect(get).toHaveBeenCalledTimes(2)
    p.ctx.answerQuestion(false)
    stopWatching()
  })

  describe('the question and the waiting row come into view (follow-up)', () => {
    const box = (height = 300) => ({ style: { setProperty: vi.fn() } as any, offsetHeight: height, scrollIntoView: vi.fn() })
    // Not spyOn: put back over an inherited getter, it calls itself for ever.
    beforeEach(() => { Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 714 }) })
    afterEach(() => { delete (document.documentElement as any).clientHeight })

    it('the whole question is scrolled to once it is drawn, and the focus does no scrolling of its own', async () => {
      const p = printerPage()
      p.reports(PRINT())
      const ask = box()
      p.ctx.$refs.ask = ask
      const done = p.ctx.runRow('shutdown')
      await wait(0)
      expect(p.ctx.$refs.safeAnswer.focus).toHaveBeenCalledWith({ preventScroll: true })
      expect(ask.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'instant' })
      p.ctx.answerQuestion(false)
      await done
    })

    it('a double press on another row, the first scrolling the question in, does not answer yes with the second', async () => {
      const p = printerPage()
      p.reports(PRINT())
      p.ctx.$refs.ask = box()
      const done = p.ctx.runRow('shutdown')
      await wait(5000)
      p.ctx.movedAt = -Infinity
      await p.ctx.runRow('computer') // the first press: the question is brought back into view
      await wait(200)
      p.ctx.lastLookAt = Date.now()
      p.ctx.answerQuestion(true, { timeStamp: performance.now() }) // the second lands on the yes
      expect(p.ctx.question).not.toBeNull()
      expect(p.ctx.aimed({ timeStamp: performance.now() })).toBe(false)
      expect(sent(p.ctx)).toBe(0)
      p.ctx.answerQuestion(false)
      await done
    })

    /** The phone's tab bar, `height` px of the window. */
    const tabBar = (height: () => number) => {
      const bar = document.body.appendChild(Object.assign(document.createElement('nav'), { className: 'app-tab-bar__tabs' }))
      bar.getBoundingClientRect = () => ({ height: height(), top: document.documentElement.clientHeight - height() }) as DOMRect
      return bar
    }

    describe('KAN-15384: the keyboard closes under the question', () => {
      let bar: HTMLElement
      let width = 390
      let coarse = true
      beforeEach(() => {
        bar = tabBar(() => 65)
        width = 390
        coarse = true
        vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)' && coarse }))
        vi.stubGlobal('innerHeight', 384)
        Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, get: () => width })
      })
      /** What a finger does: how many are left on the glass after it. */
      const finger = (type: string, left: number) => window.dispatchEvent(Object.assign(new Event(type), { touches: Array(left) }))
      afterEach(() => {
        delete (document.documentElement as any).clientWidth
        bar.remove()
        vi.unstubAllGlobals()
      })

      let mounted: any
      afterEach(() => {
        if (!mounted.closed) (System as any).options.beforeDestroy.at(-1).call(mounted)
      })

      async function phone (scale = 1, beforeOpening?: () => void) {
        const view = Object.assign(new EventTarget(), { height: 384, scale })
        vi.stubGlobal('visualViewport', view)
        const { ctx } = printerPage()
        mounted = ctx
        ctx.watchNavigation = ctx.endWaitsOnStop = vi.fn()
        ;(System as any).options.mounted.at(-1).call(ctx)
        beforeOpening?.()
        const ask = {
          ...box(),
          top: 100,
          getBoundingClientRect: vi.fn((): { top: number, bottom: number } => ({ top: ask.top, bottom: ask.top + ask.offsetHeight }))
        }
        ask.scrollIntoView.mockImplementation(({ block }) => { ask.top = block === 'start' ? 8 : 100 })
        ctx.$refs.ask = ask
        ctx.$refs.yesButton = { getBoundingClientRect: vi.fn(() => ({ left: 100, top: 550, width: 120, height: 44 })) }
        ctx.runRow('computer')
        await wait(1000)
        vi.stubGlobal('innerHeight', 714)
        view.height = 714
        const resize = () => view.dispatchEvent(new Event('resize'))
        return { ctx, ask, view, resize }
      }

      it('takes the bars from where they are, also while the keyboard shortens the window', async () => {
        const { ctx, ask, resize } = await phone()
        expect(ask.style.scrollMarginBottom).toBe('73px')
        expect(ask.style.setProperty).toHaveBeenLastCalledWith('--sys-bar', '65px')
        expect(ctx.questionTall).toBe(false)
        // Safari's own toolbar slid away: the bar went down with the page's end.
        bar.getBoundingClientRect = () => ({ height: 65, top: 689 }) as DOMRect
        resize()
        expect(ask.style.scrollMarginBottom).toBe('73px')
        ctx.answerQuestion(false)
      })

      it('moves the page once, when a whole row of changes has come to rest, and the yes waits again', async () => {
        const { ctx, ask, resize } = await phone()
        for (const top of [300, 340, 386]) {
          ask.top = top
          resize()
          await wait(200)
        }
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(1)
        await wait(300)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(2)
        expect(ctx.yesReady).toBe(false)
        expect(ctx.aimed({ timeStamp: performance.now() })).toBe(false)
        ctx.answerQuestion(true)
        expect(ctx.question).not.toBeNull()
        await wait(2000)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(2)
        expect(ctx.yesReady).toBe(true)
        // Whole already: nothing moves, and the yes doesn't wait again.
        resize()
        await wait(600)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(2)
        expect(ctx.yesReady).toBe(true)
        ctx.answerQuestion(false)
      })

      it('also when nothing says so: rows above it came late and pushed it under the bar', async () => {
        const { ctx, ask } = await phone()
        ask.top = 430
        await wait(500)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(2)
        ask.top = 440
        await wait(500)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(3)
        ctx.answerQuestion(false)
      })

      it('gives up after one go where the page cannot be moved any further', async () => {
        const { ctx, ask } = await phone()
        ask.scrollIntoView.mockImplementation(() => {})
        vi.stubGlobal('scrollBy', vi.fn())
        ask.top = 430
        await wait(5000)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(2)
        expect(ctx.yesReady).toBe(true)
        ctx.answerQuestion(false)
      })

      it('every turn of the phone, there and back and again', async () => {
        const { ctx, ask } = await phone()
        let times = 1
        for (const [w, top] of [[844, 486], [390, 454], [844, 486], [390, 454]]) {
          width = w
          ask.top = top
          await wait(500)
          expect(ask.scrollIntoView).toHaveBeenCalledTimes(++times)
        }
        ctx.answerQuestion(false)
      })

      it.each([
        ['under the tab bar', 454, 232, 45],
        ['under the top bar', -30, 232, -38],
        ['too tall: its start', 60, 800, 52],
        ['whole already', 200, 232, 0]
      ])('moves the rest itself where Safari leaves the bars out: %s', async (_where, top, height, rest) => {
        const scrollBy = vi.fn()
        vi.stubGlobal('scrollBy', scrollBy)
        const { ctx, ask } = await phone()
        // Safari: inside the window already, so it does nothing.
        ask.scrollIntoView.mockImplementation(() => {})
        scrollBy.mockImplementation(({ top: by }) => { ask.top -= by })
        ask.top = top
        ask.offsetHeight = height
        await wait(500)
        expect(scrollBy.mock.calls).toEqual(rest ? [[{ top: rest, behavior: 'instant' }]] : [])
        if (rest) expect(ctx.aimed({ timeStamp: performance.now() })).toBe(false)
        await wait(2000)
        expect(scrollBy).toHaveBeenCalledTimes(rest ? 1 : 0)
        ctx.answerQuestion(false)
      })

      it('the safe answer counts at once, also right after the page moved', async () => {
        const { ctx, ask } = await phone()
        ask.top = 430
        await wait(500)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(2)
        ctx.answerQuestion(false)
        expect(ctx.question).toBeNull()
      })

      const byHand: Record<string, () => void> = {
        touchmove: () => { finger('touchmove', 1); finger('touchend', 0) },
        wheel: () => { window.dispatchEvent(new Event('wheel')) },
        PageDown: () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown' })) },
        Tab: () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' })) }
      }
      it.each(Object.keys(byHand))('after %s the page stays where the person left it, until the phone turns', async what => {
        const { ctx, ask, resize } = await phone()
        byHand[what]()
        ask.top = 425
        resize()
        await wait(3000)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(1)
        width = 844
        ask.offsetHeight = 800
        await wait(500)
        expect(ask.scrollIntoView).toHaveBeenLastCalledWith({ block: 'start', behavior: 'instant' })
        await wait(3000)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(2)
        ctx.answerQuestion(false)
      })

      it('at a computer the page is never moved after the opening: by the scroll bar, a search in the page, a resize', async () => {
        const { ctx, ask, resize } = await phone()
        coarse = false
        for (const top of [430, -200, 600]) {
          ask.top = top
          resize()
          await wait(1500)
        }
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(1)
        expect(ctx.yesReady).toBe(true)
        ctx.answerQuestion(false)
      })

      it('never moves the page under a finger, nor before its tap has landed', async () => {
        const { ctx, ask } = await phone()
        finger('touchstart', 1)
        ask.top = 430
        await wait(2000)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(1)
        finger('touchend', 0)
        await wait(200)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(1)
        await wait(200)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(2)
        ctx.answerQuestion(false)
      })

      it('waits for both fingers, including one already down when the question opened', async () => {
        const { ctx, ask } = await phone(1, () => finger('touchstart', 1))
        ask.top = 425
        await wait(500)
        expect(ask.scrollIntoView).not.toHaveBeenCalled()
        finger('touchstart', 2)
        finger('touchend', 1)
        await wait(500)
        expect(ask.scrollIntoView).not.toHaveBeenCalled()
        finger('touchcancel', 0)
        await wait(200)
        expect(ask.scrollIntoView).not.toHaveBeenCalled()
        await wait(200)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(1)
        ctx.answerQuestion(false)
        finger('touchstart', 1)
        expect(ctx.fingerDown).toBe(true)
        ;(System as any).options.beforeDestroy.at(-1).call(ctx)
        finger('touchend', 0)
        expect(ctx.fingerDown).toBe(true)
      })

      it('leaves a scroll without touch alone after a quiet second, until the width changes', async () => {
        const { ctx, ask } = await phone()
        let scroll = 0
        const move = (by: number) => {
          ask.top -= by
          vi.stubGlobal('scrollY', scroll += by)
          window.dispatchEvent(new Event('scroll'))
        }
        // A late row, then a scroll while the layout is settling.
        ask.top += 10
        await wait(200)
        move(200)
        ask.scrollIntoView.mockImplementation(() => move(ask.top - 100))
        await wait(1600)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(2)
        move(200)
        await wait(1500)
        ask.top -= 20
        await wait(500)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(2)
        width = 844
        await wait(500)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(3)
        ctx.answerQuestion(false)
      })

      it('waits again when a taller bar shifts the sticky answers by just four pixels without a resize', async () => {
        const { ctx, ask } = await phone()
        ask.offsetHeight = 800
        await wait(1500)
        expect(ctx.yesReady).toBe(true)
        bar.getBoundingClientRect = () => ({ height: 69, top: 645 }) as DOMRect
        await wait(500)
        expect(ask.style.setProperty).toHaveBeenLastCalledWith('--sys-bar', '69px')
        ctx.answerQuestion(true)
        expect(ctx.question).not.toBeNull()
        await wait(600)
        expect(ctx.yesReady).toBe(true)
        ctx.answerQuestion(false)
      })

      it('measures the bars while zoomed without scrolling, even on opening or showing again', async () => {
        const { ctx, ask, view, resize } = await phone(2)
        expect(ask.scrollIntoView).not.toHaveBeenCalled()
        ask.top = 425
        bar.getBoundingClientRect = () => ({ height: 74, top: 640 }) as DOMRect
        resize()
        expect(ask.style.setProperty).toHaveBeenLastCalledWith('--sys-bar', '74px')
        await wait(1000)
        ctx.showQuestion()
        expect(ask.scrollIntoView).not.toHaveBeenCalled()
        expect(ctx.yesReady).toBe(true)
        ctx.$refs.yesButton.getBoundingClientRect.mockReturnValue({ left: 100, top: 500, width: 120, height: 44 })
        await wait(100)
        expect(ctx.yesReady).toBe(false)
        view.scale = 1
        await wait(200)
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(1)
        ctx.answerQuestion(false)
      })

      it.each(['question', 'page'])('removes the listeners and looks no more when the %s closes', async closed => {
        const { ctx, ask, resize, view } = await phone()
        const remove = vi.spyOn(view, 'removeEventListener')
        resize()
        if (closed === 'page') (System as any).options.beforeDestroy.at(-1).call(ctx)
        else ctx.answerQuestion(false)
        expect(remove).toHaveBeenCalledWith('resize', ctx.onWindowResized)
        expect(vi.getTimerCount()).toBe(0)
        ask.style.setProperty.mockClear()
        ask.top = 430
        resize()
        window.dispatchEvent(new Event('resize'))
        await wait(1000)
        expect(ask.style.setProperty).not.toHaveBeenCalled()
        expect(ask.scrollIntoView).toHaveBeenCalledTimes(1)
      })
    })

    it('the bar is measured again when the window changes under an open question, and then the yes waits a moment', async () => {
      const p = printerPage()
      p.reports(PRINT())
      const ask = box()
      p.ctx.$refs.ask = ask
      let height = 60
      const bar = tabBar(() => height)
      const done = p.ctx.runRow('shutdown')
      await wait(5000)
      expect(ask.style.setProperty).toHaveBeenLastCalledWith('--sys-bar', '60px')
      height = 90
      window.dispatchEvent(new Event('resize'))
      expect(ask.style.setProperty).toHaveBeenLastCalledWith('--sys-bar', '90px')
      p.ctx.answerQuestion(true, { timeStamp: performance.now() })
      expect(p.ctx.question).not.toBeNull()
      expect(ask.scrollIntoView).toHaveBeenCalledTimes(1) // nothing is scrolled for it
      // The tab bar is drawn a moment after the window has turned.
      height = 0
      await wait(400)
      expect(ask.style.setProperty).toHaveBeenLastCalledWith('--sys-bar', '0px')
      p.ctx.answerQuestion(false)
      await done
      height = 70
      window.dispatchEvent(new Event('resize'))
      await wait(400)
      expect(ask.style.setProperty).toHaveBeenLastCalledWith('--sys-bar', '0px')
      bar.remove()
    })

    it('where nothing has to be scrolled, the yes does not wait again', async () => {
      const p = printerPage()
      p.reports(PRINT())
      p.ctx.$refs.ask = { ...box(), getBoundingClientRect: () => ({ top: 100 }) }
      const done = p.ctx.runRow('shutdown')
      await wait(5000)
      p.ctx.movedAt = -Infinity
      await p.ctx.runRow('computer')
      expect(p.ctx.aimed({ timeStamp: performance.now() })).toBe(true)
      p.ctx.answerQuestion(false)
      await done
    })

    it('one taller than the screen is marked, for the soft edge above its answers', async () => {
      const p = printerPage()
      p.reports(PRINT())
      p.ctx.$refs.ask = box(5000)
      const done = p.ctx.runRow('computer')
      await wait(0)
      expect(p.ctx.questionTall).toBe(true)
      p.ctx.answerQuestion(false)
      await done
      p.ctx.$refs.ask = box()
      const again = p.ctx.runRow('computer')
      await wait(0)
      expect(p.ctx.questionTall).toBe(false)
      p.ctx.answerQuestion(false)
      await again
    })

    /** An open question whose yes lies where `at.y` says; `press` is a tap on it, now. */
    async function open () {
      const p = printerPage()
      p.reports(PRINT())
      const at = { y: 600 }
      const ask = box()
      p.ctx.$refs.ask = ask
      p.ctx.$refs.yesButton = { getBoundingClientRect: () => ({ left: 100, top: at.y, width: 200, height: 44 }) }
      const done = p.ctx.runRow('computer')
      await wait(5000)
      const press = () => { p.ctx.lastLookAt = Date.now(); p.ctx.answerQuestion(true, { timeStamp: performance.now() }) }
      return { p, at, ask, press, done }
    }

    it.each([['resize', () => window], ['scroll', () => window]] as const)('a yes that has moved on the screen waits a moment again (%s): the browser hid its toolbar', async (event, target) => {
      const { p, at, press, done } = await open()
      at.y += 50
      target().dispatchEvent(new Event(event))
      await wait(100)
      press()
      expect(p.ctx.question).not.toBeNull()
      expect(sent(p.ctx)).toBe(0)
      await wait(600)
      press()
      expect(p.ctx.question).toBeNull()
      await done
    })

    it('small steps add up: a toolbar that slides, or a slow scroll', async () => {
      const { p, at, press, done } = await open()
      for (let step = 0; step < 10; step++) {
        at.y += 3
        window.dispatchEvent(new Event('scroll'))
        await wait(16)
      }
      await wait(100)
      press()
      expect(p.ctx.question).not.toBeNull()
      expect(sent(p.ctx)).toBe(0)
      await wait(600)
      press()
      await done
      expect(sent(p.ctx)).toBe(1)
    })

    it('so does one that moved without a word of it: it is looked at before the press counts', async () => {
      const { p, at, press, done } = await open()
      at.y += 50
      press()
      expect(p.ctx.question).not.toBeNull()
      await wait(700)
      press()
      await done
      expect(sent(p.ctx)).toBe(1)
    })

    it('KAN-15204: rows drawn around the question move the yes 2 s before the press: the first press is taken', async () => {
      const { p, at, press, done } = await open()
      at.y += 50
      await wait(2000)
      expect(p.ctx.yesReady).toBe(true)
      press()
      expect(p.ctx.question).toBeNull()
      await done
      expect(sent(p.ctx)).toBe(1)
    })

    it('KAN-15204: a move 200 ms before the press: nothing is sent, the yes looks not ready, and is ready 600 ms after the move', async () => {
      const { p, at, press, done } = await open()
      at.y += 50
      await wait(200)
      expect(p.ctx.yesReady).toBe(false)
      press()
      expect(p.ctx.question).not.toBeNull()
      expect(sent(p.ctx)).toBe(0)
      expect(p.ctx.yesReady).toBe(false)
      await wait(400)
      expect(p.ctx.yesReady).toBe(false)
      await wait(100)
      expect(p.ctx.yesReady).toBe(true)
      press()
      await done
      expect(sent(p.ctx)).toBe(1)
    })

    it('KAN-15204: the yes looks not ready for the wait after its question appears, and the looks end with the question', async () => {
      const p = printerPage()
      p.reports(PRINT())
      p.ctx.$refs.ask = box()
      p.ctx.$refs.yesButton = { getBoundingClientRect: vi.fn(() => ({ left: 100, top: 600, width: 200, height: 44 })) }
      const done = p.ctx.runRow('computer')
      await wait(500)
      expect(p.ctx.yesReady).toBe(false)
      await wait(200)
      expect(p.ctx.yesReady).toBe(true)
      p.ctx.answerQuestion(false)
      await done
      expect(p.ctx.yesLookTimer).toBe(0)
      expect(p.ctx.yesReady).toBe(false)
      const looks = p.ctx.$refs.yesButton.getBoundingClientRect.mock.calls.length
      await wait(1000)
      expect(p.ctx.$refs.yesButton.getBoundingClientRect.mock.calls.length).toBe(looks)
    })

    it('KAN-15204: a hidden page is not looked at; back in view, the yes is taken where it is and waits again', async () => {
      const { p, press, done } = await open()
      const look = vi.fn(() => ({ left: 100, top: 600, width: 200, height: 44 }))
      p.ctx.$refs.yesButton = { getBoundingClientRect: look }
      let isHidden = true
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => isHidden })
      await wait(500)
      expect(look).not.toHaveBeenCalled()
      expect(p.ctx.yesReady).toBe(false)
      isHidden = false
      await wait(100)
      expect(look).toHaveBeenCalled()
      expect(p.ctx.yesReady).toBe(false)
      press()
      expect(sent(p.ctx)).toBe(0)
      await wait(600)
      expect(p.ctx.yesReady).toBe(true)
      delete (document as any).hidden
      press()
      await done
      expect(sent(p.ctx)).toBe(1)
    })

    it('KAN-15204: a move seen by the scroll listener makes the yes look not ready at once, not first at the next look', async () => {
      const { p, at, done } = await open()
      expect(p.ctx.yesReady).toBe(true)
      at.y += 50
      window.dispatchEvent(new Event('scroll'))
      expect(p.ctx.yesReady).toBe(false)
      p.ctx.answerQuestion(false)
      await done
    })

    it('KAN-15204: a press on a page back in view before its next look takes that look first, and waits', async () => {
      const { p, press, done } = await open()
      let isHidden = true
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => isHidden })
      await wait(200)
      expect(p.ctx.yesAway).toBe(true)
      isHidden = false
      press()
      expect(p.ctx.question).not.toBeNull()
      expect(sent(p.ctx)).toBe(0)
      expect(p.ctx.yesReady).toBe(false)
      delete (document as any).hidden
      await wait(700)
      expect(p.ctx.yesReady).toBe(true)
      press()
      await done
      expect(sent(p.ctx)).toBe(1)
    })

    it('and one whose question became taller than the screen by the height of the window alone', async () => {
      const { p, ask, press, done } = await open()
      ask.offsetHeight = 5000
      window.dispatchEvent(new Event('resize'))
      expect(p.ctx.questionTall).toBe(true)
      press()
      expect(p.ctx.question).not.toBeNull()
      await wait(700)
      press()
      await done
      expect(sent(p.ctx)).toBe(1)
    })

    it('one taller than the screen is scrolled to its start', async () => {
      const p = printerPage()
      p.reports(PRINT())
      const ask = box(5000)
      p.ctx.$refs.ask = ask
      const done = p.ctx.runRow('computer')
      await wait(0)
      expect(ask.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' })
      p.ctx.answerQuestion(false)
      await done
    })

    it.each([0, 700])('the waiting row moves 600 ms after release, even when Yes was held for %i ms', async held => {
      const p = printerPage()
      p.reports(HOT)
      const row = box()
      p.ctx.$el = { querySelector: () => row }
      await under('shutdown', p, () => {
        vi.advanceTimersByTime(1000)
        if (held) p.ctx.onYesDown({ type: 'pointerdown', timeStamp: performance.now() })
      }, held)
      await wait(500)
      expect(row.scrollIntoView).not.toHaveBeenCalled()
      await wait(200)
      expect(row.scrollIntoView).toHaveBeenCalledTimes(1)
      await wait(5000)
      expect(row.scrollIntoView).toHaveBeenCalledTimes(1)
    })
  })

  describe('while the printer is being asked (follow-up)', () => {
    async function waiting () {
      const p = printerPage()
      p.reports(HOT)
      await under('shutdown', p, () => {})
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
      return p
    }

    it('a cool printer is not switched off while another yes is being checked', async () => {
      const p = await waiting()
      p.ctx.checking = true
      p.reports({ extruder: { temperature: 30, target: 0 } })
      await wait(5000)
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
      p.ctx.checking = false
      await wait(2000)
      expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
    })

    it('nor when that check began while the wait was asking', async () => {
      const p = await waiting()
      let answer: (heard: boolean) => void = () => {}
      p.ctx.lineAnswers = () => new Promise<boolean>(resolve => { answer = resolve })
      p.reports({ extruder: { temperature: 30, target: 0 } })
      await wait(1000)
      p.ctx.checking = true
      answer(true)
      await wait(0)
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
    })

    it('a yes lapses by the wall clock too, which runs on while the press clock stands still', async () => {
      const p = printerPage()
      let answer: (heard: boolean) => void = () => {}
      p.ctx.lineAnswers = () => new Promise<boolean>(resolve => { answer = resolve })
      const done = p.ctx.runRow('computer')
      yes(p.ctx)
      await wait(0)
      vi.setSystemTime(Date.now() + 60_000)
      answer(true)
      await done
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual([ANSWER_TOO_LATE])
    })
  })

  describe('the page stood still under the question', () => {
    const jump = (ms: number) => vi.setSystemTime(Date.now() + ms)

    it.each(ROWS)('%s: a phone wakes, and the question is called off at the next look', async row => {
      const p = printerPage()
      p.reports(PRINT())
      const done = p.ctx.runRow(row)
      await wait(3_000)
      jump(60_000)
      await wait(1_000)
      expect(p.ctx.question).toBeNull()
      await done
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual(['The page was asleep, so nothing was sent. Press it again.'])
    })

    it('a yes that comes before that look is none', async () => {
      const p = printerPage()
      p.ctx.isMobileUserAgent = false
      const done = p.ctx.runRow('computer')
      await wait(3_000)
      jump(60_000)
      p.ctx.answerQuestion(true)
      await done
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual(['The page was in the background, so nothing was sent. Press it again.'])
    })

    it('a short stop, or a long look at the question, is no such thing', async () => {
      const p = printerPage()
      const done = p.ctx.runRow('computer')
      await wait(600_000)
      jump(3_000)
      p.ctx.answerQuestion(true)
      await done
      expect(p.ctx.hostReboot).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  it('what came before the printer reports by itself is not known yet', () => {
    const p = printerPage()
    Object.assign(p.socket, { acceptingNotifications: false })
    p.reports({ extruder: { temperature: 210, target: 0 } })
    p.ctx.runRow('computer')
    expect(p.ctx.question.text).toContain(UNKNOWN_PRINT_WARNING)
    expect(p.ctx.question.text).toContain(RESTART_WORDS.unseen)
    expect(p.ctx.question.text).not.toContain('210')
    p.ctx.answerQuestion(false)
  })

  it.each(['klipper', 'boards'] as const)('%s: a heat that can no longer be read at the yes sends nothing', async row => {
    for (const status of [PRINT(), MOVES]) {
      vi.mocked(EventBus.bus.$emit).mockClear()
      const p = printerPage()
      p.reports(status)
      await under(row, p, () => { p.printer.heater_bed = {} })
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual([RESTART_WORDS.unseenNow])
    }
  })

  describe('"Shut down now" on a printer that is only hot', () => {
    async function hotWait () {
      const p = printerPage()
      p.reports(HOT)
      await under('shutdown', p, () => {})
      expect(p.ctx.runs.shutdown.phase).toBe('cooling')
      return p
    }

    it('asks once more, names the nozzle and its fan, and does not call it busy', async () => {
      const p = await hotWait()
      const done = p.ctx.shutdownNow()
      expect(p.ctx.question?.text).toBe('The nozzle is still at 230 °C. Its cooling fan can stop when the printer shuts down.')
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
      yes(p.ctx)
      await done
      expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
    })

    it('goes off by itself once it is cool, and asks nothing for that', async () => {
      const p = await hotWait()
      p.reports({ extruder: { temperature: 24 } })
      await wait(1_000)
      expect(p.ctx.question).toBeNull()
      expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
    })
  })

  describe('a press where the rows have just moved', () => {
    /** What the page tells of its rows, and what it does when that changes. */
    const rows = (ctx: any) => (computed.rowsNow as any).get.call(ctx)
    const press = (at: number) => ({ timeStamp: at })

    it('takes none for 600 ms, by the time it was made, then takes one', () => {
      const p = printerPage()
      vi.advanceTimersByTime(5_000)
      expect(p.ctx.aimed(press(performance.now()))).toBe(true)
      p.ctx.onRowsMoved()
      const moved = performance.now()
      vi.advanceTimersByTime(5_000)
      // A busy page gets to them late.
      expect(p.ctx.aimed(press(moved - 50))).toBe(false)
      expect(p.ctx.aimed(press(moved + 200))).toBe(false)
      expect(p.ctx.aimed(press(moved + 700))).toBe(true)
    })

    it('they move when a question comes or goes, a line comes or changes, and Advanced opens; not with each degree', async () => {
      const p = printerPage()
      Object.defineProperty(p.ctx, 'layout', { get: () => computed.layout.get.call({ canControlHost: true }) })
      p.ctx.advancedOpen = false
      const seen = [rows(p.ctx)]
      const moved = () => { seen.push(rows(p.ctx)); return seen.at(-1) !== seen.at(-2) }
      p.reports(HOT)
      expect(moved()).toBe(false)
      const done = p.ctx.runRow('shutdown')
      expect(moved()).toBe(true)
      yes(p.ctx)
      expect(moved()).toBe(true)
      await done
      expect(moved()).toBe(true)
      p.reports({ extruder: { temperature: 180 } })
      await wait(1_000)
      expect(p.ctx.runs.shutdown.title).toContain('180')
      expect(moved()).toBe(false)
      p.ctx.advancedOpen = true
      expect(moved()).toBe(true)
      p.ctx.untrack('shutdown')
    })
  })

  describe('a shut down that waits, and a change of mind', () => {
    async function hotWait () {
      const p = printerPage()
      p.reports(HOT)
      await under('shutdown', p, () => {})
      return p
    }
    const COLD = { extruder: { temperature: 24, target: 0 } }

    it('nothing goes off while another question stands; on its no the wait goes on', async () => {
      const p = await hotWait()
      const done = p.ctx.runRow('computer')
      p.reports(COLD)
      await wait(5_000)
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
      p.ctx.answerQuestion(false)
      await done
      await wait(1_000)
      expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
    })

    it.each([true, false])('the yes to Restart ends the wait first, whether the restart is taken or not (%s)', async taken => {
      const p = await hotWait()
      if (!taken) p.ctx.hostReboot = vi.fn((refused: any) => refused({ code: 403 }))
      const done = p.ctx.runRow('computer')
      yes(p.ctx)
      await done
      expect(p.ctx.hostReboot).toHaveBeenCalledTimes(1)
      expect(p.ctx.coolingFor).toBeNull()
      expect(p.ctx.runs.shutdown).toMatchObject({ phase: 'failed', title: 'Not switched off', line: "You chose Restart, so Walnut wasn't shut down." })
      p.reports(COLD)
      await wait(60_000)
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
    })

    it('"Keep it on" calls the wait off', async () => {
      const p = await hotWait()
      p.ctx.keepItOn()
      expect(p.ctx.runs.shutdown).toMatchObject({ phase: 'failed', title: 'Not switched off', line: 'You called it off, so Walnut stays on.' })
      p.reports(COLD)
      await wait(60_000)
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
    })

    it('takes "Shut down now?" with it, without another word', async () => {
      const p = await hotWait()
      const done = p.ctx.shutdownNow()
      p.ctx.keepItOn()
      expect(p.ctx.question).toBeNull()
      await done
      expect(words()).toEqual([])
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
      expect(p.ctx.runs.shutdown.line).toBe(RESTART_WORDS.calledOff('Walnut'))
    })

    it('a printer that was asked already may be going off: it says that', async () => {
      const p = await hotWait()
      p.ctx.shutdownAsking = true
      p.ctx.keepItOn()
      expect(p.ctx.runs.shutdown.line).toBe(RESTART_WORDS.askedAlready('Walnut'))
    })
  })

  it('a heater that is set again while the printer cools ends the wait, with a word', async () => {
    const p = printerPage()
    p.reports({ extruder: { temperature: 230, target: 230 } })
    await under('shutdown', p, () => {})
    // Told to turn off, it still shows as set for a moment: that is no change of mind.
    await wait(2_000)
    expect(p.ctx.runs.shutdown.phase).toBe('cooling')
    p.reports({ extruder: { temperature: 200, target: 0 } })
    await wait(1_000)
    p.reports({ extruder: { temperature: 200, target: 230 } })
    await wait(1_000)
    expect(p.ctx.runs.shutdown).toMatchObject({ phase: 'failed', title: 'Not switched off', line: "A heater was set again, so Walnut wasn't shut down. Press Shut down again if you still want to." })
    p.reports({ extruder: { temperature: 24, target: 0 } })
    await wait(60_000)
    expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
  })

  it('what a print that was told to stop still heats is not that', async () => {
    const p = printerPage()
    p.reports({ ...PRINT(), extruder: { temperature: 40, target: 0 }, heater_bed: { temperature: 60, target: 0 } })
    await under('shutdown', p, () => {})
    await wait(1_000)
    p.reports({ extruder: { temperature: 60, target: 220 } })
    await wait(1_000)
    expect(p.ctx.runs.shutdown.phase).toBe('cooling')
    p.ctx.untrack('shutdown')
  })

  describe('what a question to restart or shut down says beforehand', () => {
    const asked = (row: Row, status: Record<string, object>, change: (p: any) => void = () => {}) => {
      const p = printerPage()
      p.reports(status)
      change(p)
      p.ctx.runRow(row)
      const text = p.ctx.question.text as string
      p.ctx.answerQuestion(false)
      return text
    }
    const KEEP_OPEN = 'Keep this page open until Walnut has shut down.'

    it('to keep the page open, whenever the shut down will wait', () => {
      for (const status of [PRINT(), HOT, HEATS, LOADS]) expect(asked('shutdown', status)).toContain(KEEP_OPEN)
      for (const status of [{}, MOVES]) expect(asked('shutdown', status)).not.toContain(KEEP_OPEN)
      const halted = (p: any) => { p.info.klippy_state = 'shutdown'; p.printer.readingsStale = true }
      expect(asked('shutdown', PRINT(), halted)).not.toContain(KEEP_OPEN)
    })

    it.each(HOST)('%s: that the fan can stop, where the heat is not seen', row => {
      expect(asked(row, PRINT(), p => { p.info.klippy_state = 'shutdown' })).toContain("Control can't see how hot it is. It may still be hot. If it is, its cooling fan can stop.")
    })

    it.each(['computer', 'klipper', 'boards'] as const)('%s: that the nozzle is being heated, before it is hot', row => {
      const what = row === 'computer' ? 'the printer' : 'Klipper'
      const starting = { ...PRINT(), extruder: { temperature: 35, target: 200 } }
      expect(asked(row, starting)).toContain(`The nozzle is heating to 200 °C. Its cooling fan can stop while ${what} restarts.`)
      expect(asked(row, HEATS)).toContain('The nozzle is heating to 230 °C.')
    })
  })

  it.each([['klipper', 'restartKlippy'], ['boards', 'firmwareRestartKlippy']] as const)('%s asked for from elsewhere always asks here, also at rest, with its row in sight', async (row, sends) => {
    const p = printerPage()
    p.ctx.advancedOpen = false
    askOnSystemPage(row, 'walnut')
    p.ctx.onAskedElsewhere()
    expect(p.ctx.advancedOpen).toBe(true)
    expect(p.ctx.question?.text).toBe('Klipper reloads its settings.')
    expect(p.ctx[sends]).not.toHaveBeenCalled()
    yes(p.ctx)
    await wait(0)
    expect(p.ctx[sends]).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['klipper', 'Klipper is starting', (p: any) => { p.info.klippy_state = 'startup' }],
    ['boards', 'Klipper is starting', (p: any) => { p.info.klippy_state = 'startup' }],
    ['klipper', 'what is held is from before', (p: any) => { p.printer.readingsStale = true }],
    ['boards', 'no print state has arrived', (p: any) => { p.printer.print_stats = { state: '', filename: '' } }]
  ] as const)('KAN-15204: %s led there while %s: the question says a print would be lost', (row, _, unknown) => {
    const p = printerPage()
    unknown(p)
    askOnSystemPage(row, 'walnut')
    p.ctx.onAskedElsewhere()
    expect(p.ctx.question?.text).toContain(UNKNOWN_PRINT_WARNING)
    p.ctx.answerQuestion(false)
    expect(sent(p.ctx)).toBe(0)
  })

  it('KAN-15204: asked for before the printer had a name: the question opens and says "this printer"', () => {
    const p = printerPage()
    open.slug = null
    p.ctx.$store.getters['config/getDisplayName'] = 'Muon3D'
    Object.defineProperty(p.ctx, 'questionName', { get: () => computed.questionName.get.call(p.ctx), configurable: true })
    askOnSystemPage('klipper', null, Date.now(), AT)
    p.ctx.onAskedElsewhere()
    expect(p.ctx.question?.title).toBe('Restart Klipper on this printer?')
    // Only the question's words: the page's header and its other lines keep the name they have always shown.
    expect(computed.printerName.get.call(p.ctx)).not.toBe('this printer')
    p.ctx.answerQuestion(false)
    expect(sent(p.ctx)).toBe(0)
  })

  describe('the last look before something goes out', () => {
    /** The printer answers after `ms`, or never. */
    const answers = (p: any, ms: number | null) => {
      p.ctx.lineAnswers = methods.lineAnswers.bind(p.ctx)
      vi.mocked(SocketActions.serverAnswers).mockImplementation(() => new Promise(resolve => { if (ms !== null) setTimeout(() => resolve({}), ms) }))
    }
    afterEach(() => {
      vi.mocked(SocketActions.serverAnswers).mockReset()
      stopWatching()
      // An install that one test followed is none of the next one's.
      updateWatch.remembered = null
      localStorage.clear()
    })

    it.each(ROWS)('%s: a yes into a line that is dead lapses 3 s after the press, and nothing goes out when it comes back', async row => {
      const p = printerPage()
      p.reports(PRINT())
      answers(p, 5_000)
      p.ctx.runRow(row)
      yes(p.ctx)
      await wait(2_900)
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual([])
      await wait(200)
      expect(words()).toEqual([RESTART_WORDS.unreachable('Walnut')])
      await wait(60_000)
      expect(sent(p.ctx)).toBe(0)
    })

    it('the 3 s count from the press, not from when a busy page got to it', async () => {
      const p = printerPage()
      answers(p, 1_500)
      p.ctx.runRow('computer')
      await wait(5_000)
      p.ctx.answerQuestion(true, { timeStamp: performance.now() - 2_000 })
      await wait(1_600)
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual([RESTART_WORDS.unreachable('Walnut')])
    })

    it.each(ROWS)('%s: a line that answers in time gets it, once', async row => {
      const p = printerPage()
      p.reports(PRINT())
      answers(p, 800)
      p.ctx.runRow(row)
      yes(p.ctx)
      await wait(700)
      expect(sent(p.ctx)).toBe(0)
      // Pressed again meanwhile: the first press is still on its way.
      await p.ctx.runRow(row)
      expect(p.ctx.question).toBeNull()
      await wait(200)
      expect(row === 'shutdown' ? cancels() : sent(p.ctx)).toBe(1)
      p.ctx.untrack('shutdown')
    })

    it.each(['klipper', 'boards'] as const)('%s at rest asks nothing, but has the same look', async row => {
      const p = printerPage()
      answers(p, null)
      p.ctx.runRow(row)
      await wait(3_100)
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual([RESTART_WORDS.unreachable('Walnut')])
    })

    it.each([
      ['a stop is pressed', (p: any) => { p.ctx.stopCount++ }, RESTART_WORDS.stoppedNotSent],
      ['the printer stops', () => hearsShutdown(), RESTART_WORDS.hasStoppedNotRestarted('Walnut')],
      ['something starts', (p: any) => p.reports(LOADS), RESTART_WORDS.startedSomething],
      ['another printer is opened', (p: any) => { p.ctx.printerName = 'Boxwood'; openBoxwood(p.ctx) }, RESTART_WORDS.notSent('Walnut', 'Boxwood')],
      ['the page is closed', (p: any) => (System as any).options.beforeDestroy.at(-1).call(p.ctx), RESTART_WORDS.pageClosed]
    ])('between the yes and that answer %s: nothing is sent, in words', async (_, happens, line) => {
      const p = printerPage()
      answers(p, 800)
      p.ctx.runRow('computer')
      yes(p.ctx)
      await wait(300)
      happens(p)
      await wait(1_000)
      expect(sent(p.ctx)).toBe(0)
      expect(words()).toEqual([line])
    })

    it('a wait that is over sends nothing into a dead line, tries again, and sends once', async () => {
      const p = printerPage()
      p.reports(HOT)
      await under('shutdown', p, () => {})
      answers(p, null)
      p.reports({ extruder: { temperature: 24 } })
      await wait(10_000)
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
      expect(p.ctx.runs.shutdown.phase).toBe('cooling')
      answers(p, 100)
      await wait(10_000)
      expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
    })

    describe('whether an update is being written', () => {
      const SENTENCE = 'An update is being installed. Shutting down stops it, and it has to start again later.'
      const INSTALLING = { status: 200, data: { state: 'installing' } }
      /** What the printer says of it, each time it is asked. */
      const updates = (...said: Array<object | null>) => {
        const get = vi.fn(() => {
          const next = said.length > 1 ? said.shift()! : said[0]
          return next ? Promise.resolve(next) : new Promise(() => {})
        })
        watchUpdates('walnut', get as any)
        return get
      }
      const IDLE = { status: 200, data: { state: 'idle' } }
      async function cooled (...said: Array<object | null>) {
        const get = updates(...said)
        await wait(0)
        const p = printerPage()
        p.reports(HOT)
        await under('shutdown', p, () => {})
        const before = get.mock.calls.length
        p.reports({ extruder: { temperature: 24 } })
        await wait(1_000)
        expect(get.mock.calls.length).toBeGreaterThan(before)
        return p
      }

      it('at the end of the wait it is looked at anew: found, it asks with the sentence; the yes sends', async () => {
        // On opening the page, at the question, at its yes; then right before the end.
        const p = await cooled(IDLE, IDLE, IDLE, INSTALLING)
        expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
        expect(p.ctx.question?.text).toBe(SENTENCE)
        await wait(5_000)
        expect(p.ctx.runs.shutdown.phase).toBe('cooling')
        yes(p.ctx)
        await wait(0)
        expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
      })

      it('its no ends the wait, and nothing goes off later', async () => {
        const p = await cooled(IDLE, IDLE, IDLE, INSTALLING)
        p.ctx.answerQuestion(false)
        await wait(60_000)
        expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
        expect(p.ctx.runs.shutdown).toMatchObject({ phase: 'failed', title: 'Not switched off', line: RESTART_WORDS.updateStarted('Walnut') })
      })

      it('none: it goes, and nothing more is asked', async () => {
        const p = await cooled(IDLE)
        expect(p.ctx.question).toBeNull()
        expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
      })

      it('a cool printer: found after the yes, it asks again with the sentence', async () => {
        updates(IDLE, IDLE, INSTALLING)
        await wait(0)
        const p = printerPage()
        p.ctx.runRow('shutdown')
        await wait(0)
        expect(p.ctx.question.text).not.toContain(SENTENCE)
        yes(p.ctx)
        await wait(0)
        expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
        expect(p.ctx.question?.text).toContain(SENTENCE)
        yes(p.ctx)
        await wait(0)
        expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
      })

      it('"Shut down now": found after its yes, it asks with the sentence', async () => {
        updates(IDLE, IDLE, IDLE, IDLE, INSTALLING)
        await wait(0)
        const p = printerPage()
        p.reports(HOT)
        await under('shutdown', p, () => {})
        p.ctx.shutdownNow()
        yes(p.ctx, 700)
        await wait(0)
        expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
        expect(p.ctx.question?.text).toBe(SENTENCE)
        yes(p.ctx, 700)
        await wait(0)
        expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
      })

      it('a printer that does not say holds it up for 2 s at the most', async () => {
        updates(IDLE, null)
        await wait(0)
        const p = printerPage()
        p.ctx.runRow('shutdown')
        yes(p.ctx)
        await wait(1_900)
        expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
        await wait(200)
        expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
      })
    })
  })

  it('what was asked for elsewhere for one printer is dropped when another one is open', () => {
    const p = printerPage()
    askOnSystemPage('shutdown', 'boxwood')
    p.ctx.onAskedElsewhere()
    expect(p.ctx.question).toBeNull()
    expect(hostPower.asked).toBeNull()
  })

  it.each([
    ['another name', () => askOnSystemPage('shutdown', 'boxwood')],
    ['another id at the same address', () => { open.slug = null; askOnSystemPage('klipper', null, Date.now(), `${AT}|hazel`) }]
  ])('KAN-15204: asked for a printer of %s: says so, asks and sends nothing, until the next press on a row', async (_, ask) => {
    const p = printerPage()
    ask()
    p.ctx.onAskedElsewhere()
    expect(p.ctx.askedForAnother).toBe(true)
    expect(ANOTHER_PRINTER).toBe('This is another printer now. Nothing was sent. To restart this one, choose Restart here.')
    expect(p.ctx.question).toBeNull()
    expect(sent(p.ctx)).toBe(0)
    p.ctx.runRow('computer')
    expect(p.ctx.askedForAnother).toBe(false)
    p.ctx.answerQuestion(false)
    expect(sent(p.ctx)).toBe(0)
  })

  it('KAN-15204: asked for longer than 10 s ago: says it took too long, asks and sends nothing', () => {
    const p = printerPage()
    askOnSystemPage('klipper', 'walnut', Date.now() - 10_001)
    p.ctx.onAskedElsewhere()
    expect(p.ctx.askedForAnother).toBe(true)
    expect(p.ctx.anotherWords).toBe(ASKED_TOO_LATE)
    expect(ASKED_TOO_LATE).toBe('That took too long. Nothing was sent. Choose Restart again.')
    expect(p.ctx.question).toBeNull()
    expect(sent(p.ctx)).toBe(0)
  })

  it.each([
    ['"Keep it on"', (ctx: any) => ctx.keepItOn()],
    ['"Shut down now"', (ctx: any) => ctx.shutdownNow()],
    ['another printer being opened', (ctx: any) => openBoxwood(ctx)]
  ])('KAN-15204: that sentence is gone after %s', (_, happens) => {
    const p = printerPage()
    p.ctx.askedForAnother = true
    p.ctx.questionAbout = { name: 'Walnut' }
    happens(p.ctx)
    expect(p.ctx.askedForAnother).toBe(false)
  })

  it('KAN-15204: "Shut down … now?" says "this printer" for one with no name of its own', async () => {
    const p = printerPage()
    p.ctx.$store.getters['config/getDisplayName'] = 'Muon3D'
    Object.defineProperty(p.ctx, 'questionName', { get: () => computed.questionName.get.call(p.ctx), configurable: true })
    p.reports({ ...MOVES, ...HOT })
    await under('shutdown', p, () => {})
    const done = p.ctx.shutdownNow()
    expect(p.ctx.question.title).toBe('Shut down this printer now?')
    p.ctx.answerQuestion(false)
    await done
    p.ctx.untrack('shutdown')
  })

  describe('"Shut down now" while the printer cools and is busy', () => {
    async function busyWait () {
      const p = printerPage()
      p.reports({ ...MOVES, ...HOT })
      await under('shutdown', p, () => {})
      expect(p.ctx.runs.shutdown.phase).toBe('cooling')
      return p
    }

    it('asks once more, and the yes switches off', async () => {
      const p = await busyWait()
      const done = p.ctx.shutdownNow()
      expect(p.ctx.question.text).toBe("The printer is busy. What it's doing now stops. The nozzle is still at 230 °C. Its cooling fan can stop when the printer shuts down.")
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
      yes(p.ctx)
      await done
      expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
      await wait(5_000)
      expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
    })

    it('a no goes on waiting, and nothing goes off under the question', async () => {
      const p = await busyWait()
      const done = p.ctx.shutdownNow()
      p.reports({ extruder: { temperature: 24 }, idle_timeout: { state: 'Ready' } })
      await wait(5_000)
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
      p.ctx.answerQuestion(false)
      await done
      await wait(1_000)
      expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
    })

    it.each([
      ['a print starts', (p: any) => p.reports(PRINT()), RESTART_WORDS.otherPrint],
      ['the way to the printer changes', (p: any) => { p.ctx.target = 'walnut over Bluetooth' }, RESTART_WORDS.wayChanged('Walnut')],
      ['the printer stops', () => hearsShutdown(), RESTART_WORDS.hasStoppedNotOff('Walnut')]
    ])('%s under it: the yes sends nothing, and the row says why', async (_, happens, line) => {
      const p = await busyWait()
      const done = p.ctx.shutdownNow()
      happens(p)
      await wait(1_000)
      yes(p.ctx)
      await done
      expect(p.ctx.runs.shutdown).toMatchObject({ phase: 'failed', line })
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
      expect(p.ctx.sendGcode).not.toHaveBeenCalled()
    })

    it('the row goes on showing the temperature under it', async () => {
      const p = await busyWait()
      const done = p.ctx.shutdownNow()
      p.reports({ extruder: { temperature: 180 } })
      await wait(1_000)
      expect(p.ctx.runs.shutdown.title).toBe('Cooling the hotend: 180 °C')
      p.reports({ extruder: { temperature: 24 }, idle_timeout: { state: 'Ready' } })
      await wait(1_000)
      expect(p.ctx.runs.shutdown).toMatchObject({ phase: 'cooling', title: 'Waiting', line: 'It waits for your answer.' })
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
      p.ctx.answerQuestion(false)
      await done
      p.ctx.untrack('shutdown')
    })

    it('a heater is set under it: the wait ends, and the question goes with it, in words', async () => {
      const p = await busyWait()
      const done = p.ctx.shutdownNow()
      p.reports({ extruder: { temperature: 230, target: 230 } })
      await wait(1_000)
      expect(p.ctx.question).toBeNull()
      await done
      expect(words()).toEqual([RESTART_WORDS.heatedAgain('Walnut')])
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
      expect(p.ctx.runs.shutdown.phase).toBe('failed')
    })

    it('a heater is set just before its yes, which it did not say: nothing is sent', async () => {
      const p = await busyWait()
      const done = p.ctx.shutdownNow()
      await wait(700)
      p.reports({ extruder: { temperature: 230, target: 230 } })
      p.ctx.answerQuestion(true)
      await done
      expect(words()).toEqual([RESTART_WORDS.startedSomething])
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
      p.ctx.untrack('shutdown')
    })

    it('a print that was told to stop and goes on does not end the wait under it: the yes still counts', async () => {
      const p = printerPage()
      p.reports(PRINT())
      await under('shutdown', p, () => {})
      const done = p.ctx.shutdownNow()
      await wait(40_000)
      yes(p.ctx)
      await done
      expect(p.ctx.hostShutdown).toHaveBeenCalledTimes(1)
    })

    it('a second press on it asks no second time, and the wait still holds', async () => {
      const p = await busyWait()
      const done = p.ctx.shutdownNow()
      await wait(1_000)
      await p.ctx.shutdownNow()
      p.reports({ extruder: { temperature: 24 }, idle_timeout: { state: 'Ready' } })
      await wait(3_000)
      expect(p.ctx.hostShutdown).not.toHaveBeenCalled()
      p.ctx.answerQuestion(false)
      await done
      p.ctx.untrack('shutdown')
    })

    it('after a print was told to stop, no word says that nothing was sent', async () => {
      const p = printerPage()
      p.reports(PRINT())
      await under('shutdown', p, () => {})
      const done = p.ctx.shutdownNow()
      expect(p.ctx.question.title).toBe('Shut down Walnut now?')
      p.ctx.socketConnected = false
      p.ctx.onSocketConnected(false)
      await done
      await wait(1_000)
      const line = "Control can't tell whether the print has stopped. Walnut wasn't shut down. Look at the printer."
      expect(words()).toEqual([line])
      expect(p.ctx.runs.shutdown.line).toBe(line)
    })
  })
})
