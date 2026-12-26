import type { Breakpoint } from 'vuetify/types/services/breakpoint'

/**
 * Vuetify reads the window's size 200 ms after a resize, while the stylesheets change at once: for that long the bar,
 * the side rail and the page are drawn for the old width in the new one (KAN-13411). A media query per threshold says
 * so in the frame the window crosses it, before anything is painted, and Vuetify reads the size again there.
 * Listens for as long as the app lives.
 */
export function followBreakpoints (breakpoint: Breakpoint) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
  const service = breakpoint as Breakpoint & { update: () => void }
  const { thresholds, scrollBarWidth } = service
  // The widths Vuetify's own update() compares against.
  for (const width of [thresholds.xs, thresholds.sm, thresholds.md - scrollBarWidth, thresholds.lg - scrollBarWidth]) {
    const query = window.matchMedia(`(min-width: ${width}px)`)
    const read = () => service.update()
    // Safari before 14 has addListener only.
    if (query.addEventListener) query.addEventListener('change', read)
    else query.addListener?.(read)
  }
}
