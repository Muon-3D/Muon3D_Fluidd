import { describe, expect, it, vi } from 'vitest'
import M1Parts from '../M1Parts.vue'
import M1Screen from '../M1Screen.vue'

const parts = (M1Parts as unknown as {
  options: {
    computed: Record<string, { get: () => boolean }>
    methods: { closeScreen: (outside?: boolean) => void }
  }
}).options
const screen = (M1Screen as unknown as {
  options: {
    methods: { onOutsideClick: (e: MouseEvent) => void }
  }
}).options

describe('holding the virtual screen view', () => {
  it('keeps an open screen zoomed during non-print work but not a real print', () => {
    for (const printLocked of [false, true]) {
      const ctx = { interactive: false, controlReady: true, printLocked, stageState: 'printing', screenOpen: true, reducedMotion: false }
      const busyHere = parts.computed.busyHere.get.call(ctx)
      const holdsPart = parts.computed.holdsPart.get.call({ ...ctx, busyHere })
      expect(parts.computed.zoomedIn.get.call({ ...ctx, holdsPart })).toBe(!printLocked)
    }
  })

  it('dismisses the selection on an outside click, not on Exit or Esc', () => {
    for (const outside of [false, true]) {
      const ctx = { screenOpen: true, hovered: 'screen', deselect: vi.fn() }
      parts.methods.closeScreen.call(ctx, outside)
      expect(ctx.screenOpen).toBe(false)
      expect(ctx.deselect).toHaveBeenCalledTimes(outside ? 1 : 0)
      expect(ctx.hovered).toBe(outside ? null : 'screen')
    }
  })

  it('treats the stage backdrop and page as outside, but not panel controls', () => {
    const view = document.createElement('div')
    const inside = view.appendChild(document.createElement('button'))
    const ctx = { $el: view, close: vi.fn() }
    screen.methods.onOutsideClick.call(ctx, { target: inside } as unknown as MouseEvent)
    expect(ctx.close).not.toHaveBeenCalled()
    for (const target of [view, document.body]) {
      screen.methods.onOutsideClick.call(ctx, { target } as unknown as MouseEvent)
      expect(ctx.close).toHaveBeenLastCalledWith(true)
    }
    expect(ctx.close).toHaveBeenCalledTimes(2)
  })
})
