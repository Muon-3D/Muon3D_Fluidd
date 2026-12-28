/**
 * @vitest-environment-options { "url": "https://control.muon3d.com/boxwood-367a" }
 */
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dismissStop, stopState } from '@/services/control/emergency-stop'
import { leavePageAfterStops } from '@/services/control/leave-page'
import { handleStaleChunk } from '@/util/asset-recovery'

const registerSW = vi.hoisted(() => vi.fn())
vi.mock('virtual:pwa-register', () => ({ registerSW }))
vi.mock('@/services/muon-cloud/activate', () => ({ activationState: { switching: null } }))
vi.mock('@/services/startup/idle', async original => ({ ...await original<object>(), appPainted: async () => {} }))
vi.mock('@/components/ui/M3Toast.vue', () => ({ default: { props: ['value'], render (h: any) { const { value, $slots } = this as any; return value ? h('div', { class: 'toast' }, [$slots.default, $slots.action]) : h() } } }))

const freeAt = vi.hoisted(() => vi.fn(() => 500 as number | null))
vi.mock('@/util/clear-place', () => ({ clearPlaceFor: freeAt }))

const reload = vi.fn()
const updateSW = vi.fn(async () => {})
const worker = new EventTarget()
let page: any

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('location', { ...window.location, protocol: 'https:', hostname: 'control.muon3d.com', reload })
  Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true })
  registerSW.mockReturnValue(updateSW)
  const RegisterServiceWorker = (await import('../RegisterServiceWorker.vue')).default
  page = mount(RegisterServiceWorker as any, { mocks: { $t: (k: string) => k, $tc: (k: string) => k } })
  // The page asks for its worker only once it has painted and is idle.
  await vi.waitFor(() => { expect(page.vm.updateSW).toBe(updateSW) }, { timeout: 20_000 })
})
afterEach(async () => {
  page.destroy()
  dismissStop()
  // What still waits goes now, not in the next test.
  await vi.advanceTimersByTimeAsync(1000)
  Reflect.deleteProperty(navigator, 'serviceWorker')
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  vi.useRealTimers()
})

// KAN-13866: a stop's later tries and its answer live in the page, so a new version waits for both.
describe('a new version comes unasked', () => {
  it.each(['onNeedRefresh', 'onNewer'])('%s: it waits for a stop and its answer, and says that it is there', async (told) => {
    stopState.phase = 'sending'
    page.vm[told]()
    await vi.advanceTimersByTimeAsync(20_000)
    stopState.phase = 'failed'
    await vi.advanceTimersByTimeAsync(120_000)
    expect(reload).not.toHaveBeenCalled()
    expect(page.vm.needRefresh).toBe(true)
    dismissStop()
    await vi.advanceTimersByTimeAsync(500)
    expect(reload).toHaveBeenCalledOnce()
  })

  it.each(['onNeedRefresh', 'onNewer'])('%s: a stop pressed while the new worker is made ready holds it too', async (told) => {
    updateSW.mockImplementationOnce(() => new Promise(resolve => setTimeout(resolve, 1000)))
    page.vm[told]()
    await vi.advanceTimersByTimeAsync(500)
    stopState.phase = 'sending'
    await vi.advanceTimersByTimeAsync(10_000)
    expect(reload).not.toHaveBeenCalled()
  })

  it.each(['onNeedRefresh', 'onNewer'])('%s: with no stop it comes at once, as before', async (told) => {
    page.vm[told]()
    await vi.advanceTimersByTimeAsync(0)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('a part of the page that could not be fetched waits for the answer: the page offers Reload, and a press loads it', async () => {
    stopState.phase = 'failed'
    const recover = vi.fn()
    leavePageAfterStops(recover)
    await vi.advanceTimersByTimeAsync(0)
    expect(page.vm.needRefresh).toBe(true)
    expect(recover).not.toHaveBeenCalled()
    page.vm.updateServiceWorker()
    await vi.advanceTimersByTimeAsync(0)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('says what is so: a part that is missing is not a new version, and a new version is one', async () => {
    stopState.phase = 'failed'
    leavePageAfterStops(vi.fn())
    await vi.advanceTimersByTimeAsync(0)
    expect(page.find('.toast').text()).toContain('reload_waits')
    page.vm.onNewer()
    await vi.advanceTimersByTimeAsync(0)
    expect(page.find('.toast').text()).toContain('needs_refresh')
  })

  it('closed by the person, it comes back when the next link does nothing, and only while a load waits', async () => {
    const link = () => handleStaleChunk(() => false)
    link()
    await vi.advanceTimersByTimeAsync(0)
    expect(page.find('.toast').exists()).toBe(false)
    stopState.phase = 'failed'
    leavePageAfterStops(vi.fn())
    await vi.advanceTimersByTimeAsync(0)
    page.vm.needRefresh = false
    await vi.advanceTimersByTimeAsync(5000)
    expect(page.find('.toast').exists()).toBe(false)
    link()
    await vi.advanceTimersByTimeAsync(0)
    expect(page.find('.toast').text()).toContain('reload_waits')
  })

  it('the toast moves to where it covers nothing, and never while a finger is down or has just landed', async () => {
    stopState.phase = 'failed'
    freeAt.mockReturnValue(500)
    leavePageAfterStops(vi.fn())
    await vi.advanceTimersByTimeAsync(300)
    expect(page.vm.place).toEqual({ top: '500px', bottom: 'auto' })
    freeAt.mockReturnValue(100)
    window.dispatchEvent(new Event('pointerdown'))
    await vi.advanceTimersByTimeAsync(3000)
    expect(page.vm.place.top).toBe('500px')
    window.dispatchEvent(new Event('pointerup'))
    await vi.advanceTimersByTimeAsync(300)
    expect(page.vm.place.top).toBe('100px')
    freeAt.mockReturnValue(500)
  })

  it('the library, which would load the page by itself, never hears that the new worker has this tab', () => {
    const library = vi.fn()
    // workbox-window listens once it registers, which is after the page has asked for it.
    worker.addEventListener('controllerchange', library)
    worker.dispatchEvent(new Event('controllerchange'))
    expect(registerSW).toHaveBeenCalledOnce()
    expect(library).not.toHaveBeenCalled()
    worker.removeEventListener('controllerchange', library)
  })
})

it('keeps the bottom stack still under a finger and releases its extra space when Reload closes', async () => {
  const stack = document.createElement('div')
  stack.className = 'message-stack'
  stack.getBoundingClientRect = () => ({ bottom: 550 } as DOMRect)
  const host = document.createElement('div')
  stack.appendChild(host)
  host.appendChild(page.element)
  stopState.phase = 'failed'
  freeAt.mockReturnValue(500)
  leavePageAfterStops(vi.fn())
  await vi.advanceTimersByTimeAsync(300)
  const lift = () => stack.style.getPropertyValue('--reload-lift')
  expect(lift()).toBe('50px')
  window.dispatchEvent(new Event('pointerdown'))
  freeAt.mockReturnValue(450)
  await vi.advanceTimersByTimeAsync(1200)
  expect(lift()).toBe('50px')
  window.dispatchEvent(new Event('pointerup'))
  await vi.advanceTimersByTimeAsync(300)
  expect(lift()).toBe('100px')
  page.vm.needRefresh = false
  await vi.advanceTimersByTimeAsync(0)
  expect(lift()).toBe('')
  freeAt.mockReturnValue(500)
})
