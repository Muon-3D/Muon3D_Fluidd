import { mount } from '@vue/test-utils'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import { afterEach, expect, it, vi } from 'vitest'
import AuthLayout, { computeAuthScale } from '../AuthLayout.vue'

const originalInnerWidth = window.innerWidth
const originalInnerHeight = window.innerHeight

function setWindowSize (width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
}

afterEach(() => {
  setWindowSize(originalInnerWidth, originalInnerHeight)
  vi.restoreAllMocks()
})

it.each([
  { width: 390, height: 844, expected: 1 },
  { width: 800, height: 1024, expected: 1 },
  { width: 1023, height: 1080, expected: 1 },
  { width: 1024, height: 800, expected: 1 },
  { width: 1280, height: 800, expected: 1 },
  { width: 1440, height: 900, expected: 1.125 },
  { width: 1920, height: 1080, expected: 1.35 },
  { width: 1920, height: 700, expected: 1 },
  { width: 2560, height: 1440, expected: 1.6 }
])('computeAuthScale($width, $height) === $expected', ({ width, height, expected }) => {
  expect(computeAuthScale(width, height)).toBeCloseTo(expected, 6)
})

it('exposes --auth-scale on the layout root, updates on resize, and cleans up on destroy', async () => {
  setWindowSize(1920, 1080)
  const addSpy = vi.spyOn(window, 'addEventListener')
  const removeSpy = vi.spyOn(window, 'removeEventListener')
  const wrapper = mount(AuthLayout as unknown as ComponentOptions<Vue>, {
    stubs: ['ArtPanel']
  })
  try {
    expect((wrapper.element as HTMLElement).style.getPropertyValue('--auth-scale')).toBe('1.35')
    expect(addSpy).toHaveBeenCalledWith('resize', expect.any(Function), { passive: true })

    setWindowSize(2560, 1440)
    window.dispatchEvent(new Event('resize'))
    await wrapper.vm.$nextTick()
    expect((wrapper.element as HTMLElement).style.getPropertyValue('--auth-scale')).toBe('1.6')

    setWindowSize(800, 1024)
    window.dispatchEvent(new Event('resize'))
    await wrapper.vm.$nextTick()
    expect((wrapper.element as HTMLElement).style.getPropertyValue('--auth-scale')).toBe('1')
  } finally {
    const resizeCall = addSpy.mock.calls.find(call => (call[0] as string) === 'resize')
    wrapper.destroy()
    expect(removeSpy).toHaveBeenCalledWith('resize', resizeCall?.[1])
  }
})
