import { afterEach, describe, expect, it, vi } from 'vitest'
import type VueRouter from 'vue-router'
import { leadPress, leadToSystem, PRINTER_CHANGED, STOP_PRESSED, SYSTEM_NOT_OPENED, WHICH_PRINTER } from '../lead'
import { askOnSystemPage, hostPower, takeAsked } from '../restart'
import { noteStopPressed } from '@/services/print-start/interrupt'

const open = vi.hoisted(() => ({ slug: null as string | null }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => open.slug }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { activePrinterId: null, printers: [], account: null } }))
const stop = vi.hoisted(() => ({ shown: undefined as object | undefined }))
vi.mock('@/services/control/emergency-stop', () => ({ stopShown: () => stop.shown }))

const AT = 'http://hazel.local'
const router = (printer?: string) => {
  const currentRoute = { path: '/', params: printer ? { printer } : {} }
  return { currentRoute, push: vi.fn(async (path: string) => { currentRoute.path = path }) }
}

afterEach(() => { open.slug = null; hostPower.asked = null; stop.shown = undefined })

describe('the way to the System page with no name for the printer yet (KAN-15204)', () => {
  it('at a plain address: records it by the connection and opens the page', async () => {
    const to = router('hazel-1234')
    expect(await leadToSystem(to as unknown as VueRouter, AT, 'boards')).toBe('')
    expect(to.push).toHaveBeenCalledWith('/hazel-1234/system')
    expect(takeAsked(() => false, Date.now(), AT)).toBe('boards')
  })

  it.each([
    ['no address', '', 'hazel-1234'],
    ['Muon3D with no printer id', 'https://muon-cloud.invalid', 'hazel-1234'],
    ['WebTransport with no printer id', 'https://muon-wt.invalid', 'hazel-1234'],
    ['no page address to open', AT, undefined]
  ])('%s: says so, records nothing and goes nowhere', async (_, apiUrl, printer) => {
    const to = router(printer)
    expect(await leadToSystem(to as unknown as VueRouter, apiUrl, 'klipper')).toBe(WHICH_PRINTER)
    expect(WHICH_PRINTER).toBe("Muon3D Print doesn't know which printer this is yet. Try again in a moment.")
    expect(hostPower.asked).toBeNull()
    expect(to.push).not.toHaveBeenCalled()
  })
})

describe('the page change is waited for (KAN-15204)', () => {
  const lead = (to: ReturnType<typeof router>) => leadToSystem(to as unknown as VueRouter, AT, 'boards')
  const failing = (error: object) => {
    open.slug = 'hazel-1234'
    const to = router()
    to.push.mockImplementation(async () => { throw error })
    return to
  }

  it('a push turned away: says that the page did not open, and takes the request back', async () => {
    expect(await lead(failing(new Error('Navigation aborted')))).toBe(SYSTEM_NOT_OPENED)
    expect(SYSTEM_NOT_OPENED).toBe("Muon3D Print couldn't open the System page. Try again.")
    expect(hostPower.asked).toBeNull()
  })

  it('a guard that gives its reason: that is what is said', async () => {
    expect(await lead(failing({ reason: 'Finish this first.' }))).toBe('Finish this first.')
    expect(hostPower.asked).toBeNull()
  })

  it('a push that ends on another page: the same as turned away', async () => {
    open.slug = 'hazel-1234'
    const to = router()
    to.push.mockImplementation(async () => { to.currentRoute.path = '/login' })
    expect(await lead(to)).toBe(SYSTEM_NOT_OPENED)
    expect(hostPower.asked).toBeNull()
  })

  it('already on that page: it counts as there, and the request stays for it', async () => {
    const to = failing({ name: 'NavigationDuplicated' })
    expect(await lead(to)).toBe('')
    expect(hostPower.asked?.id).toBe('boards')
  })

  it('a later request is not taken back by an earlier push that fails', async () => {
    open.slug = 'hazel-1234'
    const to = router()
    let fail: (error: Error) => void = () => {}
    to.push.mockImplementation(() => new Promise<void>((resolve, reject) => { fail = reject }))
    const first = lead(to)
    askOnSystemPage('shutdown', 'hazel-1234')
    fail(new Error('cancelled'))
    expect(await first).toBe(SYSTEM_NOT_OPENED)
    expect(hostPower.asked?.id).toBe('shutdown')
  })

  it('returns nothing before the page is there', async () => {
    open.slug = 'hazel-1234'
    const to = router()
    let arrive = () => {}
    to.push.mockImplementation(path => new Promise<void>(resolve => { arrive = () => { to.currentRoute.path = path; resolve() } }))
    const settled = vi.fn()
    const done = lead(to).then(settled)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(settled).not.toHaveBeenCalled()
    arrive()
    await done
    expect(settled).toHaveBeenCalledWith('')
  })
})

type Guard = (to: { path: string }, from: unknown, next: (to?: false) => void) => void

/**
 * A router whose System page takes a moment to load, as the lazy Settings chunk does: `loaded()` lets it arrive. Its
 * beforeResolve guards run then, as vue-router 3 runs them, and a `next(false)` aborts the change.
 */
function loading () {
  open.slug = 'hazel-1234'
  const to = router()
  const guards = new Set<Guard>()
  let loaded = () => {}
  const beforeResolve = vi.fn((guard: Guard) => { guards.add(guard); return () => { guards.delete(guard) } })
  to.push.mockImplementation(async (path: string) => {
    await new Promise<void>(resolve => { loaded = resolve })
    for (const guard of [...guards]) {
      const answer = await new Promise(resolve => guard({ path }, to.currentRoute, resolve))
      if (answer === false) throw Object.assign(new Error('Navigation aborted'), { type: 4 })
    }
    to.currentRoute.path = path
  })
  const lead = () => leadToSystem({ ...to, beforeResolve } as unknown as VueRouter, AT, 'boards')
  return { to, guards, beforeResolve, lead, loaded: () => loaded() }
}

const ticks = () => new Promise(resolve => setTimeout(resolve, 0))

describe('a stop while the System page loads keeps the page where it is (KAN-15204)', () => {
  it('a stop pressed meanwhile: the page stays, the request is taken back, and that is said', async () => {
    const { to, guards, lead, loaded } = loading()
    const done = lead()
    await ticks()
    noteStopPressed()
    stop.shown = {}
    await ticks()
    loaded()
    expect(await done).toBe(STOP_PRESSED)
    expect(STOP_PRESSED).toBe('Nothing was sent. The emergency stop was pressed.')
    expect(to.currentRoute.path).toBe('/')
    expect(hostPower.asked).toBeNull()
    expect(guards.size).toBe(0)
  })

  it('another stop on show meanwhile, by whatever way: the same', async () => {
    const { to, lead, loaded } = loading()
    stop.shown = { press: 1 }
    const done = lead()
    await ticks()
    stop.shown = { press: 2 }
    loaded()
    expect(await done).toBe(STOP_PRESSED)
    expect(to.currentRoute.path).toBe('/')
    expect(hostPower.asked).toBeNull()
  })

  it('a stop already on show at the press does not hold it: the person moves on from it', async () => {
    const { to, guards, lead, loaded } = loading()
    stop.shown = { press: 1 }
    const done = lead()
    await ticks()
    loaded()
    expect(await done).toBe('')
    expect(to.currentRoute.path).toBe('/hazel-1234/system')
    expect(hostPower.asked?.id).toBe('boards')
    expect(guards.size).toBe(0)
  })

  it('another printer opened meanwhile: the page stays, and says so', async () => {
    const { to, lead, loaded } = loading()
    const done = lead()
    await ticks()
    open.slug = 'walnut-5678'
    loaded()
    expect(await done).toBe(PRINTER_CHANGED)
    expect(to.currentRoute.path).toBe('/')
    expect(hostPower.asked).toBeNull()
  })

  it('without a stop or a change, exactly as before: there, and the request stays for it', async () => {
    const { to, beforeResolve, lead, loaded } = loading()
    const done = lead()
    await ticks()
    loaded()
    expect(await done).toBe('')
    expect(to.currentRoute.path).toBe('/hazel-1234/system')
    expect(beforeResolve).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['turned away', (to: ReturnType<typeof router>) => to.push.mockImplementation(async () => { throw new Error('Navigation aborted') }), SYSTEM_NOT_OPENED],
    ['already there', (to: ReturnType<typeof router>) => to.push.mockImplementation(async () => { throw Object.assign(new Error('dup'), { name: 'NavigationDuplicated' }) }), '']
  ] as const)('the guard is taken away again when %s', async (_, ending, said) => {
    const { to, guards, beforeResolve, lead } = loading()
    ending(to)
    expect(await lead()).toBe(said)
    expect(beforeResolve).toHaveBeenCalledTimes(1)
    expect(guards.size).toBe(0)
  })

  it('a stop pressed after the page has changed holds nothing more: the press listener is gone', async () => {
    const { guards, lead, loaded } = loading()
    const done = lead()
    await ticks()
    loaded()
    expect(await done).toBe('')
    noteStopPressed()
    await ticks()
    expect(guards.size).toBe(0)
    expect(hostPower.asked?.id).toBe('boards')
  })
})

describe('a newer way to the System page, and a press taken earlier (KAN-15204, KAN-15328)', () => {
  it('a newer lead takes the older one\'s guard away: a stale press never cancels a new one', async () => {
    const { to, guards, lead, loaded } = loading()
    lead()
    await ticks()
    // A stop is pressed while the first loads; then the person presses again, with that stop on show.
    noteStopPressed()
    stop.shown = { press: 1 }
    await ticks()
    const second = lead()
    await ticks()
    expect(guards.size).toBe(1)
    loaded()
    expect(await second).toBe('')
    expect(to.currentRoute.path).toBe('/hazel-1234/system')
  })

  it('a press taken before a wait: a stop pressed during the wait means nothing is asked for and the page stays', async () => {
    open.slug = 'hazel-1234'
    const to = router()
    const press = leadPress(AT)
    noteStopPressed()
    await ticks()
    expect(await leadToSystem(to as unknown as VueRouter, AT, 'boards', undefined, press)).toBe(STOP_PRESSED)
    expect(to.push).not.toHaveBeenCalled()
    expect(hostPower.asked).toBeNull()
  })

  it('a press taken before a wait: another printer meanwhile, the same; letting go twice does nothing', async () => {
    open.slug = 'hazel-1234'
    const to = router()
    const press = leadPress(AT)
    open.slug = 'walnut-5678'
    expect(await leadToSystem(to as unknown as VueRouter, AT, 'boards', undefined, press)).toBe(PRINTER_CHANGED)
    expect(to.push).not.toHaveBeenCalled()
    press.letGo()
    press.letGo()
  })

  it('a press taken before a wait, nothing meanwhile: there, and its listener is let go', async () => {
    open.slug = 'hazel-1234'
    const to = router()
    const press = leadPress(AT)
    expect(await leadToSystem(to as unknown as VueRouter, AT, 'boards', undefined, press)).toBe('')
    expect(to.currentRoute.path).toBe('/hazel-1234/system')
    noteStopPressed()
    await ticks()
    expect(press.stopPressed).toBe(false)
  })
})
