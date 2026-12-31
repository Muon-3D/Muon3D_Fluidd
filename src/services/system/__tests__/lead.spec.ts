import { afterEach, describe, expect, it, vi } from 'vitest'
import type VueRouter from 'vue-router'
import { leadToSystem, WHICH_PRINTER } from '../lead'
import { hostPower, takeAsked } from '../restart'

const open = vi.hoisted(() => ({ slug: null as string | null }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => open.slug }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { activePrinterId: null, printers: [], account: null } }))

const AT = 'http://hazel.local'
const router = (printer?: string) => ({ currentRoute: { params: printer ? { printer } : {} }, push: vi.fn(async () => undefined) })

afterEach(() => { open.slug = null; hostPower.asked = null })

describe('the way to the System page with no name for the printer yet (KAN-15204)', () => {
  it('at a plain address: records it by the connection and opens the page', () => {
    const to = router('hazel-1234')
    expect(leadToSystem(to as unknown as VueRouter, AT, 'boards')).toBe('')
    expect(to.push).toHaveBeenCalledWith('/hazel-1234/system')
    expect(takeAsked(() => false, Date.now(), AT)).toBe('boards')
  })

  it.each([
    ['no address', '', 'hazel-1234'],
    ['Muon3D with no printer id', 'https://muon-cloud.invalid', 'hazel-1234'],
    ['WebTransport with no printer id', 'https://muon-wt.invalid', 'hazel-1234'],
    ['no page address to open', AT, undefined]
  ])('%s: says so, records nothing and goes nowhere', (_, apiUrl, printer) => {
    const to = router(printer)
    expect(leadToSystem(to as unknown as VueRouter, apiUrl, 'klipper')).toBe(WHICH_PRINTER)
    expect(WHICH_PRINTER).toBe("Control doesn't know which printer this is yet. Try again in a moment.")
    expect(hostPower.asked).toBeNull()
    expect(to.push).not.toHaveBeenCalled()
  })
})
