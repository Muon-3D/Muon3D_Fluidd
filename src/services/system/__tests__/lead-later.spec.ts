import type VueRouter from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const stop = vi.hoisted(() => ({ shown: undefined as object | undefined }))
vi.mock('@/services/printer-pages', () => ({ activeSlug: () => 'hazel-1234' }))
vi.mock('@/services/muon-cloud/state', () => ({ cloudState: { activePrinterId: null, printers: [], account: null } }))
vi.mock('@/services/control/emergency-stop', () => ({ stopShown: () => stop.shown }))

const AT = 'http://hazel.local'
const router = () => {
  const currentRoute = { path: '/', params: {} }
  return { currentRoute, push: vi.fn(async (path: string) => { currentRoute.path = path }) }
}

beforeEach(() => { vi.resetModules() })
afterEach(() => { vi.doUnmock('../lead'); stop.shown = undefined })

describe('the way to the System page is loaded at the press (KAN-15204)', () => {
  it('a stop pressed while it loads calls it off: the press was taken before the load', async () => {
    let arrive = () => {}
    const loading = new Promise<void>(resolve => { arrive = resolve })
    vi.doMock('../lead', async original => { await loading; return await original() })
    const { leadLater } = await import('../lead-later')
    const { hostPower, STOP_PRESSED } = await import('../restart')
    const { noteStopPressed } = await import('@/services/print-start/interrupt')
    const to = router()
    const done = leadLater(to as unknown as VueRouter, AT, 'klipper')
    noteStopPressed()
    arrive()
    expect(await done).toBe(STOP_PRESSED)
    expect(hostPower.asked).toBeNull()
    expect(to.push).not.toHaveBeenCalled()
  })

  it('nothing meanwhile: there, with the request for the System page', async () => {
    const { leadLater } = await import('../lead-later')
    const { hostPower } = await import('../restart')
    const to = router()
    expect(await leadLater(to as unknown as VueRouter, AT, 'boards')).toBe('')
    expect(to.push).toHaveBeenCalledWith('/hazel-1234/system')
    expect(hostPower.asked?.id).toBe('boards')
  })

  it('a file that cannot be loaded is said: nothing is asked for and the press is let go', async () => {
    vi.doMock('../lead', () => { throw new Error('Failed to fetch dynamically imported module') })
    const { leadLater } = await import('../lead-later')
    const { leadPress } = await import('../press')
    const { hostPower, SYSTEM_NOT_OPENED } = await import('../restart')
    const { noteStopPressed } = await import('@/services/print-start/interrupt')
    const to = router()
    const press = leadPress(AT)
    expect(await leadLater(to as unknown as VueRouter, AT, 'klipper', undefined, press)).toBe(SYSTEM_NOT_OPENED)
    expect(hostPower.asked).toBeNull()
    expect(to.push).not.toHaveBeenCalled()
    noteStopPressed()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(press.stopPressed).toBe(false)
  })
})
