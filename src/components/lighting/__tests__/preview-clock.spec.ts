import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Component, Mixins } from 'vue-property-decorator'
import PreviewClock from '../preview-clock'
import {
  LED_OFF,
  PREVIEW_INTERVAL_MS,
  previewStrip,
  type LightState
} from '@/services/control/lights'

@Component({ template: '<div />' })
class Host extends Mixins(PreviewClock) {}

const light = (over: Partial<LightState> = {}): LightState => ({
  on: true, effect: 'solid', colors: ['#ff0000', '#0000ff'], brightness: 80, speed: 55, ...over
})

describe('PreviewClock', () => {
  const mounted: Array<{ destroy: () => void }> = []

  const mountHost = (state: LightState) => {
    const wrapper = mount(Host as any, { propsData: { light: state } })
    mounted.push(wrapper)
    return { vm: wrapper.vm as any, wrapper }
  }

  const setHidden = (hidden: boolean) => {
    Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
  }

  beforeEach(() => {
    vi.useFakeTimers()
    document.documentElement.classList.remove('m3d-reduced-motion')
    setHidden(false)
  })

  afterEach(() => {
    while (mounted.length) mounted.pop()?.destroy()
    document.documentElement.classList.remove('m3d-reduced-motion')
    setHidden(false)
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('a steady effect draws one still frame and starts no timer', () => {
    const { vm } = mountHost(light())
    expect(vm.frames).toBe(1)
    expect(vm.animates).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
    expect(vm.dots).toHaveLength(40)
    expect(vm.dots[0]).toEqual({ fill: '#ff0000', opacity: 1 })
    expect(vm.dots[39]).toEqual({ fill: '#ff0000', opacity: 1 })
    vi.advanceTimersByTime(5000)
    expect(vm.frames).toBe(1)
  })

  it('off draws the off colour, and the off getter and luminance say so', () => {
    const { vm } = mountHost(light({ on: false, effect: 'rainbow' }))
    expect(vm.animates).toBe(false)
    expect(vm.off).toBe(LED_OFF)
    expect(vm.luminance).toBe(1)
    expect(vm.dots.every((dot: any) => dot.fill === LED_OFF && dot.opacity === 1)).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('luminance follows brightness while on', () => {
    const { vm } = mountHost(light({ brightness: 0 }))
    expect(vm.luminance).toBe(0.3)
  })

  it('and is full at full brightness', () => {
    const { vm } = mountHost(light({ brightness: 100 }))
    expect(vm.luminance).toBe(1)
  })

  it.each(['rainbow', 'breathe', 'chase', 'status'] as const)('%s animates on one interval', (effect) => {
    const { vm } = mountHost(light({ effect }))
    expect(vm.animates).toBe(true)
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(PREVIEW_INTERVAL_MS)
    expect(vm.frames).toBe(2)
    vi.advanceTimersByTime(PREVIEW_INTERVAL_MS * 2)
    expect(vm.frames).toBe(4)
  })

  it.each(['solid', 'gradient'] as const)('%s does not animate', (effect) => {
    const { vm } = mountHost(light({ effect }))
    expect(vm.animates).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('animated frames advance with elapsed time, not just the timer count', () => {
    let nowMs = 0
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs)
    const { vm } = mountHost(light({ effect: 'rainbow' }))
    const atStart = JSON.stringify(vm.dots)

    nowMs = 1000
    vi.advanceTimersByTime(PREVIEW_INTERVAL_MS)
    const atOneSecond = JSON.stringify(vm.dots)
    expect(atOneSecond).not.toBe(atStart)

    nowMs = 2000
    vi.advanceTimersByTime(PREVIEW_INTERVAL_MS)
    expect(JSON.stringify(vm.dots)).not.toBe(atOneSecond)
    expect(vm.frames).toBe(3)
  })

  it('under reduced motion a moving effect draws one still frame at time zero', () => {
    document.documentElement.classList.add('m3d-reduced-motion')
    let nowMs = 0
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs)
    const state = light({ effect: 'rainbow' })
    const { vm } = mountHost(state)
    expect(vm.animates).toBe(false)
    expect(vm.frames).toBe(1)
    expect(vm.dots).toEqual(previewStrip(state, 0))
    nowMs = 5000
    vm.draw()
    expect(vm.dots).toEqual(previewStrip(state, 0))
    vi.advanceTimersByTime(5000)
    expect(vm.frames).toBe(2)
  })

  it('turning reduced motion on mid-animation stops the timer at the next tick, without drawing', () => {
    const { vm } = mountHost(light({ effect: 'rainbow' }))
    vi.advanceTimersByTime(PREVIEW_INTERVAL_MS)
    expect(vm.frames).toBe(2)

    document.documentElement.classList.add('m3d-reduced-motion')
    vi.advanceTimersByTime(PREVIEW_INTERVAL_MS)
    expect(vm.frames).toBe(2)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(5000)
    expect(vm.frames).toBe(2)
  })

  it('a hidden page draws nothing, but the timer keeps its place for when it shows again', () => {
    const { vm } = mountHost(light({ effect: 'rainbow' }))
    setHidden(true)
    vi.advanceTimersByTime(PREVIEW_INTERVAL_MS * 3)
    expect(vm.frames).toBe(1)
    expect(vi.getTimerCount()).toBe(1)

    setHidden(false)
    vi.advanceTimersByTime(PREVIEW_INTERVAL_MS)
    expect(vm.frames).toBe(2)
  })

  it('sync redraws every time but never stacks a second timer', () => {
    const { vm } = mountHost(light({ effect: 'rainbow' }))
    vm.sync()
    vm.sync()
    expect(vm.frames).toBe(3)
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(PREVIEW_INTERVAL_MS)
    expect(vm.frames).toBe(4)
  })

  it('sync on a still effect stops any timer', async () => {
    const { vm, wrapper } = mountHost(light({ effect: 'rainbow' }))
    expect(vi.getTimerCount()).toBe(1)
    document.documentElement.classList.add('m3d-reduced-motion')
    // A new light prop re-reads animates (the class alone is not reactive) and its watcher syncs.
    await wrapper.setProps({ light: light({ effect: 'rainbow' }) })
    expect(vm.animates).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stop clears the timer and is safe to repeat', () => {
    const { vm } = mountHost(light({ effect: 'rainbow' }))
    vm.stop()
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(5000)
    expect(vm.frames).toBe(1)
    expect(() => vm.stop()).not.toThrow()
  })

  it('destroying the component stops its timer', () => {
    const { vm, wrapper } = mountHost(light({ effect: 'rainbow' }))
    wrapper.destroy()
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(5000)
    expect(vm.frames).toBe(1)
  })

  it('changing the light re-syncs: a moving effect starts, a still one stops, each with a fresh frame', async () => {
    const { vm, wrapper } = mountHost(light({ effect: 'solid' }))
    expect(vm.frames).toBe(1)
    expect(vi.getTimerCount()).toBe(0)

    await wrapper.setProps({ light: light({ effect: 'rainbow' }) })
    expect(vm.frames).toBe(2)
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(PREVIEW_INTERVAL_MS)
    expect(vm.frames).toBe(3)

    await wrapper.setProps({ light: light({ effect: 'solid' }) })
    expect(vm.frames).toBe(4)
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(5000)
    expect(vm.frames).toBe(4)
  })

  it('changing the light to off draws the off strip', async () => {
    const { vm, wrapper } = mountHost(light({ effect: 'rainbow' }))
    await wrapper.setProps({ light: light({ on: false, effect: 'rainbow' }) })
    expect(vm.dots.every((dot: any) => dot.fill === LED_OFF)).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('tick draws directly, and is a no-op for the frame count while hidden', () => {
    const { vm } = mountHost(light({ effect: 'breathe' }))
    vm.tick()
    expect(vm.frames).toBe(2)
    setHidden(true)
    vm.tick()
    expect(vm.frames).toBe(2)
  })
})
