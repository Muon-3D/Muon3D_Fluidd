import { shallowMount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import M1Screen from '../M1Screen.vue'
import { stopHighlight, STOP_HIGHLIGHT_MS } from '@/services/control/stop-highlight'

const bridge = vi.hoisted(() => ({ events: null as any, turn: vi.fn() }))
vi.mock('@/services/panel-embed/bridge', () => ({
  PanelBridge: class {
    greeted = true
    turn = bridge.turn
    constructor (_frame: unknown, _host: unknown, events: unknown) { bridge.events = events }
    setPolling () {}
    dispose () {}
  }
}))
vi.mock('@/services/panel-embed/bundle', async original => ({
  ...(await original() as object), loadPanelBundle: vi.fn(async () => ({ state: 'yes', html: '<!doctype html>' }))
}))

const SAID = 'This screen is view only. To stop the printer, press the red stop at the top.'
const LINE = 'View only until this printer is updated.'

async function show (attachTo?: Element) {
  const wrapper = shallowMount(M1Screen, {
    attachTo,
    mocks: {
      $store: {
        state: { config: { apiUrl: 'http://hazel.local', hostConfig: { hosted: false } }, socket: { open: true, connectionId: 1 }, printer: { printer: {} } },
        getters: {},
        subscribeAction: () => () => {},
        dispatch: vi.fn(),
        commit: vi.fn()
      }
    }
  })
  await vi.advanceTimersByTimeAsync(0)
  await wrapper.vm.$nextTick()
  return wrapper
}

const tid = (wrapper: Awaited<ReturnType<typeof show>>, id: string) => wrapper.find(`[data-tid="${id}"]`)

describe('the framed printer screen and input', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => {
    vi.advanceTimersByTime(STOP_HIGHLIGHT_MS)
    vi.useRealTimers()
    bridge.turn.mockClear()
  })

  it('is blocked while it loads, without the line under the picture', async () => {
    const w = await show()
    expect(w.attributes('data-view-only')).toBe('on')
    expect(tid(w, 'm1-screen-view-only').exists()).toBe(false)
    expect(tid(w, 'm1-screen-shield').exists()).toBe(true)
    expect(tid(w, 'm1-screen-frame').attributes('tabindex')).toBe('-1')
    expect(tid(w, 'm1-screen-frame').attributes('inert')).toBeDefined()
    expect(tid(w, 'm1-screen-view-said').exists()).toBe(false)
    w.destroy()
  })

  it('answers a press while it loads', async () => {
    const w = await show()
    await tid(w, 'm1-screen-shield').trigger('pointerdown')
    expect(tid(w, 'm1-screen-view-said').text()).toBe(SAID)
    expect(stopHighlight.on).toBe(true)
    w.destroy()
  })

  it('says view only below the picture for a hello without the flag', async () => {
    const w = await show()
    bridge.events.onHello(false)
    await w.vm.$nextTick()
    expect(tid(w, 'm1-screen-view-only').text()).toBe(LINE)
    expect(tid(w, 'm1-screen-shield').exists()).toBe(true)
    w.destroy()
  })

  it('says it 5 s after the frame has its page with no hello, however long that took, and counts again for a new frame', async () => {
    const w = await show()
    // A slow load: nothing is said while the page is still coming.
    await vi.advanceTimersByTimeAsync(7000)
    expect(tid(w, 'm1-screen-view-only').exists()).toBe(false)
    await tid(w, 'm1-screen-frame').trigger('load')
    await vi.advanceTimersByTimeAsync(4900)
    expect(tid(w, 'm1-screen-view-only').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(tid(w, 'm1-screen-view-only').text()).toBe(LINE)
    ;(w.vm as any).rehandshake()
    await vi.advanceTimersByTimeAsync(0)
    await tid(w, 'm1-screen-frame').trigger('load')
    await vi.advanceTimersByTimeAsync(4900)
    expect(tid(w, 'm1-screen-view-only').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(tid(w, 'm1-screen-view-only').exists()).toBe(true)
    w.destroy()
  })

  it('takes the focus back from a view-only frame at once, also without `inert`', async () => {
    vi.spyOn(window, 'focus').mockImplementation(() => {})
    const w = await show(document.body)
    const frame = tid(w, 'm1-screen-frame').element as HTMLIFrameElement
    const shield = tid(w, 'm1-screen-shield').element
    frame.removeAttribute('inert')
    // Out of the tab order by itself.
    expect(frame.getAttribute('tabindex')).toBe('-1')
    frame.focus()
    expect(document.activeElement).toBe(shield)
    w.destroy()
  })

  it('takes it back when only the window says the focus left', async () => {
    vi.spyOn(window, 'focus').mockImplementation(() => {})
    const w = await show(document.body)
    bridge.events.onHello(true)
    await w.vm.$nextTick()
    const frame = tid(w, 'm1-screen-frame').element as HTMLIFrameElement
    // An interactive screen keeps it.
    frame.focus()
    expect(document.activeElement).toBe(frame)
    bridge.events.onHello(false)
    await w.vm.$nextTick()
    window.dispatchEvent(new Event('blur'))
    expect(document.activeElement).toBe(tid(w, 'm1-screen-shield').element)
    w.destroy()
  })

  it('passes no wheel to a view-only screen or its drawn knob', async () => {
    const w = await show()
    bridge.events.onHello(false)
    await w.trigger('wheel', { deltaY: 100 })
    ;(w.vm as any).turn(1)
    expect(bridge.turn).not.toHaveBeenCalled()
    expect(w.emitted('turn')).toBeUndefined()
    w.destroy()
  })

  it('answers a press at once and points at the header stop', async () => {
    const w = await show()
    expect(stopHighlight.on).toBe(false)
    await tid(w, 'm1-screen-shield').trigger('pointerdown')
    expect(tid(w, 'm1-screen-view-said').text()).toBe(SAID)
    expect(stopHighlight.on).toBe(true)
    vi.advanceTimersByTime(STOP_HIGHLIGHT_MS)
    expect(stopHighlight.on).toBe(false)
    w.destroy()
  })

  it('is interactive once the hello says presses need a target', async () => {
    const w = await show()
    bridge.events.onHello(true)
    await w.vm.$nextTick()
    expect(w.attributes('data-view-only')).toBe('off')
    await vi.advanceTimersByTimeAsync(6000)
    for (const id of ['m1-screen-shield', 'm1-screen-view-only']) expect(tid(w, id).exists()).toBe(false)
    expect(tid(w, 'm1-screen-frame').attributes('tabindex')).toBeUndefined()
    expect(tid(w, 'm1-screen-frame').attributes('inert')).toBeUndefined()
    expect((w.vm as any).press()).toBe(false)
    ;(w.vm as any).turn(1)
    expect(bridge.turn).toHaveBeenCalledWith(1)
    w.destroy()
  })

  it('is view only again for a new frame, until its own hello', async () => {
    const w = await show()
    bridge.events.onHello(true)
    ;(w.vm as any).rehandshake()
    await w.vm.$nextTick()
    expect(w.attributes('data-view-only')).toBe('on')
    w.destroy()
  })
})
