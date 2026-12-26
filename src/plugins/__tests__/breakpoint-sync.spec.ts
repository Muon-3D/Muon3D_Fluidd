import { describe, expect, it, vi } from 'vitest'
import vuetify from '@/plugins/vuetify'

/** The media queries the plugin asked for, with what it listens with: a stand-in for window.matchMedia. */
const queries = vi.hoisted(() => {
  const asked = new Map<string, Array<() => void>>()
  window.matchMedia = ((media: string) => {
    const listeners = asked.get(media) ?? []
    asked.set(media, listeners)
    return { media, matches: false, addEventListener: (_type: string, listener: () => void) => listeners.push(listener) }
  }) as unknown as typeof window.matchMedia
  return asked
})

function resize (width: number, crossed: number) {
  window.innerWidth = width
  queries.get(`(min-width: ${crossed}px)`)!.forEach(listener => listener())
}

describe('the breakpoints follow the window in the same frame (KAN-13411)', () => {
  it('listens at every width where Vuetify changes', () => {
    // Only the widths: the plugin also asks for the colour scheme, which is not this test's.
    expect([...queries.keys()].filter(media => media.startsWith('(min-width'))).toEqual(['(min-width: 600px)', '(min-width: 960px)', '(min-width: 1264px)', '(min-width: 1904px)'])
  })

  it('turns phone and back as the window crosses 600 px, with no timer run', () => {
    vi.useFakeTimers()
    try {
      const { breakpoint } = vuetify.framework
      resize(1024, 600)
      expect(breakpoint.mobile).toBe(false)
      resize(320, 600)
      expect(breakpoint.mobile).toBe(true)
      expect(breakpoint.width).toBe(320)
      resize(600, 600)
      expect(breakpoint.mobile).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})
