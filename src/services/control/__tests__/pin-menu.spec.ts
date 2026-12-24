import { afterEach, describe, expect, it, vi } from 'vitest'
import { pinMenu } from '../pin-menu'

// KAN-13215: a held menu with the stop never stands off the window, also when it was drawn above it.

type Box = { top: number, left: number, width: number, height: number }

/** A menu whose box is `drawn` first, then what the browser would report once its pinned place is set (`shift` = a transformed parent's offset). */
function menuAt (drawn: Box, shift = { top: 0, left: 0 }) {
  const menu = document.createElement('div')
  let reads = 0
  vi.spyOn(menu, 'getBoundingClientRect').mockImplementation(() => {
    reads++
    if (reads === 1) return { ...drawn, right: drawn.left + drawn.width, bottom: drawn.top + drawn.height, x: drawn.left, y: drawn.top, toJSON: () => ({}) } as DOMRect
    const top = parseFloat(menu.style.getPropertyValue('--pin-top')) + shift.top
    const left = parseFloat(menu.style.getPropertyValue('--pin-left')) + shift.left
    return { ...drawn, top, left, right: left + drawn.width, bottom: top + drawn.height, x: left, y: top, toJSON: () => ({}) } as DOMRect
  })
  return menu
}

const pinned = (menu: HTMLElement) => ({
  top: parseFloat(menu.style.getPropertyValue('--pin-top')),
  left: parseFloat(menu.style.getPropertyValue('--pin-left')),
  room: parseFloat(menu.style.getPropertyValue('--pin-room'))
})

describe('pinMenu', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('a menu drawn above the window is held under the top bar, and the list scrolls inside', () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(420)
    const menu = menuAt({ top: -230, left: 40, width: 248, height: 600 })
    expect(pinMenu(menu)).toBe(true)
    expect(pinned(menu)).toEqual({ top: 72, left: 40, room: 420 - 72 - 12 })
    expect(menu.hasAttribute('data-pinned')).toBe(true)
  })

  it('in a window too low for the bar\'s room, 8 from its top', () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(160)
    const menu = menuAt({ top: -100, left: 0, width: 200, height: 400 })
    pinMenu(menu)
    expect(pinned(menu).top).toBe(8)
    expect(pinned(menu).top + pinned(menu).room).toBeLessThanOrEqual(160)
  })

  it('a transformed parent: the held place is put right to the clamped top, not back to where it was drawn', () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(420)
    // Inside the parent, "fixed" lands 30 lower and 5 further right than asked.
    const menu = menuAt({ top: -230, left: 40, width: 248, height: 600 }, { top: 30, left: 5 })
    pinMenu(menu)
    expect(pinned(menu)).toMatchObject({ top: 72 - 30, left: 40 - 5 })
  })

  it('the stop\'s row stays inside the bottom of the window', () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(420)
    const menu = menuAt({ top: 400, left: 0, width: 248, height: 300 })
    pinMenu(menu)
    const { top, room } = pinned(menu)
    expect(top + 44).toBeLessThanOrEqual(420)
    expect(top + room).toBeLessThanOrEqual(420)
  })

  it('a menu drawn inside the window stays where it was drawn', () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(900)
    const menu = menuAt({ top: 180, left: 300, width: 248, height: 300 })
    pinMenu(menu)
    expect(pinned(menu)).toEqual({ top: 180, left: 300, room: 900 - 180 - 12 })
  })
})
