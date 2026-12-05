import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Countdown from '../Countdown.vue'

const component = Countdown as unknown as ComponentOptions<Vue>

afterEach(() => {
  vi.useRealTimers()
})

describe('Countdown', () => {
  it('renders m:ss and emits done', async () => {
    vi.useFakeTimers()
    const wrapper = mount(component, { propsData: { retryAfterS: 61 } })
    const clock = wrapper.get('[aria-hidden="true"]')
    expect(clock.text()).toBe('1:01')
    await vi.advanceTimersByTimeAsync(1000)
    expect(clock.text()).toBe('1:00')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(clock.text()).toBe('0:00')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(wrapper.emitted('done')).toEqual([[]])
    wrapper.destroy()
  })

  it('announces per minute then every 15 s', async () => {
    vi.useFakeTimers()
    const wrapper = mount(component, { propsData: { retryAfterS: 125 } })
    const live = wrapper.get('[aria-live="polite"]')
    await vi.advanceTimersByTimeAsync(5000)
    expect(live.text()).toBe('2 minutes left')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(live.text()).toBe('2 minutes left')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(live.text()).toBe('1 minute left')
    await vi.advanceTimersByTimeAsync(14_000)
    expect(live.text()).toBe('1 minute left')
    await vi.advanceTimersByTimeAsync(1000)
    expect(live.text()).toBe('45 seconds left')
    await vi.advanceTimersByTimeAsync(15_000)
    expect(live.text()).toBe('30 seconds left')
    await vi.advanceTimersByTimeAsync(15_000)
    expect(live.text()).toBe('15 seconds left')
    wrapper.destroy()
  })
})
