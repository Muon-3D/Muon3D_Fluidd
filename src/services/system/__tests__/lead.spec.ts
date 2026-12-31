import { afterEach, describe, expect, it, vi } from 'vitest'
import type VueRouter from 'vue-router'
import { leadToSystem, SYSTEM_NOT_OPENED, WHICH_PRINTER } from '../lead'
import { askOnSystemPage, hostPower, takeAsked } from '../restart'

const open = vi.hoisted(() => ({ slug: null as string | null }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => open.slug }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { activePrinterId: null, printers: [], account: null } }))

const AT = 'http://hazel.local'
const router = (printer?: string) => {
  const currentRoute = { path: '/', params: printer ? { printer } : {} }
  return { currentRoute, push: vi.fn(async (path: string) => { currentRoute.path = path }) }
}

afterEach(() => { open.slug = null; hostPower.asked = null })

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
    expect(WHICH_PRINTER).toBe("Control doesn't know which printer this is yet. Try again in a moment.")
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
    expect(SYSTEM_NOT_OPENED).toBe("Control couldn't open the System page. Try again.")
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
