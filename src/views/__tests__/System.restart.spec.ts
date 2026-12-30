import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Vue from 'vue'
import VueRouter from 'vue-router'
import System from '@/views/System.vue'
import { EventBus } from '@/eventBus'
import { ANSWER_TOO_LATE, BUSY_COOLING_WARNING, BUSY_WARNING, clearHostOff, hotRestartLine, hostPower, printerAwaited, printStopWarning, UNKNOWN_PRINT_WARNING, UNSENT_SAID_MS } from '@/services/system/restart'
import { SocketActions } from '@/api/socketActions'
import { activeSlug } from '@/services/printer-pages'
import { dismissStop, sendStop, stopNotSent, useStopRoutes, type StopRoutes } from '@/services/control/emergency-stop'
import { updateWatch } from '@/services/updates/watch'
import { NOT_STARTED_AFTER_S, PROOF_WITHIN_MS, RESTART_WORDS } from '@/services/system/printer-restart'
import { actions as socketNotices } from '@/store/socket/actions'
import { actions as serverActions } from '@/store/server/actions'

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
    timers: {},
    runs: {},
    target: 'walnut over http',
    get openSlug () { return activeSlug() },
    shownFor: 'walnut',
    printerName: 'Walnut',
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

beforeEach(() => { vi.mocked(SocketActions.printerPrintCancel).mockClear(); open.slug = 'walnut'; vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-23T18:00:00Z')) })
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

  it('KAN-15200: a macro that starts under the question holds nothing back', async () => {
    for (const method of ['restartPrinter', 'shutDown']) {
      const ctx = real(page())
      ctx.$confirm = vi.fn(async () => { ctx.atWork = true; return true })
      await ctx[method]()
      expect(ctx.$httpClient.post).toHaveBeenCalledTimes(1)
      ctx.untrack('computer')
      ctx.untrack('shutdown')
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

  it.each([true, false])('cools first when it was heated under the question (checks itself: %s)', async checksItself => {
    const ctx = page({ checksItself })
    ctx.$confirm = vi.fn(async () => { ctx.hotendTemp = 200; return true })
    await ctx.shutDown()
    expect(ctx.runs.shutdown.phase).toBe('cooling')
    expect(ctx.$httpClient.post).not.toHaveBeenCalled()
    expect(ctx.hostShutdown).not.toHaveBeenCalled()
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
    vi.setSystemTime(Date.now() + 700)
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
    expect(said).toHaveBeenCalledWith('flashMessage', expect.objectContaining({ text: RESTART_WORDS.otherPrint }))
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
    const late = () => vi.setSystemTime(Date.now() + later)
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
      expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', line: RESTART_WORDS.otherPrint })
    })

    it('is called off by a print that starts after the cancel took effect', async () => {
      const ctx = await stopping()
      ctx.printerPrinting = false
      await wait(1_000)
      ctx.printerPrinting = true
      await wait(1_000)
      expect(ctx.runs.shutdown).toMatchObject({ phase: 'failed', line: RESTART_WORDS.otherPrint })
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
    vi.setSystemTime(Date.now() + 200)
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
    vi.setSystemTime(Date.now() + 700)
    const held = { repeat: true, preventDefault: vi.fn() }
    ctx.onYesKey(held)
    expect(held.preventDefault).toHaveBeenCalled()
    const first = { repeat: false, preventDefault: vi.fn() }
    ctx.onYesKey(first)
    expect(first.preventDefault).not.toHaveBeenCalled()
    expect(ctx.question).not.toBeNull()
    ctx.answerQuestion(false)
    await done
    expect(sends(ctx)).toBe(0)
  })
})
