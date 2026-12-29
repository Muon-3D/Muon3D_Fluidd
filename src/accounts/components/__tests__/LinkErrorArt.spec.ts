import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type Vue from 'vue'
import type { ComponentOptions } from 'vue'
import ArtPanel from '../ArtPanel.vue'

const decode = vi.fn()
const original = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'decode')
const settle = () => new Promise(resolve => setTimeout(resolve, 0))
const errorPanel = () => mount(ArtPanel as unknown as ComponentOptions<Vue>, {
  propsData: { step: 'error' }, stubs: { 'muon-scene': true }
})

beforeEach(() => {
  Object.defineProperty(HTMLImageElement.prototype, 'decode', { configurable: true, value: decode })
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 0))
  decode.mockResolvedValue(undefined)
})

afterEach(() => {
  if (original) Object.defineProperty(HTMLImageElement.prototype, 'decode', original)
  else Reflect.deleteProperty(HTMLImageElement.prototype, 'decode')
  delete document.documentElement.dataset.theme
  vi.unstubAllGlobals()
})

it.each(['light', 'dark'])('only a few windows blink on the broken print in %s (4.3)', async theme => {
  document.documentElement.dataset.theme = theme
  const panel = errorPanel()
  try {
    expect(panel.find('.link-lights').exists()).toBe(false)
    await settle()
    expect(panel.get('.art-still').attributes('src')).toContain('signin-error-' + theme + '.webp')
    expect(panel.find('muon-scene-stub').exists()).toBe(false)
    expect(requestAnimationFrame).not.toHaveBeenCalled()
    const art = panel.get('.link-lights')
    expect(art.attributes('viewBox')).toBe('0 0 810 1200')
    expect(art.attributes('preserveAspectRatio')).toBe('xMidYMid slice')
    const windows = art.findAll('path')
    expect(windows.length).toBe(10)
    for (const pane of windows.wrappers) {
      const style = (pane.element as SVGElement).style
      expect(parseFloat(style.animationDelay)).toBeGreaterThanOrEqual(3)
      expect(['1', '2', '3']).toContain(style.animationIterationCount)
    }
    const pixels = art.findAll('rect')
    expect(pixels.length).toBe(6)
    for (const square of pixels.wrappers) {
      expect(square.attributes('width')).toBe(square.attributes('height'))
      const x = Number(square.attributes('x'))
      expect(Math.min(x, 810 - x)).toBeLessThan(100)
      const style = (square.element as SVGElement).style
      expect(parseFloat(style.animationDuration)).toBeGreaterThanOrEqual(10)
      const dx = parseFloat(style.getPropertyValue('--dx'))
      expect(Math.abs(405 - (x + dx))).toBeLessThan(Math.abs(405 - x))
    }
    await panel.setProps({ step: 'code' })
    await settle()
    expect(panel.find('.link-lights').exists()).toBe(false)
    expect(panel.get('muon-scene-stub').attributes('step')).toBe('code')
  } finally { panel.destroy() }
})

it('leaves the panel quiet when the broken print cannot be decoded', async () => {
  decode.mockRejectedValueOnce(new Error())
  const panel = errorPanel()
  try {
    await settle()
    expect(panel.find('.art-still').exists()).toBe(false)
    expect(panel.find('muon-scene-stub').exists()).toBe(false)
    expect(panel.find('.link-lights').exists()).toBe(false)
  } finally { panel.destroy() }
})
