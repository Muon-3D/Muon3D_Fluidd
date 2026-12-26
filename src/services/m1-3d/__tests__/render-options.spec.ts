import { describe, expect, it } from 'vitest'
import { gcodeShapeRendering, modelAnimates, modelDetail, modelGlass, modelRenderOptions } from '../render-options'

const base = { animations: null, reducedMotion: false, devicePixelRatio: 3, width: 1200 }

describe('modelRenderOptions', () => {
  it('draws up to two pixels a pixel on Auto and High, one on Low', () => {
    expect(modelRenderOptions({ ...base, detail: 'auto' })).toEqual({ pixelRatio: 2, animate: true })
    expect(modelRenderOptions({ ...base, detail: 'high' }).pixelRatio).toBe(2)
    expect(modelRenderOptions({ ...base, detail: 'low' }).pixelRatio).toBe(1)
  })

  it('keeps a small screen under 1.5x and never above the device', () => {
    expect(modelRenderOptions({ ...base, detail: 'auto', width: 390 }).pixelRatio).toBe(1.5)
    expect(modelRenderOptions({ ...base, detail: 'high', devicePixelRatio: 1 }).pixelRatio).toBe(1)
  })

  it('reads anything unknown (Medium included) as Auto', () => {
    expect(modelDetail('medium')).toBe('auto')
    expect(modelDetail(undefined)).toBe('auto')
    expect(modelGlass('frosted')).toBe('auto')
  })
})

describe('modelAnimates', () => {
  it('follows reduce-motion until set, then the setting', () => {
    expect(modelAnimates(null, false)).toBe(true)
    expect(modelAnimates(null, true)).toBe(false)
    expect(modelAnimates(true, true)).toBe(true)
    expect(modelAnimates(false, false)).toBe(false)
  })
})

describe('gcodeShapeRendering', () => {
  it('draws for speed on Low or while panning', () => {
    expect(gcodeShapeRendering('low', false)).toBe('optimizeSpeed')
    expect(gcodeShapeRendering('auto', true)).toBe('optimizeSpeed')
    expect(gcodeShapeRendering('high', false)).toBe('geometricPrecision')
  })
})
