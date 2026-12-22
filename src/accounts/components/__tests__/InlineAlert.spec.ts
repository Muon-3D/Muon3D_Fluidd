import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import InlineAlert from '../InlineAlert.vue'

const writeText = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  writeText.mockReset()
  vi.stubGlobal('navigator', { clipboard: { writeText } })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function mountAlert () {
  return mount(InlineAlert as unknown as ComponentOptions<Vue>, {
    propsData: { variant: 'danger', code: 'sign_in_failed', requestId: 'sample-request' }
  })
}

describe('InlineAlert', () => {
  it('announces only the latest copy result and keeps one timer', async () => {
    let rejectFirst!: (reason: Error) => void
    writeText
      .mockReturnValueOnce(new Promise<void>((resolve, reject) => { rejectFirst = reject }))
      .mockResolvedValue(undefined)
    const wrapper = mountAlert()
    try {
      const copy = wrapper.get('button')
      const status = wrapper.get('span[role="status"]')
      await copy.trigger('click')
      await copy.trigger('click')
      await wrapper.vm.$nextTick()
      expect(status.text()).toBe('Copied')

      rejectFirst(new Error('Copy failed'))
      await Promise.resolve()
      await wrapper.vm.$nextTick()
      expect(status.text()).toBe('Copied')
      expect(vi.getTimerCount()).toBe(1)

      vi.advanceTimersByTime(1000)
      await copy.trigger('click')
      await wrapper.vm.$nextTick()
      expect(vi.getTimerCount()).toBe(1)
      vi.advanceTimersByTime(1000)
      await wrapper.vm.$nextTick()
      expect(status.text()).toBe('Copied')
      vi.advanceTimersByTime(1000)
      await wrapper.vm.$nextTick()
      expect(status.text()).toBe('')
    } finally {
      wrapper.destroy()
    }
  })

  it('announces copy through the polite live span on a non-danger alert, with no second status role', async () => {
    writeText.mockResolvedValue(undefined)
    const wrapper = mount(InlineAlert as unknown as ComponentOptions<Vue>, {
      propsData: { variant: 'warning', code: 'sign_in_failed', requestId: 'sample-request' }
    })
    try {
      expect(wrapper.findAll('[role="status"]')).toHaveLength(1)
      const live = wrapper.get('span[aria-live="polite"]')
      await wrapper.get('button').trigger('click')
      await wrapper.vm.$nextTick()
      expect(live.text()).toBe('Copied')
      expect(wrapper.findAll('[role="status"]')).toHaveLength(1)
    } finally {
      wrapper.destroy()
    }
  })

  it('does not schedule an announcement when a pending write settles after destruction', async () => {
    let finishWrite!: () => void
    writeText.mockReturnValue(new Promise<void>(resolve => { finishWrite = resolve }))
    const wrapper = mountAlert()
    await wrapper.get('button').trigger('click')
    wrapper.destroy()

    finishWrite()
    await Promise.resolve()
    await wrapper.vm.$nextTick()
    expect(vi.getTimerCount()).toBe(0)
  })
})
