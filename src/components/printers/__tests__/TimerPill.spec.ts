import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import TimerPill from '../TimerPill.vue'

describe('TimerPill', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 5, 15, 34))
  })

  afterEach(() => { vi.useRealTimers() })

  it('formats H:MM:SS', async () => {
    const pill = mount(TimerPill, { propsData: { secondsLeft: 3723 } })
    expect(pill.find('[data-tid="timer-remaining"]').text()).toBe('1:02:03')
    await vi.advanceTimersByTimeAsync(1000)
    expect(pill.find('[data-tid="timer-remaining"]').text()).toBe('1:02:02')
    await pill.setProps({ secondsLeft: 61 })
    expect(pill.find('[data-tid="timer-remaining"]').text()).toBe('0:01:01')
    pill.destroy()
  })

  it('done time today and another day', async () => {
    const pill = mount(TimerPill, { propsData: { secondsLeft: 780 } })
    expect(pill.text()).toContain('left · done 15:47')
    expect(pill.attributes('title')).toBe('Finishes at 15:47')
    await pill.setProps({ secondsLeft: 86400 })
    const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(new Date(2026, 11, 6))
    expect(pill.text()).toContain(`left · done ${weekday} 15:34`)
    pill.destroy()
  })

  it('plain: digits and the finish time, no "left" and no pill', () => {
    const pill = mount(TimerPill, { propsData: { secondsLeft: 780, plain: true } })
    expect(pill.find('[data-tid="timer-remaining"]').text()).toBe('0:13:00')
    expect(pill.text()).toBe('0:13:00done 15:47')
    expect(pill.classes()).toContain('timer-pill--plain')
    pill.destroy()
  })

  it('paused freezes', async () => {
    const pill = mount(TimerPill, { propsData: { secondsLeft: 62, paused: true } })
    await vi.advanceTimersByTimeAsync(5000)
    expect(pill.find('[data-tid="timer-remaining"]').text()).toBe('0:01:02')
    expect(pill.text()).toContain('paused · done —')
    await pill.setProps({ paused: false })
    await vi.advanceTimersByTimeAsync(1000)
    expect(pill.find('[data-tid="timer-remaining"]').text()).toBe('0:01:01')
    pill.destroy()
  })
})
