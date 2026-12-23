import { describe, expect, it } from 'vitest'
import { useBannerTraces, type ContoursModule } from '../banner-traces'

// Exercise the pinned scene interface so a vendor update cannot silently break the paths.
const path = '../../../../vendor/muon3d-scenes/scene-contours.js'
const contours = await import(path) as ContoursModule
const uniforms = { ...contours.default.uniforms }
useBannerTraces({ default: { uniforms }, debug: contours.debug })

function frame (width: number, seedInt = 1) {
  const el = document.createElement('muon-scene')
  el.className = 'control-banner__live'
  return { el, width, height: 160, seedInt, t: 0, reducedMotion: false }
}

describe('header dots (KAN-12452)', () => {
  it.each([320, 390, 1440])('traverses the entire outer arc and wraps beyond the edge at %i px', width => {
    const input = frame(width, width)
    const traces = Object.entries(uniforms).filter(([name, read]) => name.startsWith('u_tr') && read(input)[3] > 0)
    expect(traces).toHaveLength(3)
    for (const [, read] of traces) {
      const samples = Array.from({ length: 101 }, (_, i) => read({ ...input, t: i / 10 }))
      expect(samples.every(([ring, , , visible]) => ring === contours.debug.OUTER_RING && visible >= 2)).toBe(true)
      const positions = samples.map(s => s[1])
      const wraps = positions.slice(1).filter((p, i) => p < positions[i])
      expect(wraps).toHaveLength(1)
      expect(wraps[0]).toBeLessThan(0)
      // Well off the arc at both ends: the trail has left the page before the dot starts again.
      expect(Math.max(...positions)).toBeGreaterThan(1.18)
      expect(Math.min(...positions)).toBeLessThan(-0.05)
      expect(positions[100]).toBeCloseTo(positions[0])
    }
    expect(uniforms.u_flyOn(input)).toEqual([0, 0, 0])
  })

  it('holds still for reduced motion and leaves the account menu on its original paths', () => {
    const input = { ...frame(1280), reducedMotion: true }
    for (const [name, read] of Object.entries(uniforms)) {
      if (!name.startsWith('u_tr')) continue
      expect(read(input)).toEqual(read({ ...input, t: 4 }))
    }
    input.el.className = 'acct-banner__live'
    expect(uniforms.u_flyOn(input)).toEqual(contours.default.uniforms.u_flyOn(input))
  })
})
