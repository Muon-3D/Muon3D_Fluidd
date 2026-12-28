import { describe, expect, it } from 'vitest'
import { messageColumn, visibleRoom } from '../message-space'

describe('space for messages at the bottom (KAN-14203)', () => {
  it('centres the stack when the whole width is available', () => {
    expect(messageColumn(0, 320, [])).toEqual({ left: 12, width: 296 })
    expect(messageColumn(0, 1280, [])).toEqual({ left: 330, width: 620 })
  })

  it('leaves the full width of the three dots clear for every row, even before it scrolls into view', () => {
    const dots = [{ left: 248, right: 292 }, { left: 238, right: 282 }, { left: 248, right: 292 }]
    expect(messageColumn(0, 320, dots)).toEqual({ left: 12, width: 218 })
  })

  it('fits between columns of buttons in any order, including a separate row of printing controls', () => {
    const dots = [920, 220, 590, 1220, 180, 220].map(left => ({ left, right: left + 40 }))
    const at = messageColumn(0, 1280, dots)
    expect(at).toEqual({ left: 268, width: 314 })
    expect(messageColumn(0, 1280, dots.reverse())).toEqual(at)
  })

  it('uses the visible width when zoomed and accounts for a partially visible button', () => {
    expect(messageColumn(80, 320, [{ left: 60, right: 102 }, { left: 470, right: 510 }])).toEqual({ left: 110, width: 278 })
  })

  it('uses the measured tab bar, including the home inset, and leaves it clear of the header', () => {
    expect(visibleRoom(812, 56, 713, null)).toEqual({ top: 56, bottom: 99, height: 657 })
    expect(visibleRoom(568, 56, undefined, null)).toEqual({ top: 56, bottom: 0, height: 512 })
  })

  it('uses the nearer of the keyboard and tabs, including a panned viewport', () => {
    expect(visibleRoom(812, 56, 747, { height: 365, offsetTop: 84 })).toEqual({ top: 84, bottom: 363, height: 365 })
    expect(visibleRoom(568, 56, 503, { height: 280, offsetTop: 0 })).toEqual({ top: 56, bottom: 288, height: 224 })
  })
})
