interface Frame {
  el: HTMLElement;
  seedInt: number;
  width: number;
  height: number;
  t: number;
  reducedMotion: boolean;
}

export interface ContoursModule {
  default: { uniforms: Record<string, (frame: Frame) => number[]> };
  debug: {
    OUTER_RING: number;
    pendants: (seed: number, size: { W: number, H: number }) => unknown[];
  };
}

const HIDDEN = [0, 0, 0, 0]

/**
 * Keep the scene's own geometry, theme, clock and reduced-motion handling. In
 * the pinned contours shader u_trN follows a ring from 0 to 1, both ends at
 * the top edge. u_fly* normally draws a separate hop between partial arcs.
 * The account card shares the module, so only change the page banner.
 */
export function useBannerTraces ({ default: scene, debug }: ContoursModule) {
  let seed: number | undefined
  let count = 0
  for (const [name, original] of Object.entries(scene.uniforms)) {
    if (!/^u_(tr\d+|fly\d+|flyOn)$/.test(name)) continue
    const index = Number(name.slice(4))
    scene.uniforms[name] = frame => {
      if (!frame.el.classList.contains('control-banner__live')) return original(frame)
      if (name === 'u_flyOn') return [0, 0, 0]
      if (name.startsWith('u_fly')) return HIDDEN

      // Uniforms are in depth order. Keep the three dots on the front fans.
      if (seed !== frame.seedInt) {
        seed = frame.seedInt
        count = debug.pendants(seed, { W: frame.width, H: frame.height }).length
      }
      const fan = count - 1 - index
      if (fan < 0 || fan >= 3) return HIDDEN

      // Extend beyond both ends so even the dot's radius clears the edge
      // before the modulo wraps. Narrower fans need more of a turn to clear it.
      const overrun = 24 / Math.max(340, frame.width)
      const time = frame.reducedMotion ? 0 : frame.t
      const phase = (time / 10 + fan / 3) % 1
      const progress = phase * (1 + 2 * overrun) - overrun
      // Ring + tail start, head position, inverse tail length, draw tail and dot.
      return [debug.OUTER_RING, progress, 12, 2]
    }
  }
}
